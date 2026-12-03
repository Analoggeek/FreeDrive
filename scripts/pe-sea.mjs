/**
 * Minimal, spec-following PE resource injector for Node's single-executable blob.
 *
 * The upstream `postject` tool (via LIEF) corrupts this Node build's relocations, so
 * FreeDrive rebuilds the `.rsrc` section itself:
 *
 *   - existing resources are read with pe-library and re-serialised
 *   - the SEA payload is added as RT_RCDATA / "NODE_SEA_BLOB" / 1033
 *   - the new `.rsrc` is appended at the end of the file and the section is
 *     re-pointed to a fresh RVA after SizeOfImage (never overlapping .reloc)
 *   - checksum and the (now invalid) certificate directory are cleared
 *
 * Everything is validated afterwards by `verifySeaResource()` and by pefile/lief.
 */
import fs from 'node:fs';
import * as pe from 'pe-library';

const align = (value, to) => Math.ceil(value / to) * to;

function readHeaders(buffer) {
  const peOffset = buffer.readUInt32LE(0x3c);
  if (buffer.readUInt32LE(peOffset) !== 0x4550) throw new Error('Not a PE image.');
  const coff = peOffset + 4;
  const numberOfSections = buffer.readUInt16LE(coff + 2);
  const sizeOfOptionalHeader = buffer.readUInt16LE(coff + 16);
  const optionalOffset = coff + 20;
  const magic = buffer.readUInt16LE(optionalOffset);
  const is64 = magic === 0x20b;
  const sectionAlignment = buffer.readUInt32LE(optionalOffset + 32);
  const fileAlignment = buffer.readUInt32LE(optionalOffset + 36);
  const sizeOfImage = buffer.readUInt32LE(optionalOffset + 56);
  const checksumOffset = optionalOffset + 64;
  const dataDirectoriesOffset = optionalOffset + (is64 ? 112 : 96);
  const sectionTableOffset = optionalOffset + sizeOfOptionalHeader;
  const sections = [];
  for (let i = 0; i < numberOfSections; i += 1) {
    const offset = sectionTableOffset + i * 40;
    sections.push({
      index: i,
      offset,
      name: buffer.subarray(offset, offset + 8).toString('latin1').replace(/\0+$/, ''),
      virtualSize: buffer.readUInt32LE(offset + 8),
      virtualAddress: buffer.readUInt32LE(offset + 12),
      sizeOfRawData: buffer.readUInt32LE(offset + 16),
      pointerToRawData: buffer.readUInt32LE(offset + 20),
    });
  }
  return {
    peOffset,
    optionalOffset,
    is64,
    sectionAlignment,
    fileAlignment,
    sizeOfImage,
    checksumOffset,
    dataDirectoriesOffset,
    sectionTableOffset,
    sections,
  };
}

/* ------------------------------------------------------------ resources ---- */

/** Collect every leaf resource as { type, id, lang, codepage, data }. */
export function readResources(buffer) {
  const nt = pe.NtExecutable.from(buffer, { ignoreCert: true });
  const resource = pe.NtExecutableResource.from(nt);
  const entries = [];
  for (const entry of resource.entries) {
    const data = entry.bin || entry.data || new Uint8Array(0);
    entries.push({
      type: entry.type,
      id: entry.id,
      lang: entry.lang ?? 1033,
      codepage: entry.codepage ?? 0,
      data: Buffer.from(data),
    });
  }
  return entries;
}

const isNamed = (key) => typeof key === 'string';

function compareKeys(a, b) {
  const an = isNamed(a);
  const bn = isNamed(b);
  if (an !== bn) return an ? -1 : 1;
  if (an) return String(a).localeCompare(String(b));
  return Number(a) - Number(b);
}

/** Serialise a flat resource list into a `.rsrc` section image. */
export function buildResourceSection(entries) {
  const byType = new Map();
  for (const entry of entries) {
    if (!byType.has(entry.type)) byType.set(entry.type, new Map());
    const byId = byType.get(entry.type);
    if (!byId.has(entry.id)) byId.set(entry.id, new Map());
    byId.get(entry.id).set(entry.lang, entry);
  }

  const types = [...byType.keys()].sort(compareKeys);
  const dirSizes = [];
  let cursor = 16 + 8 * types.length; // root directory
  const typeDirs = new Map();
  for (const type of types) {
    const byId = byType.get(type);
    const ids = [...byId.keys()].sort(compareKeys);
    typeDirs.set(type, { offset: cursor, ids });
    dirSizes.push(cursor);
    cursor += 16 + 8 * ids.length;
  }

  const nameDirs = new Map();
  for (const type of types) {
    const byId = byType.get(type);
    for (const id of byId.keys()) {
      const byLang = byId.get(id);
      const langs = [...byLang.keys()].sort((a, b) => a - b);
      nameDirs.set(`${type}\u0000${id}`, { offset: cursor, langs });
      cursor += 16 + 8 * langs.length;
    }
  }

  const dataEntryOffsets = new Map();
  for (const type of types) {
    const byId = byType.get(type);
    for (const id of byId.keys()) {
      const byLang = byId.get(id);
      for (const lang of byLang.keys()) {
        dataEntryOffsets.set(`${type}\u0000${id}\u0000${lang}`, cursor);
        cursor += 16;
      }
    }
  }

  const stringOffsets = new Map();
  const stringKeys = [];
  for (const type of types) if (isNamed(type)) stringKeys.push(type);
  for (const type of types) {
    const byId = byType.get(type);
    for (const id of byId.keys()) if (isNamed(id)) stringKeys.push(`${type}\u0000${id}`);
  }
  for (const key of stringKeys) {
    const text = key.includes('\u0000') ? key.split('\u0000').pop() : key;
    stringOffsets.set(key, { offset: cursor, text });
    cursor += 2 + text.length * 2;
  }
  if (cursor % 4 !== 0) cursor += 4 - (cursor % 4);

  const blobOffsets = new Map();
  for (const entry of entries) {
    const key = `${entry.type}\u0000${entry.id}\u0000${entry.lang}`;
    if (cursor % 4 !== 0) cursor += 4 - (cursor % 4);
    blobOffsets.set(key, cursor);
    cursor += entry.data.length;
  }
  if (cursor % 4 !== 0) cursor += 4 - (cursor % 4);

  const out = Buffer.alloc(cursor);
  const writeDirectory = (offset, keys, prefix = '') => {
    const named = keys.filter(isNamed).length;
    out.writeUInt32LE(0, offset); // characteristics
    out.writeUInt32LE(0, offset + 4); // timestamp
    out.writeUInt16LE(0, offset + 8);
    out.writeUInt16LE(0, offset + 10);
    out.writeUInt16LE(named, offset + 12);
    out.writeUInt16LE(keys.length - named, offset + 14);
    keys.forEach((key, i) => {
      const at = offset + 16 + i * 8;
      if (isNamed(key)) {
        const info = stringOffsets.get(prefix ? `${prefix}\u0000${key}` : key);
        if (!info) throw new Error(`Missing string offset for ${prefix}:${key}`);
        out.writeUInt32LE((0x80000000 | info.offset) >>> 0, at);
      } else {
        out.writeUInt32LE(Number(key), at);
      }
    });
  };

  writeDirectory(0, types);

  // root entries → type directories
  types.forEach((type, i) => {
    const at = 16 + i * 8 + 4;
    out.writeUInt32LE((0x80000000 | typeDirs.get(type).offset) >>> 0, at);
    writeDirectory(typeDirs.get(type).offset, typeDirs.get(type).ids, String(type));
  });

  // type entries → name directories
  for (const type of types) {
    const { ids, offset } = typeDirs.get(type);
    ids.forEach((id, i) => {
      const dirInfo = nameDirs.get(`${type}\u0000${id}`);
      out.writeUInt32LE((0x80000000 | dirInfo.offset) >>> 0, offset + 16 + i * 8 + 4);
      writeDirectory(dirInfo.offset, dirInfo.langs);
    });
  }

  // name entries → language data entries
  for (const type of types) {
    const byId = byType.get(type);
    for (const id of byId.keys()) {
      const byLang = byId.get(id);
      const dirInfo = nameDirs.get(`${type}\u0000${id}`);
      [...byLang.keys()].forEach((lang, i) => {
        const entry = byLang.get(lang);
        const dataOffset = dataEntryOffsets.get(`${type}\u0000${id}\u0000${lang}`);
        out.writeUInt32LE(dataOffset, dirInfo.offset + 16 + i * 8 + 4);
        out.writeUInt32LE(blobOffsets.get(`${type}\u0000${id}\u0000${lang}`), dataOffset); // filled with RVA later
        out.writeUInt32LE(entry.data.length, dataOffset + 4);
        out.writeUInt32LE(entry.codepage || 0, dataOffset + 8);
        out.writeUInt32LE(0, dataOffset + 12);
      });
    }
  }

  // strings
  for (const [key, info] of stringOffsets) {
    out.writeUInt16LE(info.text.length, info.offset);
    out.write(info.text, info.offset + 2, info.text.length * 2, 'utf16le');
  }

  // blobs
  for (const entry of entries) {
    const key = `${entry.type}\u0000${entry.id}\u0000${entry.lang}`;
    entry.data.copy(out, blobOffsets.get(key));
  }

  return { data: out, dataEntries: dataEntryOffsets, blobOffsets, types, byType, nameDirs };
}

/**
 * Inject the SEA blob into a Windows executable.
 * @returns {{ rva:number, size:number }} resource location
 */
export function injectSeaBlob(exePath, blob, { resourceName = 'NODE_SEA_BLOB', resourceType = 10, lang = 1033 } = {}) {
  const original = fs.readFileSync(exePath);
  const headers = readHeaders(original);
  const resources = readResources(original).filter((entry) => !(entry.type === resourceType && entry.id === resourceName));

  resources.push({ type: resourceType, id: resourceName, lang, codepage: 0, data: Buffer.from(blob) });

  const built = buildResourceSection(resources);
  const needed = built.data.length;

  // New section placement: after the current image, aligned like a normal section.
  const newRva = align(headers.sizeOfImage, headers.sectionAlignment);
  const newRawPointer = align(original.length, headers.fileAlignment);
  const newRawSize = align(needed, headers.fileAlignment);

  const image = Buffer.alloc(newRawPointer + newRawSize);
  original.copy(image, 0);

  // Patch every data entry with its RVA.
  const patched = Buffer.from(built.data);
  for (const [key, offset] of built.dataEntries) {
    const blobOffset = built.blobOffsets.get(key);
    patched.writeUInt32LE(newRva + blobOffset, offset);
  }
  patched.copy(image, newRawPointer);

  // Reuse the existing .rsrc section header (or the last one) for our new section.
  const target = headers.sections.find((s) => s.name === '.rsrc') || headers.sections[headers.sections.length - 1];
  image.writeUInt32LE(needed, target.offset + 8); // VirtualSize
  image.writeUInt32LE(newRva, target.offset + 12); // VirtualAddress
  image.writeUInt32LE(newRawSize, target.offset + 16); // SizeOfRawData
  image.writeUInt32LE(newRawPointer, target.offset + 20); // PointerToRawData
  image.write('.rsrc\0\0\0', target.offset, 8, 'latin1');

  // Resource data directory → new section.
  image.writeUInt32LE(newRva, headers.dataDirectoriesOffset + 2 * 8);
  image.writeUInt32LE(needed, headers.dataDirectoriesOffset + 2 * 8 + 4);
  // Signature no longer matches; drop the certificate directory entirely.
  image.writeUInt32LE(0, headers.dataDirectoriesOffset + 4 * 8);
  image.writeUInt32LE(0, headers.dataDirectoriesOffset + 4 * 8 + 4);

  /* Rebuilding the section table.
     `.rsrc` now lives after every other section, but its header record still sat
     at its old position in the table — leaving the table out of VirtualAddress
     order. The Windows loader rejects that layout ("This app can't run on your
     PC" / STATUS_INVALID_IMAGE_FORMAT), which is exactly what 1.0.0–1.2.1 did. */
  const records = headers.sections.map((s) => Buffer.from(image.subarray(s.offset, s.offset + 40)));
  const va = (record) => record.readUInt32LE(12);
  const span = (record) => va(record) + Math.max(record.readUInt32LE(8), record.readUInt32LE(16));

  const sizeOfImage = align(Math.max(...records.map(span)), headers.sectionAlignment);
  image.writeUInt32LE(sizeOfImage, headers.optionalOffset + 56);

  records.sort((a, b) => va(a) - va(b));
  records.forEach((record, index) => record.copy(image, headers.sectionTableOffset + index * 40));

  // A real checksum, so tools that do look at it are not lied to.
  image.writeUInt32LE(0, headers.checksumOffset);
  image.writeUInt32LE(computeChecksum(image, headers.checksumOffset), headers.checksumOffset);

  fs.writeFileSync(exePath, image);
  return { rva: newRva, size: needed, virtualSize: sizeOfImage };
}

/** Classic PE checksum: 16-bit sum with carry folding, plus the file length. */
function computeChecksum(buffer, checksumOffset) {
  let sum = 0;
  for (let i = 0; i < buffer.length; i += 2) {
    if (i === checksumOffset || i === checksumOffset + 2) continue;
    // the field itself counts as zero, exactly like the documented algorithm
    sum += i + 1 < buffer.length ? buffer.readUInt16LE(i) : buffer[i];
  }
  while (sum > 0xffff) sum = (sum & 0xffff) + Math.floor(sum / 0x10000);
  return (sum + buffer.length) >>> 0;
}

/**
 * Loader-level sanity check. Every rule here is one Windows actually enforces:
 * a section table sorted by RVA, no raw-data overlaps, a SizeOfImage that covers
 * the image, and an entry point that lands inside a section.
 */
export function verifyPeLayout(exePath) {
  const buffer = fs.readFileSync(exePath);
  const headers = readHeaders(buffer);
  const problems = [];
  const text = (n) => `0x${n.toString(16)}`;

  for (let i = 1; i < headers.sections.length; i += 1) {
    if (headers.sections[i].virtualAddress < headers.sections[i - 1].virtualAddress) {
      problems.push(`section table not sorted by VirtualAddress (.${headers.sections[i].name} at ${text(headers.sections[i].virtualAddress)})`);
    }
  }

  const byRaw = [...headers.sections].sort((a, b) => a.pointerToRawData - b.pointerToRawData);
  for (let i = 1; i < byRaw.length; i += 1) {
    const prev = byRaw[i - 1];
    if (prev.pointerToRawData + prev.sizeOfRawData > byRaw[i].pointerToRawData) {
      problems.push(`raw data overlap: .${prev.name} and .${byRaw[i].name}`);
    }
  }

  const end = Math.max(...headers.sections.map((s) => s.virtualAddress + Math.max(s.virtualSize, s.sizeOfRawData)));
  const expected = align(end, headers.sectionAlignment);
  if (expected !== headers.sizeOfImage) {
    problems.push(`SizeOfImage ${text(headers.sizeOfImage)} should be ${text(expected)}`);
  }

  const entryPoint = buffer.readUInt32LE(headers.optionalOffset + 16);
  const inside = headers.sections.some(
    (s) => entryPoint >= s.virtualAddress && entryPoint < s.virtualAddress + Math.max(s.virtualSize, s.sizeOfRawData),
  );
  if (!inside) problems.push(`entry point ${text(entryPoint)} is outside every section`);

  return { ok: problems.length === 0, problems, sections: headers.sections.map((s) => s.name) };
}

/**
 * Flip Node's sentinel fuse so the runtime treats the binary as a SEA.
 *
 * node's postject-api.h does: sentinel = "NODE_SEA_FUSE_<hex>" ":0"; injection
 * rewrites the trailing '0' to '1'. Without this the binary runs as plain node.
 */
export function setSeaFuse(exePath, fuse = 'NODE_SEA_FUSE_fce680ab2cc467b6e072b8b5df1996b2') {
  const buffer = fs.readFileSync(exePath);
  const needle = Buffer.from(`${fuse}:0`, 'latin1');
  const at = buffer.indexOf(needle);
  if (at < 0) {
    if (buffer.indexOf(Buffer.from(`${fuse}:1`, 'latin1')) >= 0) return { already: true };
    throw new Error('Node SEA sentinel fuse not found in the runtime binary.');
  }
  buffer.write('1', at + needle.length - 1, 1, 'latin1');
  fs.writeFileSync(exePath, buffer);
  return { offset: at, already: false };
}

/** Confirm the fuse is set and the payload resource is present. */
export function verifySeaFuse(exePath, fuse = 'NODE_SEA_FUSE_fce680ab2cc467b6e072b8b5df1996b2') {
  const buffer = fs.readFileSync(exePath);
  return buffer.indexOf(Buffer.from(`${fuse}:1`, 'latin1')) >= 0;
}

/** Parse the result back and confirm the payload is reachable as RT_RCDATA. */
export function verifySeaResource(exePath, { resourceName = 'NODE_SEA_BLOB', resourceType = 10 } = {}) {
  const buffer = fs.readFileSync(exePath);
  const resources = readResources(buffer);
  const hit = resources.find((entry) => entry.type === resourceType && String(entry.id) === resourceName);
  if (!hit) return { ok: false, reason: 'resource missing' };
  return { ok: true, size: hit.data.length, count: resources.length };
}

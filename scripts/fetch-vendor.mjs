#!/usr/bin/env node
/**
 * Downloads the two binaries FreeDrive ships with, straight from the npm registry:
 *   vendor/win/node.exe     — Node.js runtime (Windows x64), the host of the app
 *   vendor/engine/rclone.exe — rclone (Windows x64), the storage engine
 *
 * Both are public npm packages, so this works anywhere npm does — including on a
 * machine that cannot reach GitHub releases.
 */
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const NODE_PKG = 'node-win-x64';
const NODE_VERSION = process.env.FREEDRIVE_NODE_VERSION || process.versions.node;
const RCLONE_PKG = 'rclone-static-win32';
const RCLONE_VERSION = process.env.FREEDRIVE_RCLONE_PKG_VERSION || '0.1.0';

const targets = [
  { pkg: NODE_PKG, version: NODE_VERSION, file: 'bin/node.exe', out: 'vendor/win/node.exe' },
  { pkg: RCLONE_PKG, version: RCLONE_VERSION, file: 'rclone.exe', out: 'vendor/engine/rclone.exe' },
];

/** Pick the exact version when published, otherwise the newest with the same major. */
async function resolveVersion(pkg, wanted) {
  const res = await fetch(`https://registry.npmjs.org/${pkg}`, { headers: { accept: 'application/vnd.npm.install-v1+json' } });
  if (!res.ok) return wanted;
  const meta = await res.json();
  const versions = Object.keys(meta.versions || {});
  if (versions.includes(wanted)) return wanted;
  const major = String(wanted).split('.')[0];
  const sameMajor = versions
    .filter((v) => v.split('.')[0] === major && !v.includes('-'))
    .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
  return sameMajor[sameMajor.length - 1] || wanted;
}

/** Minimal tar member reader — enough for a single-file npm tarball. */
function extractFromTar(buffer, wanted) {
  let offset = 0;
  while (offset + 512 <= buffer.length) {
    const header = buffer.subarray(offset, offset + 512);
    if (header.every((b) => b === 0)) break;
    let name = header.subarray(0, 100).toString('utf8').replace(/\0.*$/, '');
    const prefix = header.subarray(345, 500).toString('utf8').replace(/\0.*$/, '');
    if (prefix) name = `${prefix}/${name}`;
    const size = parseInt(header.subarray(124, 136).toString('utf8').replace(/\0.*$/, '').trim() || '0', 8);
    const type = String.fromCharCode(header[156]);
    const dataStart = offset + 512;
    const data = buffer.subarray(dataStart, dataStart + size);
    if (type === '0' && name.replace(/^package\//, '') === wanted) return Buffer.from(data);
    offset = dataStart + Math.ceil(size / 512) * 512;
  }
  return null;
}

async function fetchPackage(pkg, version, wanted, outRel) {
  const out = path.join(root, outRel);
  if (fs.existsSync(out) && fs.statSync(out).size > 1_000_000) {
    console.log(`✓ ${outRel} already present (${(fs.statSync(out).size / 1e6).toFixed(1)} MB)`);
    return;
  }
  const url = `https://registry.npmjs.org/${pkg}/-/${pkg}-${version}.tgz`;
  console.log(`↓ ${url}`);
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Cannot download ${pkg}@${version}: HTTP ${res.status}`);
  const tgz = Buffer.from(await res.arrayBuffer());
  const tar = zlib.gunzipSync(tgz);
  const file = extractFromTar(tar, wanted);
  if (!file) throw new Error(`${wanted} not found in ${pkg}@${version}`);
  fs.mkdirSync(path.dirname(out), { recursive: true });
  fs.writeFileSync(out, file);
  console.log(`✓ ${outRel} (${(file.length / 1e6).toFixed(1)} MB)`);
}

// On Windows the running interpreter *is* the ideal host binary — copy it directly.
const hostIsWindowsX64 = process.platform === 'win32' && process.arch === 'x64';

for (const target of targets) {
  if (hostIsWindowsX64 && target.pkg === NODE_PKG) {
    const out = path.join(root, target.out);
    fs.mkdirSync(path.dirname(out), { recursive: true });
    fs.copyFileSync(process.execPath, out);
    console.log(`✓ ${target.out} (copied from the running Node.js ${process.versions.node})`);
    continue;
  }
  const version = await resolveVersion(target.pkg, target.version);
  await fetchPackage(target.pkg, version, target.file, target.out);
}
console.log('Vendor binaries ready.');

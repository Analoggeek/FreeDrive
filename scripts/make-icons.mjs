#!/usr/bin/env node
/**
 * Icon pipeline.
 *
 * Source of truth is a raster master, `app/build/logo-source.png` (1024×1024,
 * the finished app tile). Every icon size, the multi-resolution .ico, the site
 * assets, the social card and the SVG wrapper used by the UI are rendered from
 * it, so nothing can drift apart.
 *
 * If no raster master exists the old `logo.svg` vector is used instead.
 *
 *   npm run icons
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const buildDir = path.join(root, 'app', 'build');
const rendererDir = path.join(root, 'app', 'src', 'renderer');
const webDir = path.join(root, 'assets');

const master = path.join(buildDir, 'logo-source.png');
const hasMaster = fs.existsSync(master);
const svgSource = path.join(buildDir, 'logo.svg');

/** Render the mark at an exact square size, whatever the source happens to be. */
const render = async (size) => {
  if (hasMaster) {
    return sharp(master).resize(size, size, { kernel: 'lanczos3' }).png({ compressionLevel: 9 }).toBuffer();
  }
  const svg = fs.readFileSync(svgSource);
  return sharp(svg, { density: 384 }).resize(size, size).png({ compressionLevel: 9 }).toBuffer();
};

const meta = hasMaster ? await sharp(master).metadata() : { width: 512, height: 512 };
console.log(`source: ${hasMaster ? 'logo-source.png' : 'logo.svg'} (${meta.width}×${meta.height})`);

/* ------------------------------------------------------------ raster sizes */
const sizes = [512, 256, 128, 64, 48, 32, 24, 16];
const png = {};
for (const size of sizes) {
  const buffer = await render(size);
  png[size] = buffer;
  fs.writeFileSync(path.join(buildDir, `icon-${size}.png`), buffer);
}
fs.writeFileSync(path.join(buildDir, 'icon.png'), await render(1024));
fs.writeFileSync(path.join(buildDir, 'app-icon.png'), png[512]);

/* ------------------------------------------------------- multi-size favicon */
/**
 * Windows/Explorer only renders PNG-compressed ICO entries for 256 px; the
 * smaller sizes must be plain DIBs or the icon silently falls back to the
 * generic executable glyph (blank logo in Explorer, Start menu and shortcuts).
 */
async function toDib(png, size) {
  const { data } = await sharp(png).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const header = Buffer.alloc(40);
  header.writeUInt32LE(40, 0); // biSize
  header.writeInt32LE(size, 4); // biWidth
  header.writeInt32LE(size * 2, 8); // biHeight (XOR + AND)
  header.writeUInt16LE(1, 12); // biPlanes
  header.writeUInt16LE(32, 14); // biBitCount
  header.writeUInt32LE(0, 16); // BI_RGB
  header.writeUInt32LE(size * size * 4, 20); // biSizeImage

  const xor = Buffer.alloc(size * size * 4);
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const src = ((size - 1 - y) * size + x) * 4;
      const dst = (y * size + x) * 4;
      xor[dst] = data[src + 2];
      xor[dst + 1] = data[src + 1];
      xor[dst + 2] = data[src];
      xor[dst + 3] = data[src + 3];
    }
  }

  const stride = Math.ceil(size / 32) * 4;
  const mask = Buffer.alloc(stride * size);
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      if (data[((size - 1 - y) * size + x) * 4 + 3] === 0) mask[y * stride + (x >> 3)] |= 0x80 >> (x & 7);
    }
  }

  return Buffer.concat([header, xor, mask]);
}

const icoSizes = [256, 128, 64, 48, 32, 24, 16];
const icoData = {};
for (const size of icoSizes) {
  icoData[size] = size >= 256 ? png[size] : await toDib(png[size], size);
}
const header = Buffer.alloc(6);
header.writeUInt16LE(0, 0);
header.writeUInt16LE(1, 2);
header.writeUInt16LE(icoSizes.length, 4);
let offset = 6 + icoSizes.length * 16;
const entries = [];
for (const size of icoSizes) {
  const data = icoData[size];
  const entry = Buffer.alloc(16);
  entry[0] = size >= 256 ? 0 : size;
  entry[1] = size >= 256 ? 0 : size;
  entry.writeUInt16LE(1, 4);
  entry.writeUInt16LE(32, 6);
  entry.writeUInt32LE(data.length, 8);
  entry.writeUInt32LE(offset, 12);
  offset += data.length;
  entries.push(entry);
}
const ico = Buffer.concat([header, ...entries, ...icoSizes.map((s) => icoData[s])]);
fs.writeFileSync(path.join(buildDir, 'icon.ico'), ico);

/* --------------------------------------------------- renderer (the app UI) */
fs.writeFileSync(path.join(rendererDir, 'favicon.ico'), ico);
fs.writeFileSync(path.join(rendererDir, 'logo.png'), png[256]);
fs.writeFileSync(path.join(rendererDir, 'app-icon.png'), png[512]);

/* An SVG wrapper keeps every existing `logo.svg` reference working (renderer,
   installer file list, README) without shipping a vector that no longer exists.
   The embedded 256 px PNG is ~90 KB and only ever displayed at 36–112 px. */
const embedded = (await render(256)).toString('base64');
const wrapper = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 256 256" width="256" height="256" role="img" aria-label="FreeDrive by Analoggeek">
  <title>FreeDrive by Analoggeek</title>
  <image width="256" height="256" href="data:image/png;base64,${embedded}"/>
</svg>
`;
if (hasMaster) {
  fs.writeFileSync(path.join(buildDir, 'logo.svg'), wrapper);
  fs.writeFileSync(path.join(rendererDir, 'logo.svg'), wrapper);
  fs.writeFileSync(path.join(webDir, 'logo.svg'), wrapper);
} else {
  fs.copyFileSync(svgSource, path.join(rendererDir, 'logo.svg'));
  fs.copyFileSync(svgSource, path.join(webDir, 'logo.svg'));
}

/* --------------------------------------------------------------- web assets */
fs.writeFileSync(path.join(webDir, 'logo.png'), png[256]);
fs.writeFileSync(path.join(webDir, 'icon.png'), png[256]);
fs.writeFileSync(path.join(webDir, 'icon-512.png'), png[512]);

/* ------------------------------------------------------------- social card */
const tilePng = (await render(220)).toString('base64');
const driveRows = [
  { letter: 'G', name: 'Work Drive', provider: 'Google Drive', color: '#4285F4', y: 190 },
  { letter: 'H', name: 'OneDrive Family', provider: 'Microsoft OneDrive', color: '#0EA5E9', y: 290 },
  { letter: 'T', name: 'TeraBox 1 TB', provider: 'TeraBox', color: '#F43F5E', y: 390 },
  { letter: 'M', name: 'Media Vault', provider: 'Amazon S3', color: '#F59E0B', y: 490 },
];
const social = `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="1200" height="630" viewBox="0 0 1200 630">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#071A3F"/><stop offset="0.55" stop-color="#04112A"/><stop offset="1" stop-color="#01060F"/>
    </linearGradient>
    <radialGradient id="g1" cx="0.12" cy="0.08" r="0.7">
      <stop offset="0" stop-color="#2F86FF" stop-opacity="0.3"/><stop offset="1" stop-color="#2F86FF" stop-opacity="0"/>
    </radialGradient>
    <radialGradient id="g2" cx="0.94" cy="0.96" r="0.6">
      <stop offset="0" stop-color="#22D3EE" stop-opacity="0.2"/><stop offset="1" stop-color="#22D3EE" stop-opacity="0"/>
    </radialGradient>
    <linearGradient id="word" x1="0" y1="0" x2="1" y2="0">
      <stop offset="0" stop-color="#EAF2FF"/><stop offset="0.6" stop-color="#7FB2FF"/><stop offset="1" stop-color="#38BDF8"/>
    </linearGradient>
    <linearGradient id="line" x1="0" y1="0" x2="1" y2="0">
      <stop offset="0" stop-color="#2F86FF" stop-opacity="0.85"/><stop offset="1" stop-color="#22D3EE" stop-opacity="0"/>
    </linearGradient>
  </defs>

  <rect width="1200" height="630" fill="url(#bg)"/>
  <rect width="1200" height="630" fill="url(#g1)"/>
  <rect width="1200" height="630" fill="url(#g2)"/>

  <image x="84" y="70" width="220" height="220" xlink:href="data:image/png;base64,${tilePng}"/>

  <text x="84" y="392" font-family="DejaVu Sans, sans-serif" font-size="80" font-weight="bold" letter-spacing="-2">
    <tspan fill="#F4F8FF">Free</tspan><tspan fill="url(#word)">Drive</tspan>
  </text>
  <text x="86" y="446" font-family="DejaVu Sans, sans-serif" font-size="30" fill="#9FB2D4">Unlimited cloud drives on Windows.</text>
  <text x="86" y="476" font-family="DejaVu Sans, sans-serif" font-size="21" fill="#4D9BFF" letter-spacing="1">BY ANALOGGEEK</text>
  <rect x="86" y="498" width="380" height="2" fill="url(#line)"/>
  <text x="86" y="544" font-family="DejaVu Sans, sans-serif" font-size="23" fill="#6F87AD">33 providers · real drive letters · proprietary</text>

  ${driveRows
    .map(
      (row) => `<g>
    <rect x="700" y="${row.y}" width="416" height="76" rx="18" fill="#FFFFFF" fill-opacity="0.04" stroke="#9FC6FF" stroke-opacity="0.14"/>
    <rect x="718" y="${row.y + 18}" width="40" height="40" rx="12" fill="${row.color}" fill-opacity="0.22"/>
    <text x="738" y="${row.y + 45}" font-family="DejaVu Sans, sans-serif" font-size="18" font-weight="bold" fill="${row.color}" text-anchor="middle">${row.letter}</text>
    <text x="774" y="${row.y + 34}" font-family="DejaVu Sans, sans-serif" font-size="20" fill="#E7EFFC">${row.name}</text>
    <text x="774" y="${row.y + 58}" font-family="DejaVu Sans, sans-serif" font-size="15" fill="#6F87AD">${row.provider}</text>
    <text x="1088" y="${row.y + 45}" font-family="DejaVu Sans, sans-serif" font-size="19" font-weight="bold" fill="#C7D8F2" text-anchor="end">${row.letter}:</text>
  </g>`,
    )
    .join('')}
</svg>`;
await sharp(Buffer.from(social), { density: 144 }).resize(1200, 630).png().toFile(path.join(webDir, 'social.png'));

console.log('Icons, SVG wrapper and social card generated.');

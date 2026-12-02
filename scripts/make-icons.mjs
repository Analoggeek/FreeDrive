#!/usr/bin/env node
/** Renders build/logo.svg into PNG sizes + a multi-resolution icon.ico (no Windows tools needed). */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const buildDir = path.join(root, 'app', 'build');
const rendererDir = path.join(root, 'app', 'src', 'renderer');
const svg = fs.readFileSync(path.join(buildDir, 'logo.svg'));

const sizes = [512, 256, 128, 64, 48, 32, 24, 16];
for (const size of sizes) {
  await sharp(svg, { density: 384 }).resize(size, size).png().toFile(path.join(buildDir, `icon-${size}.png`));
}
await sharp(svg, { density: 384 }).resize(1024, 1024).png().toFile(path.join(buildDir, 'icon.png'));
await sharp(svg, { density: 384 }).resize(512, 512).png().toFile(path.join(buildDir, 'app-icon.png'));

const icoSizes = [256, 128, 64, 48, 32, 24, 16];
const images = icoSizes.map((size) => ({ size, data: fs.readFileSync(path.join(buildDir, `icon-${size}.png`)) }));
const header = Buffer.alloc(6);
header.writeUInt16LE(0, 0);
header.writeUInt16LE(1, 2);
header.writeUInt16LE(images.length, 4);
let offset = 6 + images.length * 16;
const entries = [];
for (const image of images) {
  const entry = Buffer.alloc(16);
  entry[0] = image.size >= 256 ? 0 : image.size;
  entry[1] = image.size >= 256 ? 0 : image.size;
  entry.writeUInt16LE(1, 4);
  entry.writeUInt16LE(32, 6);
  entry.writeUInt32LE(image.data.length, 8);
  entry.writeUInt32LE(offset, 12);
  offset += image.data.length;
  entries.push(entry);
}
fs.writeFileSync(path.join(buildDir, 'icon.ico'), Buffer.concat([header, ...entries, ...images.map((i) => i.data)]));

fs.copyFileSync(path.join(buildDir, 'logo.svg'), path.join(rendererDir, 'logo.svg'));
fs.copyFileSync(path.join(buildDir, 'app-icon.png'), path.join(rendererDir, 'app-icon.png'));
fs.copyFileSync(path.join(buildDir, 'icon.ico'), path.join(rendererDir, 'favicon.ico'));

/* ------------------------------------------- site assets (served from the root) */
const webDir = path.join(root, 'assets');
fs.mkdirSync(webDir, { recursive: true });
fs.copyFileSync(path.join(buildDir, 'logo.svg'), path.join(webDir, 'logo.svg'));
await sharp(svg, { density: 384 }).resize(256, 256).png().toFile(path.join(webDir, 'icon.png'));

const tilePng = (await sharp(svg, { density: 384 }).resize(220, 220).png().toBuffer()).toString('base64');
const driveRows = [
  { letter: 'G', name: 'Work Drive', provider: 'Google Drive', color: '#4285F4', y: 190 },
  { letter: 'H', name: 'OneDrive Family', provider: 'Microsoft OneDrive', color: '#0EA5E9', y: 290 },
  { letter: 'T', name: 'TeraBox 1 TB', provider: 'TeraBox', color: '#F43F5E', y: 390 },
  { letter: 'M', name: 'Media Vault', provider: 'Amazon S3', color: '#F59E0B', y: 490 },
];
const social = `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="1200" height="630" viewBox="0 0 1200 630">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#0C1024"/><stop offset="0.55" stop-color="#070A15"/><stop offset="1" stop-color="#05070E"/>
    </linearGradient>
    <radialGradient id="g1" cx="0.12" cy="0.08" r="0.7">
      <stop offset="0" stop-color="#7C5CFF" stop-opacity="0.32"/><stop offset="1" stop-color="#7C5CFF" stop-opacity="0"/>
    </radialGradient>
    <radialGradient id="g2" cx="0.92" cy="0.95" r="0.6">
      <stop offset="0" stop-color="#22D3EE" stop-opacity="0.22"/><stop offset="1" stop-color="#22D3EE" stop-opacity="0"/>
    </radialGradient>
    <linearGradient id="word" x1="0" y1="0" x2="1" y2="0">
      <stop offset="0" stop-color="#A78BFA"/><stop offset="0.6" stop-color="#818CF8"/><stop offset="1" stop-color="#22D3EE"/>
    </linearGradient>
    <linearGradient id="line" x1="0" y1="0" x2="1" y2="0">
      <stop offset="0" stop-color="#8B5CF6" stop-opacity="0.8"/><stop offset="1" stop-color="#22D3EE" stop-opacity="0"/>
    </linearGradient>
  </defs>

  <rect width="1200" height="630" fill="url(#bg)"/>
  <rect width="1200" height="630" fill="url(#g1)"/>
  <rect width="1200" height="630" fill="url(#g2)"/>

  <image x="84" y="76" width="220" height="220" xlink:href="data:image/png;base64,${tilePng}"/>

  <text x="84" y="392" font-family="DejaVu Sans, sans-serif" font-size="80" font-weight="bold" letter-spacing="-2">
    <tspan fill="#F4F6FF">Free</tspan><tspan fill="url(#word)">Drive</tspan>
  </text>
  <text x="86" y="446" font-family="DejaVu Sans, sans-serif" font-size="30" fill="#9AA3BA">Unlimited cloud drives on Windows.</text>
  <text x="86" y="474" font-family="DejaVu Sans, sans-serif" font-size="21" fill="#7C5CFF" letter-spacing="1">BY ANALOGGEEK</text>
  <rect x="86" y="494" width="380" height="2" fill="url(#line)"/>
  <text x="86" y="540" font-family="DejaVu Sans, sans-serif" font-size="23" fill="#6F7893">33 providers · real drive letters · proprietary</text>

  ${driveRows
    .map(
      (row) => `<g>
    <rect x="700" y="${row.y}" width="416" height="76" rx="18" fill="#FFFFFF" fill-opacity="0.04" stroke="#FFFFFF" stroke-opacity="0.09"/>
    <rect x="718" y="${row.y + 18}" width="40" height="40" rx="12" fill="${row.color}" fill-opacity="0.22"/>
    <text x="738" y="${row.y + 45}" font-family="DejaVu Sans, sans-serif" font-size="18" font-weight="bold" fill="${row.color}" text-anchor="middle">${row.letter}</text>
    <text x="774" y="${row.y + 34}" font-family="DejaVu Sans, sans-serif" font-size="20" fill="#E7EAF5">${row.name}</text>
    <text x="774" y="${row.y + 58}" font-family="DejaVu Sans, sans-serif" font-size="15" fill="#6F7893">${row.provider}</text>
    <text x="1088" y="${row.y + 45}" font-family="DejaVu Sans, sans-serif" font-size="19" font-weight="bold" fill="#C7CEE2" text-anchor="end">${row.letter}:</text>
  </g>`,
    )
    .join('')}
</svg>`;
await sharp(Buffer.from(social), { density: 144 }).resize(1200, 630).png().toFile(path.join(webDir, 'social.png'));

console.log('Icons and social card generated.');

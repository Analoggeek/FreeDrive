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
console.log('Icons generated.');

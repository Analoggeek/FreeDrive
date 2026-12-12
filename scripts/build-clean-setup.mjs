#!/usr/bin/env node
/**
 * Clean-room single-file installer.
 *
 * The previous pipeline (resedit for icon/version + a hand-written SEA resource injector) produced
 * images whose checksum did not match and whose 30 MB payload lived inside `.rsrc`. Everything
 * Windows needs at load time is now left exactly as Microsoft shipped it:
 *
 *   1. copy the official node.exe
 *   2. let postject inject the SEA blob (the tool Node's own documentation uses)
 *   3. flip the subsystem word to GUI so double-clicking does not leave a console window
 *   4. write a checksum of 0 ("not computed" — the loader accepts it, a wrong value is worse)
 *
 * No section moves, no resource rewriting, no appended stubs.
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import * as esbuild from 'esbuild';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
const version = process.env.FREEDRIVE_VERSION || pkg.version;
const distDir = path.join(root, 'dist');
const workDir = path.join(root, '.build', 'clean-setup');
const assetsDir = path.join(workDir, 'assets');

const FUSE = 'NODE_SEA_FUSE_fce680ab2cc467b6e072b8b5df1996b2';
const human = (bytes) => `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
const step = (label) => console.log(`\n▸ ${label}`);

fs.rmSync(workDir, { recursive: true, force: true });
fs.mkdirSync(assetsDir, { recursive: true });
fs.mkdirSync(distDir, { recursive: true });

/* 1 — stage the assets the running app reads back out of itself ----------------- */
step('Staging assets');
function copyTree(from, to) {
  fs.mkdirSync(to, { recursive: true });
  for (const entry of fs.readdirSync(from, { withFileTypes: true })) {
    const src = path.join(from, entry.name);
    const dst = path.join(to, entry.name);
    if (entry.isDirectory()) copyTree(src, dst);
    else fs.copyFileSync(src, dst);
  }
}
copyTree(path.join(root, 'app', 'src', 'renderer'), path.join(assetsDir, 'ui'));
for (const name of ['index.html', 'styles.css', 'brand-logos.js', 'app.js', 'logo.png', 'app-icon.png', 'favicon.ico', 'logo.svg']) {
  const file = path.join(assetsDir, 'ui', name);
  if (!fs.existsSync(file)) console.warn(`   ! ui/${name} missing`);
}
fs.mkdirSync(path.join(assetsDir, 'engine'), { recursive: true });
const engineGz = path.join(assetsDir, 'engine', 'rclone.exe.gz');
const engineSource = path.join(root, 'vendor', 'engine', 'rclone.exe.gz');
if (fs.existsSync(engineSource)) {
  fs.copyFileSync(engineSource, engineGz);
} else {
  // Deterministic gzip (fixed mtime) of the vendored engine.
  const raw = fs.readFileSync(path.join(root, 'vendor', 'engine', 'rclone.exe'));
  fs.writeFileSync(engineGz, zlib.gzipSync(raw, { level: 9, mtime: 0 }));
}
console.log(`   engine ${human(fs.statSync(engineGz).size)} compressed`);
fs.mkdirSync(path.join(assetsDir, 'meta'), { recursive: true });
fs.writeFileSync(
  path.join(assetsDir, 'meta', 'version.json'),
  JSON.stringify({ version, node: process.versions.node, build: new Date().toISOString() }, null, 2),
);
fs.mkdirSync(path.join(assetsDir, 'icon'), { recursive: true });
fs.copyFileSync(path.join(root, 'app', 'build', 'icon.ico'), path.join(assetsDir, 'icon', 'FreeDrive.ico'));
fs.mkdirSync(path.join(assetsDir, 'notice'), { recursive: true });
fs.copyFileSync(path.join(root, 'THIRD_PARTY_NOTICES.md'), path.join(assetsDir, 'notice', 'THIRD_PARTY_NOTICES.md'));

/* 2 — bundle the main process (SEA embeds one script, not a module tree) -------- */
step('Bundling the main process');
const mainOut = path.join(workDir, 'main.cjs');
await esbuild.build({
  entryPoints: [path.join(root, 'app', 'src', 'main', 'index.js')],
  bundle: true,
  platform: 'node',
  format: 'cjs',
  target: 'node22',
  outfile: mainOut,
  minify: false,
  legalComments: 'none',
  logLevel: 'warning',
  define: { 'process.env.FREEDRIVE_BUILD': JSON.stringify('release') },
});
console.log(`   main.cjs ${human(fs.statSync(mainOut).size)}`);

/* 3 — the SEA configuration and blob ------------------------------------------- */
step('Generating the SEA blob');
const seaConfig = {
  main: mainOut,
  output: path.join(workDir, 'sea-prep.blob'),
  disableExperimentalSEAWarning: true,
  useSnapshot: false,
  useCodeCache: false,
  assets: Object.fromEntries(
    Object.entries({
      'ui/index.html': path.join(assetsDir, 'ui', 'index.html'),
      'ui/styles.css': path.join(assetsDir, 'ui', 'styles.css'),
      'ui/brand-logos.js': path.join(assetsDir, 'ui', 'brand-logos.js'),
      'ui/app.js': path.join(assetsDir, 'ui', 'app.js'),
      'ui/logo.png': path.join(assetsDir, 'ui', 'logo.png'),
      'ui/app-icon.png': path.join(assetsDir, 'ui', 'app-icon.png'),
      'ui/favicon.ico': path.join(assetsDir, 'ui', 'favicon.ico'),
      'ui/logo.svg': path.join(assetsDir, 'ui', 'logo.svg'),
      'engine/rclone.exe.gz': path.join(assetsDir, 'engine', 'rclone.exe.gz'),
      'icon/FreeDrive.ico': path.join(assetsDir, 'icon', 'FreeDrive.ico'),
      'meta/version.json': path.join(assetsDir, 'meta', 'version.json'),
      'notice/THIRD_PARTY_NOTICES.md': path.join(assetsDir, 'notice', 'THIRD_PARTY_NOTICES.md'),
    }).filter(([, file]) => fs.existsSync(file)),
  ),
};
const seaConfigPath = path.join(workDir, 'sea-config.json');
fs.writeFileSync(seaConfigPath, JSON.stringify(seaConfig, null, 2));
execFileSync(process.execPath, ['--experimental-sea-config', seaConfigPath], { stdio: 'inherit' });
const blobSize = fs.statSync(seaConfig.output).size;
console.log(`   blob ${human(blobSize)}`);

/* 4 — copy the stock runtime, inject, patch two words --------------------------- */
step('Injecting into a stock node.exe');
const exeName = 'FreeDrive-Setup-win-x64.exe';   // stable: releases/latest/download/FreeDrive-Setup-win-x64.exe
const exePath = path.join(distDir, exeName);
fs.copyFileSync(path.join(root, 'vendor', 'win', 'node.exe'), exePath);
// Run postject's CLI through node: execFileSync cannot start a .cmd shim on Windows.
const postjectCli = path.join(root, 'node_modules', 'postject', 'dist', 'cli.js');
if (!fs.existsSync(postjectCli)) throw new Error(`postject CLI not found at ${postjectCli} — run npm install`);
execFileSync(
  process.execPath,
  [postjectCli, exePath, 'NODE_SEA_BLOB', seaConfig.output, '--sentinel-fuse', FUSE],
  { stdio: 'inherit' },
);

let exe = fs.readFileSync(exePath);
const peOffset = exe.readUInt32LE(0x3c);
const optOffset = peOffset + 24;
const magic = exe.readUInt16LE(optOffset);
if (magic !== 0x20b) throw new Error(`unexpected optional header magic 0x${magic.toString(16)}`);

// Subsystem: GUI (2) instead of console (3). One 16-bit field, nothing moves.
const subsystemOffset = optOffset + 68;
exe.writeUInt16LE(2, subsystemOffset);
// Checksum: 0 means "not computed", which the loader accepts. A stale value is not worth risking.
exe.writeUInt32LE(0, optOffset + 64);
// Authenticode: postject appends the blob over the region the old signature lived in, leaving a
// security directory that points at bytes which are no longer a signature ("signature seems
// corrupted"). The build is unsigned, so the safest thing is no pointer at all.
const dirsOffset = optOffset + (magic === 0x20b ? 112 : 96);
exe.writeUInt32LE(0, dirsOffset + 4 * 8);       // SECURITY directory RVA
exe.writeUInt32LE(0, dirsOffset + 4 * 8 + 4);   // SECURITY directory size
fs.writeFileSync(exePath, exe);
console.log('   subsystem → GUI, checksum → 0, stale signature directory cleared');

/* 5 — structural verification (what the Windows loader checks first) ------------- */
step('Verifying the image');
const problems = [];
{
  const buf = fs.readFileSync(exePath);
  const pe = buf.readUInt32LE(0x3c);
  if (buf.toString('latin1', pe, pe + 4) !== 'PE\0\0') problems.push('missing PE signature');
  const machine = buf.readUInt16LE(pe + 4);
  const nsec = buf.readUInt16LE(pe + 6);
  if (machine !== 0x8664) problems.push(`machine 0x${machine.toString(16)} is not x64`);
  const opt = pe + 24;
  if (buf.readUInt16LE(opt) !== 0x20b) problems.push('optional header is not PE32+');
  if (buf.readUInt16LE(opt + 68) !== 2) problems.push('subsystem is not GUI');
  if (buf.readUInt32LE(opt + 64) !== 0) problems.push('checksum is not zero');
  const sizeOfImage = buf.readUInt32LE(opt + 56);
  const sizeOfHeaders = buf.readUInt32LE(opt + 60);
  if (sizeOfHeaders % 0x200) problems.push('SizeOfHeaders is not file-aligned');
  let prevEnd = 0;
  let lastEnd = 0;
  for (let i = 0; i < nsec; i += 1) {
    const off = opt + buf.readUInt16LE(pe + 20) + i * 40;
    const name = buf.toString('latin1', off, off + 8).replace(/\0+$/, '');
    const vsize = buf.readUInt32LE(off + 8);
    const vaddr = buf.readUInt32LE(off + 12);
    const rsize = buf.readUInt32LE(off + 16);
    const rptr = buf.readUInt32LE(off + 20);
    if (vaddr % 0x1000) problems.push(`${name} RVA is not section-aligned`);
    if (rptr % 0x200) problems.push(`${name} raw pointer is not file-aligned`);
    if (vaddr < prevEnd) problems.push(`${name} overlaps the previous section`);
    if (rptr && rptr + rsize > buf.length) problems.push(`${name} raw data runs past EOF`);
    prevEnd = vaddr + Math.max(vsize, rsize);
    lastEnd = Math.max(lastEnd, prevEnd);
  }
  if (sizeOfImage < lastEnd) problems.push(`SizeOfImage 0x${sizeOfImage.toString(16)} < 0x${lastEnd.toString(16)}`);
  const entry = buf.readUInt32LE(opt + 16);
  if (entry >= sizeOfImage) problems.push('entry point lies outside the image');
  const secDir = dirsOffset;
  if (buf.readUInt32LE(secDir + 32) || buf.readUInt32LE(secDir + 36)) problems.push('security directory is not empty');
}
{
  // The SEA blob records each asset by name; if one is missing the installer would only fail later,
  // on the user's machine, in the middle of setup.
  const buf = fs.readFileSync(exePath);
  for (const name of Object.keys(seaConfig.assets)) {
    if (!buf.includes(Buffer.from(name, 'utf8'))) problems.push(`asset “${name}” is not inside the image`);
  }
}

for (const problem of problems) console.error(`   ! ${problem}`);
if (problems.length) {
  console.error('\nImage is not loadable — refusing to publish it.');
  process.exit(1);
}
console.log('   ✓ x64 PE32+, GUI subsystem, zero checksum, no stale signature, sections aligned and ordered');

/* 6 — report ------------------------------------------------------------------- */
const sha = crypto.createHash('sha256').update(exe).digest('hex');
fs.writeFileSync(path.join(distDir, `${exeName}.sha256`), `${sha}  ${exeName}\n`);
console.log(`\n✔ ${path.relative(root, exePath)}`);
console.log(`  size    ${human(exe.length)}`);
console.log(`  sha256  ${sha}`);
console.log(`  version ${version}`);

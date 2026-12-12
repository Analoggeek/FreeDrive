#!/usr/bin/env node
/**
 * Builds FreeDrive-Setup-win-x64.exe — a single self-contained Windows installer
 * and application in one file (Node.js single-executable-application).
 *
 *   node scripts/build-windows.mjs
 *
 * Steps
 *   1. bundle the main process with esbuild (one CommonJS file, no dependencies)
 *   2. gzip the rclone engine so the setup file stays small
 *   3. write the SEA manifest with the UI, engine, version and notices as assets
 *   4. generate the SEA blob, copy node.exe, patch icon + version info, inject blob
 *   5. verify the result (blob present, icon replaced, GUI subsystem)
 */
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import * as esbuild from 'esbuild';
import * as ResEdit from 'resedit';
import { injectSeaBlob, verifySeaResource, setSeaFuse, verifySeaFuse, verifyPeLayout } from './pe-sea.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const appDir = path.join(root, 'app');
const distDir = path.join(root, 'dist');
const workDir = path.join(root, '.build');
const pkg = JSON.parse(fs.readFileSync(path.join(appDir, 'package.json'), 'utf8'));
const version = process.env.FREEDRIVE_VERSION || pkg.version;

const nodeExe = path.join(root, 'vendor', 'win', 'node.exe');
const rcloneExe = path.join(root, 'vendor', 'engine', 'rclone.exe');
const iconFile = path.join(appDir, 'build', 'icon.ico');
const uiDir = path.join(appDir, 'src', 'renderer');

const log = (msg) => console.log(`  ${msg}`);
const step = (msg) => console.log(`\n▸ ${msg}`);

function human(bytes) {
  return `${(bytes / 1e6).toFixed(1)} MB`;
}

for (const required of [nodeExe, rcloneExe, iconFile]) {
  if (!fs.existsSync(required)) {
    console.error(`Missing build input: ${path.relative(root, required)} — run "node scripts/fetch-vendor.mjs" first.`);
    process.exit(1);
  }
}

fs.rmSync(workDir, { recursive: true, force: true });
fs.mkdirSync(workDir, { recursive: true });
fs.mkdirSync(distDir, { recursive: true });

/* 1 — main-process bundle ---------------------------------------------------- */
step('Bundling the application');
const mainOut = path.join(workDir, 'main.js');
await esbuild.build({
  entryPoints: [path.join(appDir, 'src', 'main', 'index.js')],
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
log(`main.js ${human(fs.statSync(mainOut).size)}`);

/* 2 — engine ----------------------------------------------------------------- */
step('Compressing the storage engine');
const gzPath = path.join(workDir, 'rclone.exe.gz');
const gz = zlib.gzipSync(fs.readFileSync(rcloneExe), { level: 9 });
fs.writeFileSync(gzPath, gz);
log(`rclone.exe ${human(fs.statSync(rcloneExe).size)} → ${human(gz.length)} compressed`);

/* 3 — assets & manifest ------------------------------------------------------- */
step('Preparing assets');
const assetsDir = path.join(workDir, 'assets');
fs.mkdirSync(path.join(assetsDir, 'ui'), { recursive: true });
fs.mkdirSync(path.join(assetsDir, 'engine'), { recursive: true });
fs.mkdirSync(path.join(assetsDir, 'meta'), { recursive: true });
fs.mkdirSync(path.join(assetsDir, 'notice'), { recursive: true });

const uiFiles = ['index.html', 'styles.css', 'brand-logos.js', 'app.js', 'logo.png', 'logo.svg', 'favicon.ico', 'app-icon.png'];
for (const file of uiFiles) {
  fs.copyFileSync(path.join(uiDir, file), path.join(assetsDir, 'ui', file));
}
fs.copyFileSync(gzPath, path.join(assetsDir, 'engine', 'rclone.exe.gz'));

const noticeFile = path.join(root, 'THIRD_PARTY_NOTICES.md');
if (fs.existsSync(noticeFile)) {
  fs.copyFileSync(noticeFile, path.join(assetsDir, 'notice', 'THIRD_PARTY_NOTICES.md'));
} else {
  fs.writeFileSync(path.join(assetsDir, 'notice', 'THIRD_PARTY_NOTICES.md'), 'FreeDrive third-party notices.\n');
}

const buildInfo = {
  version,
  // Reproducible: honour SOURCE_DATE_EPOCH so two builds of the same source hash identically.
  build: new Date(
    (process.env.SOURCE_DATE_EPOCH ? Number(process.env.SOURCE_DATE_EPOCH) : Date.now() / 1000) * 1000,
  ).toISOString().slice(0, 19).replace('T', ' '),
  node: process.versions.node,
  engine: 'rclone (npm rclone-static-win32)',
};
fs.writeFileSync(path.join(assetsDir, 'meta', 'version.json'), JSON.stringify(buildInfo, null, 2));

const seaConfig = {
  main: mainOut,
  output: path.join(workDir, 'sea.blob'),
  disableExperimentalSEAWarning: true,
  useSnapshot: false,
  useCodeCache: false,
  assets: {
    'ui/index.html': path.join(assetsDir, 'ui', 'index.html'),
    'ui/styles.css': path.join(assetsDir, 'ui', 'styles.css'),
    'ui/brand-logos.js': path.join(assetsDir, 'ui', 'brand-logos.js'),
    'ui/app.js': path.join(assetsDir, 'ui', 'app.js'),
    'ui/logo.png': path.join(assetsDir, 'ui', 'logo.png'),
    'ui/logo.svg': path.join(assetsDir, 'ui', 'logo.svg'),
    'ui/favicon.ico': path.join(assetsDir, 'ui', 'favicon.ico'),
    'ui/app-icon.png': path.join(assetsDir, 'ui', 'app-icon.png'),
    'engine/rclone.exe.gz': path.join(assetsDir, 'engine', 'rclone.exe.gz'),
    'meta/version.json': path.join(assetsDir, 'meta', 'version.json'),
    'notice/THIRD_PARTY_NOTICES.md': path.join(assetsDir, 'notice', 'THIRD_PARTY_NOTICES.md'),
  },
};
const seaConfigPath = path.join(workDir, 'sea-config.json');
fs.writeFileSync(seaConfigPath, JSON.stringify(seaConfig, null, 2));

step('Generating the single-executable blob');
execFileSync(process.execPath, ['--experimental-sea-config', seaConfigPath], { stdio: 'inherit' });
log(`sea.blob ${human(fs.statSync(seaConfig.output).size)}`);

/* 4 — Windows executable ------------------------------------------------------ */
step('Assembling FreeDrive.exe');
const exeName = `FreeDrive-${version}-Setup-win-x64.exe`;
const exePath = path.join(distDir, exeName);
fs.copyFileSync(nodeExe, exePath);
log(`base node.exe ${human(fs.statSync(nodeExe).size)}`);

/** PE optional-header Subsystem: 2 = GUI, 3 = console. Avoids a console window. */
function setGuiSubsystem(file) {
  const data = fs.readFileSync(file);
  const peOffset = data.readUInt32LE(0x3c);
  if (data.readUInt32LE(peOffset) !== 0x00004550) throw new Error('Not a PE file');
  const optionalStart = peOffset + 24;
  const magic = data.readUInt16LE(optionalStart);
  const subsystemOffset = optionalStart + (magic === 0x20b ? 24 + 44 : 24 + 44);
  data.writeUInt16LE(2, subsystemOffset);
  fs.writeFileSync(file, data);
  return { magic, subsystem: data.readUInt16LE(subsystemOffset) };
}

// Icon + version resources (no wine / no Windows toolchain needed)
const exeData = fs.readFileSync(exePath);
const exe = ResEdit.NtExecutable.from(exeData, { ignoreCert: true });
const res = ResEdit.NtExecutableResource.from(exe);

const iconData = ResEdit.Data.IconFile.from(fs.readFileSync(iconFile));
ResEdit.Resource.IconGroupEntry.replaceIconsForResource(
  res.entries,
  1,
  1033,
  iconData.icons.map((item) => item.data),
);

const vi = ResEdit.Resource.VersionInfo.createEmpty();
vi.setFileVersion(Number(version.split('.')[0]), Number(version.split('.')[1] || 0), Number(version.split('.')[2] || 0), 0);
vi.setProductVersion(Number(version.split('.')[0]), Number(version.split('.')[1] || 0), Number(version.split('.')[2] || 0), 0);
vi.setStringValues(
  { lang: 1033, codepage: 1200 },
  {
    ProductName: 'FreeDrive by Analoggeek',
    FileDescription: 'FreeDrive — unlimited cloud drives for Windows',
    CompanyName: 'Analoggeek',
    LegalCopyright: '© 2026 Analoggeek. Proprietary software — all rights reserved. Bundles rclone (MIT); WinFsp (GPLv3 + FLOSS exception) is installed separately.',
    OriginalFilename: 'FreeDrive.exe',
    InternalName: 'FreeDrive',
    ProductVersion: version,
    FileVersion: version,
  },
);
vi.outputToResourceEntries(res.entries);
res.outputResource(exe);
fs.writeFileSync(exePath, Buffer.from(exe.generate()));
log('icon + version info patched');

const sub = setGuiSubsystem(exePath);
log(`PE subsystem → ${sub.subsystem === 2 ? 'GUI (no console window)' : sub.subsystem}`);

step('Injecting the application payload');
const injected = injectSeaBlob(exePath, fs.readFileSync(seaConfig.output));
log(`RT_RCDATA/NODE_SEA_BLOB ${human(injected.size)} at RVA ${injected.rva.toString(16)}`);
const fuse = setSeaFuse(exePath);
log(fuse.already ? 'sentinel fuse already set' : 'sentinel fuse flipped → runtime runs the bundle');

/* 5 — verify ------------------------------------------------------------------ */
step('Verifying');
const final = fs.readFileSync(exePath);
const resource = verifySeaResource(exePath);
const layout = verifyPeLayout(exePath);
if (!layout.ok) for (const problem of layout.problems) console.error(`   ! ${problem}`);
const checks = {
  'PE section table is loadable': layout.ok,
  'SEA payload resource': resource.ok && resource.size === fs.statSync(seaConfig.output).size,
  'icons preserved': resource.count >= 10,
  'GUI subsystem': (() => {
    const peOffset = final.readUInt32LE(0x3c);
    return final.readUInt16LE(peOffset + 24 + 68) === 2;
  })(),
  'payload size': final.length > 110 * 1024 * 1024,
  'SEA fuse': verifySeaFuse(exePath),
};
for (const [name, ok] of Object.entries(checks)) log(`${ok ? '✓' : '✗'} ${name}`);
if (Object.values(checks).some((v) => !v)) {
  console.error('\nBuild verification failed.');
  process.exit(1);
}

const sha = crypto.createHash('sha256').update(final).digest('hex');
fs.writeFileSync(path.join(distDir, `${exeName}.sha256`), `${sha}  ${exeName}\n`);

console.log(`\n✔ ${path.relative(root, exePath)}`);
console.log(`  size    ${human(final.length)}`);
console.log(`  sha256  ${sha}`);
console.log(`  version ${version}`);

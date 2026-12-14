#!/usr/bin/env node
/**
 * Install / upgrade / uninstall pipeline, end to end.
 *
 * Runs the real `installer.install()` into a throwaway folder, then pretends that folder held an older
 * version and runs it again — which is exactly the "naya setup purane ke upar" case that used to fail
 * silently because the running executable was locked. The Windows-only steps (registry entry,
 * shortcuts, taskkill) no-op off Windows; everything that decides the outcome runs here.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));

let failures = 0;
let checks = 0;
function check(label, ok, detail = '') {
  checks += 1;
  if (ok) {
    console.log(`  ✓ ${label}${detail ? ` — ${detail}` : ''}`);
  } else {
    failures += 1;
    console.log(`  ✗ ${label}${detail ? ` — ${detail}` : ''}`);
  }
}

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'freedrive-install-test-'));
const { paths } = require(path.join(root, 'app', 'src', 'main', 'paths.js'));
paths.installDir = tmp;
paths.engineDir = path.join(tmp, 'engine');
paths.dataDir = path.join(tmp, 'data');
paths.logDir = path.join(paths.dataDir, 'logs');
paths.cacheDir = path.join(paths.dataDir, 'cache');
paths.tempDir = path.join(paths.dataDir, 'tmp');
paths.runtimeFile = path.join(paths.dataDir, 'runtime.json');
fs.mkdirSync(paths.logDir, { recursive: true });

const installer = require(path.join(root, 'app', 'src', 'main', 'installer.js'));
const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));

console.log('\nfresh install');
const first = await installer.install({ silent: true });
const uiDir = path.join(tmp, 'ui');
const uiFiles = fs.existsSync(uiDir) ? fs.readdirSync(uiDir) : [];
check('interface files are written', uiFiles.includes('index.html') && uiFiles.includes('app.js'), `${uiFiles.length} files`);
check('official logos ship with the interface', uiFiles.includes('brand-logos.js'));
check('storage engine is unpacked', fs.statSync(path.join(tmp, 'engine', 'rclone.exe')).size > 10_000_000);
const info = JSON.parse(fs.readFileSync(path.join(tmp, 'install.json'), 'utf8'));
check('install.json records the build version', info.version === pkg.version, info.version);
check('fresh install is not reported as an upgrade', first.upgradedFrom === null);
check('the executable is placed in the install folder', fs.existsSync(path.join(tmp, 'FreeDrive.exe')));

console.log('\nsimulated running copy + older version on disk');
// A drive the user created: an update must never touch the data folder.
fs.mkdirSync(paths.dataDir, { recursive: true });
fs.writeFileSync(path.join(paths.dataDir, 'drives.json'), JSON.stringify({ drives: [{ id: 'keep-me' }] }));
fs.writeFileSync(path.join(tmp, 'install.json'), JSON.stringify({ version: '1.5.0', build: 'old' }, null, 2));
// A parked executable from a previous interrupted update, which the next run must clean up.
fs.writeFileSync(path.join(tmp, 'FreeDrive.exe.old-abc123'), 'stale');

const second = await installer.install({ silent: true });
check('a newer setup recognises the older install', second.upgradedFrom === '1.5.0', String(second.upgradedFrom));
check('the version file is updated', JSON.parse(fs.readFileSync(path.join(tmp, 'install.json'), 'utf8')).version === pkg.version);
check('parked executables from an interrupted update are removed', !fs.existsSync(path.join(tmp, 'FreeDrive.exe.old-abc123')));
check(
  'user data survives the upgrade',
  JSON.parse(fs.readFileSync(path.join(paths.dataDir, 'drives.json'), 'utf8')).drives[0].id === 'keep-me',
);
check('running the same version again is not an upgrade', (await installer.install({ silent: true })).upgradedFrom === null);

console.log('\nremoval');
const removal = await installer.uninstall({ purge: false });
check('uninstall reports success', removal.removed === true);
check('interface is gone immediately', !fs.existsSync(path.join(tmp, 'ui')));
check('install metadata is gone immediately', !fs.existsSync(path.join(tmp, 'install.json')));
check('a plain uninstall keeps the data folder', fs.existsSync(path.join(paths.dataDir, 'drives.json')));
const purgeResult = await installer.uninstall({ purge: true });
check('--purge also removes the data folder', purgeResult.removed === true && !fs.existsSync(paths.dataDir));

try {
  fs.rmSync(tmp, { recursive: true, force: true });
} catch { /* ignore */ }

console.log(failures ? `\n${failures} install check(s) failed` : `\nAll install checks passed (${checks})`);
process.exit(failures ? 1 : 0);

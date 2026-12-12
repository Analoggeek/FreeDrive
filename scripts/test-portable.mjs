#!/usr/bin/env node
/**
 * Portable-mode contract.
 *
 * The portable build is a plain folder: FREEDRIVE_HOME points at it, the app must read its assets
 * from disk and must never try to "install" itself into Program Files.
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
let failures = 0;

function check(name, fn) {
  try {
    fn();
    console.log(`  ✓ ${name}`);
  } catch (error) {
    failures += 1;
    console.log(`  ✗ ${name}\n      ${error.message}`);
  }
}

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

// A fake portable home with the files the app expects.
const home = fs.mkdtempSync(path.join(os.tmpdir(), 'freedrive-portable-'));
fs.cpSync(path.join(root, 'app', 'src', 'renderer'), path.join(home, 'ui'), { recursive: true });
fs.mkdirSync(path.join(home, 'meta'), { recursive: true });
fs.writeFileSync(
  path.join(home, 'meta', 'version.json'),
  JSON.stringify({ version: '0.0.0-test', node: process.version }),
);

const probe = `
const path = require('node:path');
const installer = require(${JSON.stringify(path.join(root, 'app', 'src', 'main', 'installer.js'))});
const { paths } = require(${JSON.stringify(path.join(root, 'app', 'src', 'main', 'paths.js'))});
const out = {
  portable: paths.portable === true,
  installDirMatches: path.resolve(paths.installDir) === path.resolve(process.env.FREEDRIVE_HOME),
  isInstalled: installer.isInstalled(),
  needsSetup: installer.needsSetup(installer.buildInfo()),
  exe: path.basename(installer.installedExe()),
  indexBytes: installer.readAsset('ui/index.html').length,
  logoBytes: installer.readAsset('ui/logo.png').length,
  version: JSON.parse(installer.readAsset('meta/version.json').toString()).version,
};
process.stdout.write(JSON.stringify(out));
`;

const raw = execFileSync(process.execPath, ['-e', probe], {
  env: { ...process.env, FREEDRIVE_HOME: home },
  encoding: 'utf8',
});
const result = JSON.parse(raw);

console.log('\nportable mode');
check('paths.portable is true', () => assert(result.portable, 'paths.portable was false'));
check('install dir is the portable folder', () => assert(result.installDirMatches, 'installDir ignored FREEDRIVE_HOME'));
check('already considered installed', () => assert(result.isInstalled, 'isInstalled() returned false'));
check('never runs the setup/install path', () => assert(result.needsSetup === false, 'needsSetup() returned true'));
check('launcher is FreeDrive.cmd', () => assert(result.exe === 'FreeDrive.cmd', `got ${result.exe}`));
check('ui assets come from disk', () => assert(result.indexBytes > 10000, `index.html was ${result.indexBytes} bytes`));
check('logo is readable', () => assert(result.logoBytes > 1000, `logo.png was ${result.logoBytes} bytes`));
check('meta/version.json is read from disk', () => assert(result.version === '0.0.0-test', `got ${result.version}`));


// Shortcut helpers: a dead .lnk must be detectable so it can be replaced instead of confusing the user.
const winsetupProbe = `
const fs = require('node:fs');
Object.defineProperty(process, 'platform', { value: 'win32' });
process.env.USERPROFILE = ${JSON.stringify(home)};
const w = require(${JSON.stringify(path.join(root, 'app', 'src', 'main', 'winsetup.js'))});
const target = 'C:\\\\Users\\\\nobody\\\\AppData\\\\Local\\\\Programs\\\\FreeDrive\\\\FreeDrive.exe';
const link = ${JSON.stringify(path.join(home, 'fake.lnk'))};
fs.writeFileSync(link, Buffer.concat([Buffer.alloc(76, 0), Buffer.from(target, 'utf16le')]));
process.stdout.write(JSON.stringify({
  target: w.readShortcutTarget(link),
  desktops: w.desktopPaths().then ? 'async' : 'sync',
}));
`;
const shortcut = JSON.parse(execFileSync(process.execPath, ['-e', winsetupProbe], { encoding: 'utf8' }));
check('reads the target out of a .lnk', () => assert(shortcut.target.endsWith('FreeDrive.exe'), shortcut.target));
check('desktopPaths is available for multi-desktop installs', () => assert(shortcut.desktops === 'async', shortcut.desktops));

fs.rmSync(home, { recursive: true, force: true });

console.log(failures ? `\n${failures} portable check(s) failed` : '\nAll portable checks passed');
process.exit(failures ? 1 : 0);

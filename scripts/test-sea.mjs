#!/usr/bin/env node
/**
 * Smoke test for the shipped single-file image.
 *
 * Builds a real single-file executable for the *host* platform from the same bundle and assets the
 * release uses, injects it with postject exactly like the release build, runs it headless, and asks
 * the dashboard for the page, the logo and the stylesheet. That is the check that would have caught
 * 1.2.6 shipping a SEA blob pointed at an unbundled entry point (which exited instantly, on a
 * GUI-subsystem image, with no window and no message).
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { execFileSync, spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import * as esbuild from 'esbuild';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'freedrive-sea-'));
const FUSE = 'NODE_SEA_FUSE_fce680ab2cc467b6e072b8b5df1996b2';
let failures = 0;

const check = (name, ok, detail = '') => {
  console.log(`  ${ok ? '✓' : '✗'} ${name}${ok || !detail ? '' : ` — ${detail}`}`);
  if (!ok) failures += 1;
};

function get(port, pathname) {
  return new Promise((resolve) => {
    const req = http.get({ host: '127.0.0.1', port, path: pathname, timeout: 4000 }, (res) => {
      let bytes = 0;
      res.on('data', (chunk) => { bytes += chunk.length; });
      res.on('end', () => resolve({ status: res.statusCode, bytes, type: res.headers['content-type'] || '' }));
    });
    req.on('timeout', () => req.destroy(new Error('timeout')));
    req.on('error', () => resolve({ status: 0, bytes: 0, type: '' }));
  });
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

console.log('\nsingle-file image');
const bundle = path.join(work, 'main.cjs');
await esbuild.build({
  entryPoints: [path.join(root, 'app', 'src', 'main', 'index.js')],
  bundle: true, platform: 'node', format: 'cjs', target: 'node22',
  outfile: bundle, legalComments: 'none', logLevel: 'error',
});
check('bundle built', fs.statSync(bundle).size > 50_000);

const assets = {
  'ui/index.html': path.join(root, 'app', 'src', 'renderer', 'index.html'),
  'ui/styles.css': path.join(root, 'app', 'src', 'renderer', 'styles.css'),
  'ui/brand-logos.js': path.join(root, 'app', 'src', 'renderer', 'brand-logos.js'),
  'ui/app.js': path.join(root, 'app', 'src', 'renderer', 'app.js'),
  'ui/logo.png': path.join(root, 'app', 'src', 'renderer', 'logo.png'),
  'meta/version.json': null,
};
const versionFile = path.join(work, 'version.json');
fs.writeFileSync(versionFile, JSON.stringify({ version: '0.0.0-sea-test', node: process.versions.node }));
assets['meta/version.json'] = versionFile;

const blob = path.join(work, 'sea.blob');
const config = path.join(work, 'sea-config.json');
fs.writeFileSync(config, JSON.stringify({
  main: bundle, output: blob, disableExperimentalSEAWarning: true,
  useSnapshot: false, useCodeCache: false,
  assets: Object.fromEntries(Object.entries(assets).filter(([, file]) => file && fs.existsSync(file))),
}));
execFileSync(process.execPath, ['--experimental-sea-config', config], { stdio: 'pipe' });

const exe = path.join(work, process.platform === 'win32' ? 'app.exe' : 'app');
fs.copyFileSync(process.execPath, exe);
if (process.platform !== 'win32') fs.chmodSync(exe, 0o755);
execFileSync(process.execPath, [
  path.join(root, 'node_modules', 'postject', 'dist', 'cli.js'),
  exe, 'NODE_SEA_BLOB', blob, '--sentinel-fuse', FUSE,
], { stdio: 'pipe' });
check('blob injected into the host runtime', fs.statSync(exe).size > fs.statSync(process.execPath).size);

// Isolated data dir, headless, no install step: the app must still come up and serve its UI.
const home = path.join(work, 'home');
fs.mkdirSync(home, { recursive: true });
const env = {
  ...process.env,
  HOME: home,
  USERPROFILE: home,
  LOCALAPPDATA: path.join(home, 'AppData', 'Local'),
  APPDATA: path.join(home, 'AppData', 'Roaming'),
  FREEDRIVE_HEADLESS: '1',
  FREEDRIVE_SKIP_SETUP: '1',
};
const child = spawn(exe, ['--headless', '--no-install'], { env, stdio: ['ignore', 'pipe', 'pipe'] });
let output = '';
child.stdout.on('data', (d) => { output += d; });
child.stderr.on('data', (d) => { output += d; });

const runtimeCandidates = [
  path.join(home, '.freedrive-dev', 'runtime.json'),
  path.join(home, '.freedrive', 'runtime.json'),
  path.join(home, 'AppData', 'Local', 'FreeDrive', 'runtime.json'),
  path.join(home, 'AppData', 'Roaming', 'FreeDrive', 'runtime.json'),
];
let runtime = null;
for (let i = 0; i < 60 && !runtime; i += 1) {
  await sleep(500);
  for (const file of runtimeCandidates) {
    try {
      runtime = { ...JSON.parse(fs.readFileSync(file, 'utf8')), file };
      break;
    } catch { /* not yet */ }
  }
}
check('process stays alive', child.exitCode === null, `exited ${child.exitCode}: ${output.slice(0, 300)}`);
check('runtime.json written', Boolean(runtime), output.slice(0, 300));

if (runtime && runtime.port) {
  const index = await get(runtime.port, '/');
  check('GET / returns the dashboard', index.status === 200 && index.bytes > 5000, `${index.status} ${index.bytes}b`);
  const logo = await get(runtime.port, '/logo.png');
  check('GET /logo.png returns the logo', logo.status === 200 && logo.bytes > 1000, `${logo.status} ${logo.bytes}b`);
  const css = await get(runtime.port, '/styles.css');
  check('GET /styles.css returns the stylesheet', css.status === 200 && css.bytes > 5000, `${css.status} ${css.bytes}b`);
}

try { child.kill(); } catch { /* ignore */ }
await sleep(300);
try { child.kill('SIGKILL'); } catch { /* ignore */ }
fs.rmSync(work, { recursive: true, force: true });

console.log(failures ? `\n${failures} single-file check(s) failed` : '\nAll single-file checks passed');
process.exit(failures ? 1 : 0);

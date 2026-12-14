#!/usr/bin/env node
/**
 * Module contract test.
 *
 * `const { log } = require('./util')` where util exports no `log` is legal JavaScript and fails only
 * when that line runs — which for the setup path means "only on Windows". This test resolves every
 * destructured require in app/src/main and fails if a name is missing, so that class of bug cannot
 * reach a release again.
 */
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dir = path.join(root, 'app', 'src', 'main');
const require = createRequire(path.join(root, 'app', 'src', 'main', 'index.js'));

let failures = 0;
const check = (name, ok, detail = '') => {
  console.log(`  ${ok ? '✓' : '✗'} ${name}${ok || !detail ? '' : ` — ${detail}`}`);
  if (!ok) failures += 1;
};

const pattern = /const\s*\{([^}]+)\}\s*=\s*require\('(\.[^']+)'\)/g;
const files = fs.readdirSync(dir).filter((f) => f.endsWith('.js'));
console.log('\nmodule contracts');

let checked = 0;
for (const file of files) {
  const source = fs.readFileSync(path.join(dir, file), 'utf8');
  for (const match of source.matchAll(pattern)) {
    const names = match[1]
      .split(',')
      .map((part) => part.split(':')[0].trim())
      .filter(Boolean);
    const target = match[2];
    let exported;
    try {
      exported = require(path.join(dir, target));
    } catch (error) {
      check(`${file} → ${target} loads`, false, error.message);
      continue;
    }
    for (const name of names) {
      checked += 1;
      const present = exported != null && Object.prototype.hasOwnProperty.call(exported, name) && exported[name] !== undefined;
      check(`${file} → ${target} exports “${name}”`, present, `got ${exported && typeof exported[name]}`);
    }
  }
}

// Every module in app/src/main must at least load on this platform.
for (const file of files) {
  try {
    require(path.join(dir, file));
    check(`${file} loads`, true);
  } catch (error) {
    check(`${file} loads`, false, error.message);
  }
}


// Namespace calls: `winsetup.createShortcuts(...)`, `store.log(...)`, ... must exist on the export.
const namespacePattern = /const\s+(\w+)\s*=\s*require\('(\.[^']+)'\)/g;
const callPattern = (name) => new RegExp(`\\b${name}\\.([A-Za-z_$][\\w$]*)`, 'g');
const missing = new Set();

for (const file of files) {
  const source = fs.readFileSync(path.join(dir, file), 'utf8');
  for (const match of source.matchAll(namespacePattern)) {
    const [, local, target] = match;
    const exported = require(path.join(dir, target));
    for (const usage of source.matchAll(callPattern(local))) {
      const prop = usage[1];
      if (!Object.prototype.hasOwnProperty.call(exported, prop)) {
        missing.add(`${file}: ${local}.${prop}() — ${target} does not export “${prop}”`);
      }
    }
  }
}
for (const problem of missing) check(problem, false);
check('every namespace call resolves', missing.size === 0, `${missing.size} unresolved`);

// ---------------------------------------------------------------- behaviour contracts
console.log('\nbehaviour');


const oauth = require(path.join(dir, 'oauth.js'));
const token = oauth.parseToken('---> {"access_token":"a","refresh_token":"r","expiry":"2030-01-01T00:00:00Z"} <---');
check('oauth.parseToken accepts the rclone wrapper', token.access_token === 'a' && token.refresh_token === 'r');
let tokenRejected = false;
try { oauth.parseToken('not a token'); } catch { tokenRejected = true; }
check('oauth.parseToken rejects junk', tokenRejected);
check(
  'oauth.describeFailure explains a busy loopback port',
  /port|53682/i.test(oauth.describeFailure('Fatal error: failed to start auth webserver on 127.0.0.1:53682', 1)),
);
check(
  'oauth.describeFailure explains a rejected client id',
  /client ID/i.test(oauth.describeFailure('Error: invalid_client', 1)),
);
check(
  'oauth.describeFailure keeps the engine tail for unknown errors',
  /weird failure/.test(oauth.describeFailure('weird failure', 9)),
);
check('oauth exports a way to free the port', typeof oauth.cancelAll === 'function');
check(
  'a custom app ID is passed to rclone as positional arguments',
  JSON.stringify(oauth.authorizeArgs('drive', { clientId: 'ID', clientSecret: 'SEC', configPath: 'c' })) ===
    JSON.stringify(['authorize', 'drive', '--auth-no-open-browser', '--config', 'c', 'ID', 'SEC']),
  oauth.authorizeArgs('drive', { clientId: 'ID', clientSecret: 'SEC', configPath: 'c' }).join(' '),
);
check(
  'no custom app means no stray positional arguments',
  oauth.authorizeArgs('drive', { configPath: 'c' }).length === 5,
);
check(
  'half an app ID (id without secret) is not sent',
  oauth.authorizeArgs('drive', { clientId: 'ID', configPath: 'c' }).length === 5,
);
check(
  'blocked shared app ID is explained with a way out',
  /own OAuth app|token/i.test(
    oauth.describeFailure("Access blocked: This app's request is invalid", 1),
  ),
);
check(
  'redirect URI mismatch names the exact URI',
  oauth.describeFailure('AADSTS50011: The redirect URI specified in the request does not match', 1).includes('53682'),
);
check(
  'admin consent is named as admin consent',
  /admin/i.test(oauth.describeFailure('AADSTS65001: consent required', 1)),
);

const winsetupModule = require(path.join(dir, 'winsetup.js'));
check(
  'tasklist CSV is parsed into PIDs',
  JSON.stringify(winsetupModule.parseTasklistCsv('"FreeDrive.exe","4242","Console","1","80,000 K"\r\n"FreeDrive.exe","77","Console","1","1 K"')) ===
    JSON.stringify([4242, 77]),
);
const removalScript = winsetupModule.uninstallScript({ target: 'C:\\Apps\\FreeDrive', selfPath: 'C:\\Temp\\u.cmd' });
check('removal waits for the app to exit', /timeout \/t 2/.test(removalScript));
check('removal retries instead of giving up', /for \/l %%i in \(1,1,\d+\)/.test(removalScript));
check('removal closes strays that hold the files', /taskkill \/IM rclone\.exe/.test(removalScript) && /taskkill \/IM FreeDrive\.exe/.test(removalScript));
check('removal script deletes itself', /del \/f \/q "%SELF%"/.test(removalScript));
check('removal targets the install folder', removalScript.includes('C:\\Apps\\FreeDrive'));

const installerModule = require(path.join(dir, 'installer.js'));
let attempts = 0;
const retried = await installerModule.withRetry('probe', async () => {
  attempts += 1;
  if (attempts < 3) {
    const error = new Error('locked');
    error.code = 'EBUSY';
    throw error;
  }
  return 'ok';
}, { attempts: 6, delayMs: 1 });
check('locked files are retried, not fatal', retried === 'ok' && attempts === 3, `attempts=${attempts}`);
let hardFailures = 0;
try {
  await installerModule.withRetry('probe', async () => {
    hardFailures += 1;
    const error = new Error('missing');
    error.code = 'ENOENT';
    throw error;
  }, { attempts: 5, delayMs: 1 });
} catch { /* expected */ }
check('real errors are not retried 20 times', hardFailures === 1, `attempts=${hardFailures}`);

const mountsModule = require(path.join(dir, 'mounts.js'));
for (const profile of ['turbo', 'balanced', 'data-saver']) {
  const flags = mountsModule.speedFlags(profile, {});
  const value = (name) => flags[flags.indexOf(name) + 1];
  check(`${profile} sets a directory cache of at least an hour`, /h$/.test(value('--dir-cache-time') || ''));
  check(`${profile} polls for remote changes`, Boolean(value('--poll-interval')));
}
const turbo = mountsModule.speedFlags('turbo', {});
check('turbo allows unlimited transactions per second', turbo[turbo.indexOf('--tpslimit') + 1] === '0');
check('turbo reads ahead 128M', turbo[turbo.indexOf('--vfs-read-ahead') + 1] === '128M');
check('turbo mounts 8 transfers', turbo[turbo.indexOf('--transfers') + 1] === '8');
const saver = mountsModule.speedFlags('data-saver', {});
check('data-saver throttles transfers', Number(saver[saver.indexOf('--transfers') + 1]) <= 2);
check('low-bandwidth mode picks data-saver', mountsModule.speedProfile({}, { lowBandwidth: true }) === 'data-saver');
check('an explicit drive profile wins', mountsModule.speedProfile({ speedProfile: 'balanced' }, { speedProfile: 'turbo' }) === 'balanced');

console.log(failures ? `\n${failures} module contract check(s) failed` : `\nAll module contract checks passed (${checked} imports)`);
process.exit(failures ? 1 : 0);

'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { paths } = require('./paths');
const { run, cleanEngineError } = require('./util');
const { log } = require('./store');

const cache = {
  providers: null,
  version: null,
};

/** Absolute path of the engine binary the user selected (falls back to bundled). */
function enginePath() {
  const preferred = paths.bundledEngine;
  const extra = paths.extraEngine;
  try {
    if (fs.existsSync(extra) && fs.statSync(extra).size > 1_000_000) {
      // The Extra Engines pack is a superset of the bundled engine, so prefer it.
      return extra;
    }
  } catch { /* ignore */ }
  return preferred;
}

function engineStatus() {
  const file = enginePath();
  let present = false;
  let size = 0;
  try {
    present = fs.existsSync(file) && fs.statSync(file).size > 1_000_000;
    size = present ? fs.statSync(file).size : 0;
  } catch { /* ignore */ }
  return {
    path: file,
    present,
    size,
    extraPackInstalled: (() => {
      try {
        return fs.existsSync(paths.extraEngine) && fs.statSync(paths.extraEngine).size > 1_000_000;
      } catch {
        return false;
      }
    })(),
    version: cache.version,
  };
}

async function version() {
  if (cache.version) return cache.version;
  const res = await run(enginePath(), ['version'], { timeout: 20000 });
  const match = /rclone v([0-9][^\s]*)/.exec(`${res.stdout}\n${res.stderr}`);
  cache.version = match ? match[1] : null;
  return cache.version;
}

/** Full provider list straight from the engine — this is what makes "unlimited" real. */
async function backendList() {
  if (cache.providers) return cache.providers;
  const res = await run(enginePath(), ['config', 'providers'], { timeout: 30000 });
  try {
    const parsed = JSON.parse(res.stdout);
    const map = new Map();
    for (const p of parsed.providers || []) {
      map.set(p.Name, { name: p.Name, prefix: p.Prefix, options: p.Options || [] });
    }
    cache.providers = map;
    return map;
  } catch {
    return new Map();
  }
}

async function hasBackend(type) {
  const map = await backendList();
  if (!map.size) return true; // cannot verify — let the engine decide
  return map.has(type);
}

async function obscure(plain) {
  const res = await run(enginePath(), ['obscure', plain], { timeout: 20000 });
  if (res.code !== 0) throw new Error(`Could not protect a secret: ${cleanEngineError(res.stderr)}`);
  return res.stdout.trim();
}

function configArgs() {
  return ['--config', paths.rcloneConfig];
}

function ensureConfigFile() {
  try {
    fs.mkdirSync(path.dirname(paths.rcloneConfig), { recursive: true });
    if (!fs.existsSync(paths.rcloneConfig)) fs.writeFileSync(paths.rcloneConfig, '', 'utf8');
  } catch { /* ignore */ }
}

/**
 * Create or replace a remote in rclone.conf.
 * Secret fields are flagged with `obscure` in the provider catalog and encoded here.
 */
async function createRemote(name, type, params = {}) {
  ensureConfigFile();
  const args = ['config', 'create', ...configArgs(), '--non-interactive', name, type];
  for (const [key, value] of Object.entries(params)) {
    if (value === undefined || value === null || value === '') continue;
    const text = typeof value === 'boolean' ? String(value) : String(value);
    args.push(`${key}=${text}`);
  }
  const res = await run(enginePath(), args, { timeout: 60000 });
  if (res.code !== 0) {
    throw new Error(cleanEngineError(res.stderr) || 'The engine rejected these credentials.');
  }
  return true;
}

async function deleteRemote(name) {
  ensureConfigFile();
  await run(enginePath(), ['config', 'delete', ...configArgs(), name], { timeout: 20000 });
}

async function remoteExists(name) {
  ensureConfigFile();
  const res = await run(enginePath(), ['listremotes', ...configArgs()], { timeout: 20000 });
  return res.stdout
    .split(/\r?\n/)
    .map((l) => l.trim().replace(/:$/, ''))
    .includes(name);
}

/**
 * Which account a remote is signed in as (rclone >= 1.67).
 * This is what lets every drive show "mounted as user@example.com", so several
 * accounts of the same provider stay distinguishable.
 */
async function userInfo(name) {
  const res = await run(enginePath(), ['config', 'userinfo', name, '--json', ...configArgs()], { timeout: 20000 });
  if (res.code !== 0) {
    const plain = await run(enginePath(), ['config', 'userinfo', name, ...configArgs()], { timeout: 20000 });
    if (plain.code !== 0) return null;
    const info = {};
    for (const line of plain.stdout.split(/\r?\n/)) {
      const match = /^\s*([A-Za-z ]+):\s*(.+)$/.exec(line);
      if (match) info[match[1].trim().toLowerCase()] = match[2].trim();
    }
    return Object.keys(info).length ? { ...info, email: info.email || info.name || null, name: info.name || null } : null;
  }
  try {
    const parsed = JSON.parse(res.stdout);
    return {
      ...parsed,
      email: parsed.email || parsed.Email || parsed.user || parsed.username || null,
      name: parsed.name || parsed.Name || null,
    };
  } catch {
    const text = res.stdout.trim();
    return text ? { raw: text, email: /[\w.+-]+@[\w.-]+/.exec(text)?.[0] || null } : null;
  }
}

/** Free/total space reported by the provider (not every backend supports it). */
async function about(name) {
  const res = await run(enginePath(), ['about', `${name}:`, '--json', ...configArgs()], { timeout: 25000 });
  if (res.code !== 0) return null;
  try {
    return JSON.parse(res.stdout);
  } catch {
    return null;
  }
}

/** Cheap connectivity probe — lists the remote root one level deep. */
async function probe(name, timeout = 45000) {
  const started = Date.now();
  const res = await run(enginePath(), ['lsjson', `${name}:`, '--max-depth', '1', '--no-modtime', ...configArgs()], { timeout });
  const ms = Date.now() - started;
  if (res.code !== 0) {
    return { ok: false, ms, error: classify(cleanEngineError(res.stderr)) };
  }
  try {
    const items = JSON.parse(res.stdout);
    return { ok: true, ms, entries: Array.isArray(items) ? items.length : 0 };
  } catch {
    return { ok: false, ms, error: 'The provider returned an unexpected response.' };
  }
}

function classify(text) {
  const t = String(text || '');
  if (/\b(401|unauthor|login|cookie|session)\b/i.test(t)) return 'Sign-in expired — reconnect this drive.';
  if (/\b403\b|forbidden/i.test(t)) return 'Access denied by the provider.';
  if (/\b429\b|too many requests|rate limit/i.test(t)) return 'Provider is rate-limiting requests. Try again shortly.';
  if (/timeout|unreachable|ECONN|no such host|network/i.test(t)) return 'Network problem — check your connection.';
  if (/failed to configure|couldn't find|not found|unknown backend/i.test(t)) return t.split('\n').pop().slice(0, 200);
  return t.split('\n').filter(Boolean).pop()?.slice(0, 220) || 'The provider refused the request.';
}

/* -------------------------------------------------------------- RC endpoints */

async function rc(port, endpoint, payload = {}, timeout = 4000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeout);
  try {
    const res = await fetch(`http://127.0.0.1:${port}/${endpoint}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(payload),
      signal: controller.signal,
    });
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

async function rcAlive(port) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 1500);
  try {
    const res = await fetch(`http://127.0.0.1:${port}/rc/noop`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: '{}',
      signal: controller.signal,
    });
    return res.ok;
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}

/** Fetch the Extra Engines pack (rclone-extra) that unlocks TeraBox & friends. */
async function installExtraEngine(onProgress = () => {}) {
  const release = await fetch(
    'https://api.github.com/repos/gulp79/rclone-extra/releases/latest',
    { headers: { 'user-agent': 'FreeDrive', accept: 'application/vnd.github+json' } },
  ).then((r) => (r.ok ? r.json() : null));
  if (!release) throw new Error('Could not reach the engine repository.');
  const asset = (release.assets || []).find((a) => /windows-amd64\.zip$/i.test(a.name));
  if (!asset) throw new Error('No Windows engine package in the latest release.');

  onProgress({ phase: 'download', percent: 0, label: `Downloading ${asset.name}` });
  const res = await fetch(asset.browser_download_url, { headers: { 'user-agent': 'FreeDrive' } });
  if (!res.ok || !res.body) throw new Error('Download failed.');
  const total = Number(res.headers.get('content-length') || asset.size || 0);
  const chunks = [];
  let received = 0;
  for await (const chunk of res.body) {
    chunks.push(chunk);
    received += chunk.length;
    if (total) onProgress({ phase: 'download', percent: Math.round((received / total) * 100), label: 'Downloading engine' });
  }
  const zipPath = path.join(paths.tempDir, 'rclone-extra.zip');
  fs.mkdirSync(path.dirname(zipPath), { recursive: true });
  fs.writeFileSync(zipPath, Buffer.concat(chunks));

  onProgress({ phase: 'extract', percent: 100, label: 'Installing engine' });
  const outDir = path.join(paths.tempDir, 'rclone-extra');
  fs.rmSync(outDir, { recursive: true, force: true });
  fs.mkdirSync(outDir, { recursive: true });
  const unzip = await run(
    'powershell.exe',
    ['-NoProfile', '-NonInteractive', '-Command', `Expand-Archive -LiteralPath '${zipPath}' -DestinationPath '${outDir}' -Force`],
    { timeout: 180000 },
  );
  if (unzip.code !== 0) throw new Error('Could not unpack the engine package.');

  const found = findFile(outDir, 'rclone.exe');
  if (!found) throw new Error('The engine package did not contain rclone.exe.');
  fs.mkdirSync(paths.engineDir, { recursive: true });
  fs.copyFileSync(found, paths.extraEngine);
  fs.rmSync(zipPath, { force: true });
  fs.rmSync(outDir, { recursive: true, force: true });
  cache.providers = null;
  cache.version = null;
  log('engine', 'Extra engines pack installed');
  return engineStatus();
}

function findFile(dir, name) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      const nested = findFile(full, name);
      if (nested) return nested;
    } else if (entry.name.toLowerCase() === name) {
      return full;
    }
  }
  return null;
}

module.exports = {
  enginePath,
  engineStatus,
  version,
  backendList,
  hasBackend,
  obscure,
  createRemote,
  deleteRemote,
  remoteExists,
  about,
  userInfo,
  probe,
  rc,
  rcAlive,
  installExtraEngine,
  configArgs,
  ensureConfigFile,
};

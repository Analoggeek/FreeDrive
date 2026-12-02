'use strict';

const { spawn } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

const isWindows = process.platform === 'win32';

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

/**
 * Spawn a process and collect output. Never throws on non-zero exit;
 * resolves with the exit code so callers can classify failures.
 */
function run(file, args = [], options = {}) {
  return new Promise((resolve) => {
    let child;
    try {
      child = spawn(file, args, {
        windowsHide: true,
        cwd: options.cwd,
        env: { ...process.env, ...(options.env || {}) },
        stdio: ['ignore', 'pipe', 'pipe'],
      });
    } catch (error) {
      resolve({ code: -1, stdout: '', stderr: String(error && error.message), error });
      return;
    }
    let stdout = '';
    let stderr = '';
    const limit = options.limit || 4 * 1024 * 1024;
    child.stdout.on('data', (d) => {
      if (stdout.length < limit) stdout += d.toString();
      if (options.onStdout) options.onStdout(d.toString());
    });
    child.stderr.on('data', (d) => {
      if (stderr.length < limit) stderr += d.toString();
      if (options.onStderr) options.onStderr(d.toString());
    });
    let timer = null;
    if (options.timeout) {
      timer = setTimeout(() => {
        try { child.kill(); } catch { /* already gone */ }
      }, options.timeout);
    }
    child.on('error', (error) => {
      if (timer) clearTimeout(timer);
      resolve({ code: -1, stdout, stderr: stderr || String(error && error.message), error });
    });
    child.on('close', (code) => {
      if (timer) clearTimeout(timer);
      resolve({ code, stdout, stderr, child });
    });
    if (options.onChild) options.onChild(child);
  });
}

/** Run a PowerShell snippet with no user profile loaded (fast + predictable). */
async function powershell(script, options = {}) {
  const encoded = Buffer.from(script, 'utf16le').toString('base64');
  return run(
    'powershell.exe',
    ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', encoded],
    { timeout: options.timeout || 30000, limit: options.limit },
  );
}

/** Launch a detached, fire-and-forget process (e.g. the UI window). */
function launchDetached(file, args = [], options = {}) {
  try {
    const child = spawn(file, args, {
      detached: true,
      stdio: 'ignore',
      windowsHide: false,
      cwd: options.cwd,
      env: { ...process.env, ...(options.env || {}) },
    });
    // spawn() reports a missing binary asynchronously — without this listener
    // Node would rethrow it as an uncaught 'error' event and kill the process.
    child.on('error', () => {});
    child.unref();
    return true;
  } catch {
    return false;
  }
}

function safeJsonParse(text, fallback) {
  try {
    return JSON.parse(text);
  } catch {
    return fallback;
  }
}

function ensureDir(dir) {
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

function randomToken(bytes = 24) {
  return require('node:crypto').randomBytes(bytes).toString('hex');
}

/** Quote a value for cmd/PowerShell single-quoted strings. */
function psQuote(value) {
  return `'${String(value).replace(/'/g, "''")}'`;
}

/** Human readable size — also used in log lines. */
function fmtBytes(n) {
  if (!Number.isFinite(n) || n <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB', 'TB', 'PB'];
  const i = Math.min(units.length - 1, Math.floor(Math.log(n) / Math.log(1024)));
  return `${(n / 1024 ** i).toFixed(i === 0 ? 0 : 1)} ${units[i]}`;
}

/** Mask secrets before anything reaches the UI or a log file. */
function redact(text) {
  if (!text) return '';
  return String(text)
    .replace(/((?:pass|password|secret|token|cookie|key|api_key|secret_access_key|access_grant)\s*[=:]\s*)("[^"]*"|\S+)/gi, '$1[redacted]')
    .replace(/(ndus=)[^;\s]+/gi, '$1[redacted]');
}

/** Remove obvious credential material from rclone stderr before showing it. */
function cleanEngineError(raw) {
  if (!raw) return '';
  const skip = /^(?:rclone|Copyright|Update|-\s*$|\s*$)/i;
  const lines = String(raw)
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l && !skip.test(l))
    .slice(-6)
    .map((l) => redact(l).slice(0, 300));
  return lines.join('\n');
}

function lookupOnPath(file) {
  const pathVar = process.env.PATH || '';
  for (const dir of pathVar.split(path.delimiter)) {
    if (!dir) continue;
    const candidate = path.join(dir, file);
    try {
      if (fs.existsSync(candidate)) return candidate;
    } catch { /* ignore */ }
  }
  return null;
}

module.exports = {
  isWindows,
  sleep,
  run,
  powershell,
  launchDetached,
  safeJsonParse,
  ensureDir,
  randomToken,
  psQuote,
  fmtBytes,
  redact,
  cleanEngineError,
  lookupOnPath,
};

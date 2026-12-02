'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { paths } = require('./paths');
const engine = require('./engine');
const store = require('./store');
const { sleep, cleanEngineError } = require('./util');
const { log } = require('./store');

/**
 * The mount manager owns every running rclone mount.
 *
 * Each drive is an independent rclone process with its own RC port and cache
 * folder, which is what lets FreeDrive keep an unbounded number of drives
 * mounted at the same time without them interfering with each other.
 */

const mounts = new Map(); // driveId -> runtime
let nextPort = 47_900 + Math.floor(Math.random() * 90);
let pollTimer = null;
const listeners = new Set();

function onUpdate(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

function emit() {
  const snapshot = list();
  for (const fn of listeners) {
    try {
      fn(snapshot);
    } catch { /* ignore */ }
  }
}

/** True when the mount point is actually usable (drive letter or folder). */
function mountPointResolves(mountPoint) {
  try {
    if (/^[A-Za-z]:$/.test(mountPoint)) {
      return fs.existsSync(`${mountPoint[0].toUpperCase()}:\\`);
    }
    return fs.existsSync(mountPoint);
  } catch {
    return false;
  }
}

function allocPort() {
  const port = nextPort;
  nextPort += 1;
  if (nextPort > 48_990) nextPort = 47_900;
  return port;
}

function mountPointFor(drive) {
  if (drive.mountPoint) return drive.mountPoint;
  return drive.letter ? `${drive.letter}:` : '';
}

function logFileFor(drive) {
  return path.join(paths.logDir, `mount-${drive.id}.log`);
}

function cacheDirFor(drive) {
  return store.settings().cachePerDrive === false ? paths.cacheDir : path.join(paths.cacheDir, drive.id);
}

/** Base mount flags tuned for Explorer-speed browsing and safe writes. */
function baseFlags(drive) {
  const settings = store.settings();
  const cacheSize = Math.max(1, Math.min(4096, Number(drive.cacheSizeGb || settings.defaultCacheSizeGb || 20)));
  return [
    '--vfs-cache-mode', 'full',
    '--vfs-cache-max-size', `${cacheSize}G`,
    '--vfs-cache-max-age', '72h',
    '--vfs-write-back', '5s',
    '--cache-dir', cacheDirFor(drive),
    '--dir-cache-time', '20s',
    '--poll-interval', '15s',
    '--attr-timeout', '2s',
    '--vfs-read-chunk-size', '32M',
    '--vfs-read-chunk-size-limit', '2G',
    '--vfs-read-ahead', '64M',
    '--buffer-size', '32M',
    '--file-perms', '0777',
    '--dir-perms', '0777',
    '--umask', '000',
    '--transfers', '6',
    '--checkers', '12',
    '--tpslimit', '12',
    '--volname', `FreeDrive · ${drive.name}`,
  ];
}

function extraFlags(drive) {
  const raw = String(drive.extraFlags ?? store.settings().defaultExtraFlags ?? '').trim();
  if (!raw) return [];
  return raw.match(/"[^"]*"|\S+/g)?.map((t) => t.replace(/^"|"$/g, '')) || [];
}

async function start(driveId) {
  const drive = store.findDrive(driveId);
  if (!drive) throw new Error('That drive no longer exists.');
  const existing = mounts.get(driveId);
  if (existing && ['starting', 'mounted'].includes(existing.state)) return existing;

  const mountPoint = mountPointFor(drive);
  if (!mountPoint) throw new Error('Pick a drive letter first.');

  if (drive.engine === 'extra' || drive.type === 'terabox') {
    const installed = engine.engineStatus().extraPackInstalled;
    if (!installed) {
      const error = new Error('This drive needs the Extra Engines pack (TeraBox, SMB, PikPak…).');
      error.code = 'EXTRA_ENGINE_REQUIRED';
      throw error;
    }
  }

  const binary = engine.enginePath();
  if (!fs.existsSync(binary)) {
    const error = new Error('The storage engine is missing. Reinstall FreeDrive.');
    error.code = 'ENGINE_MISSING';
    throw error;
  }

  const port = allocPort();
  const logFile = logFileFor(drive);
  fs.mkdirSync(path.dirname(logFile), { recursive: true });
  try {
    fs.writeFileSync(logFile, '');
  } catch { /* ignore */ }

  const args = [
    'mount',
    `${drive.remote}:`,
    mountPoint,
    '--config', paths.rcloneConfig,
    ...baseFlags(drive),
    ...(drive.readOnly ? ['--read-only'] : []),
    ...(store.settings().bandwidthLimit ? ['--bwlimit', store.settings().bandwidthLimit] : []),
    '--rc',
    '--rc-addr', `127.0.0.1:${port}`,
    '--rc-no-auth',
    '--log-file', logFile,
    '--log-level', 'INFO',
    ...extraFlags(drive),
  ];

  const runtime = {
    id: driveId,
    state: 'starting',
    port,
    pid: null,
    since: null,
    error: null,
    logFile,
    mountPoint,
    stats: { bytes: 0, speed: 0, uploads: 0, downloads: 0, errors: 0, transferring: [] },
    cache: null,
    quota: null,
    lastQuotaAt: 0,
  };
  mounts.set(driveId, runtime);
  emit();

  log('mount', `Starting ${drive.name} on ${mountPoint}`);
  let child;
  try {
    child = spawn(binary, args, {
      windowsHide: true,
      stdio: ['ignore', 'ignore', 'pipe'],
      env: { ...process.env, RCLONE_CONFIG: paths.rcloneConfig },
    });
  } catch (error) {
    runtime.state = 'error';
    runtime.error = `Could not start the engine: ${error.message}`;
    emit();
    throw error;
  }

  runtime.pid = child.pid;
  let stderr = '';
  child.stderr.on('data', (d) => {
    stderr = (stderr + d.toString()).slice(-4000);
  });

  child.on('exit', (code) => {
    const current = mounts.get(driveId);
    if (!current) return;
    if (current.state === 'stopping' || current.state === 'idle') {
      mounts.delete(driveId);
    } else {
      current.state = 'error';
      current.pid = null;
      current.error =
        cleanEngineError(stderr) ||
        `The engine stopped unexpectedly (code ${code}). Check that WinFsp is installed.`;
      log('mount', `${drive.name} stopped: ${current.error}`);
    }
    emit();
  });

  runtime.child = child;

  // Ready means both: the RC server answers *and* the mount point resolves.
  // (rclone opens RC slightly before the FUSE/WinFsp mount is live.)
  const deadline = Date.now() + 75_000;
  let ready = false;
  let rcUp = false;
  while (Date.now() < deadline) {
    if (runtime.state === 'error' || runtime.state === 'stopping') break;
    if (!rcUp) rcUp = await engine.rcAlive(port);
    if (rcUp && mountPointResolves(mountPoint)) {
      ready = true;
      break;
    }
    await sleep(350);
  }

  if (!ready) {
    runtime.state = 'error';
    runtime.error = mountFailureReason(logFile, stderr);
    try { child.kill(); } catch { /* ignore */ }
    log('mount', `${drive.name} failed: ${runtime.error}`);
    emit();
    const error = new Error(runtime.error);
    error.code = 'MOUNT_FAILED';
    throw error;
  }

  runtime.state = 'mounted';
  runtime.since = Date.now();
  runtime.child = child;
  log('mount', `${drive.name} mounted on ${mountPoint}`);
  emit();
  startPolling();
  refreshQuota(driveId).catch(() => {});
  return runtime;
}

async function stop(driveId, { quiet = false } = {}) {
  const runtime = mounts.get(driveId);
  if (!runtime) return true;
  runtime.state = 'stopping';
  emit();
  try {
    await engine.rc(runtime.port, 'core/quit', {}, 2500);
  } catch { /* ignore */ }
  const child = runtime.child;
  const deadline = Date.now() + 12_000;
  while (child && child.exitCode === null && Date.now() < deadline) await sleep(200);
  if (child && child.exitCode === null) {
    try { child.kill(); } catch { /* ignore */ }
  }
  mounts.delete(driveId);
  if (!quiet) log('mount', `Unmounted ${driveId}`);
  emit();
  return true;
}

async function stopAll() {
  await Promise.all([...mounts.keys()].map((id) => stop(id, { quiet: true })));
}

function state(driveId) {
  const runtime = mounts.get(driveId);
  if (!runtime) return { state: 'idle', mountPoint: null };
  return runtime;
}

function list() {
  const result = [];
  for (const [id, runtime] of mounts) {
    result.push({
      id,
      state: runtime.state,
      mountPoint: runtime.mountPoint,
      port: runtime.port,
      pid: runtime.pid,
      since: runtime.since,
      error: runtime.error,
      stats: runtime.stats,
      cache: runtime.cache,
      quota: runtime.quota,
      logTail: tailLog(runtime.logFile, 8),
    });
  }
  return result;
}

/** Pull the most useful line out of rclone's mount log for a failed mount. */
function mountFailureReason(logFile, stderr) {
  const tail = tailLog(logFile, 60);
  const lines = tail.split(/\r?\n/).filter(Boolean);
  const critical = [...lines].reverse().find((line) => /(CRITICAL|ERROR|FATAL)/i.test(line));
  const text = critical || cleanEngineError(stderr) || lines.slice(-1)[0] || '';
  const clean = String(text).replace(/^[0-9/\s:]+(INFO|NOTICE|ERROR|CRITICAL|DEBUG)\s*:\s*/i, '').trim();
  if (/winfsp/i.test(clean) || /failed to mount FUSE/i.test(clean)) {
    return 'WinFsp is required and was not detected. Install the driver from the dashboard banner, then mount again.';
  }
  if (/access is denied|permission denied/i.test(clean)) return 'Windows denied access to that drive letter. Pick another letter.';
  if (/already in use|already mounted/i.test(clean)) return 'That drive letter is already in use. Pick another one.';
  if (/unauthor|cookie|401|403/i.test(clean)) return 'The provider rejected the saved sign-in. Reconnect this drive.';
  return clean ? clean.slice(0, 240) : 'The engine stopped before the drive became ready. Open the mount log for details.';
}

function tailLog(file, lines = 20) {
  try {
    const stat = fs.statSync(file);
    const size = Math.min(stat.size, 64 * 1024);
    const fd = fs.openSync(file, 'r');
    const buffer = Buffer.alloc(size);
    fs.readSync(fd, buffer, 0, size, stat.size - size);
    fs.closeSync(fd);
    return buffer
      .toString('utf8')
      .split(/\r?\n/)
      .filter(Boolean)
      .slice(-lines)
      .join('\n');
  } catch {
    return '';
  }
}

async function refreshQuota(driveId) {
  const runtime = mounts.get(driveId);
  const drive = store.findDrive(driveId);
  if (!runtime || !drive) return null;
  const info = await engine.about(drive.remote);
  if (info) {
    runtime.quota = { total: info.total ?? null, used: info.used ?? null, free: info.free ?? null };
    runtime.lastQuotaAt = Date.now();
    emit();
  }
  return runtime.quota;
}

function startPolling() {
  if (pollTimer) return;
  pollTimer = setInterval(async () => {
    if (mounts.size === 0) {
      clearInterval(pollTimer);
      pollTimer = null;
      return;
    }
    for (const [id, runtime] of mounts) {
      if (runtime.state !== 'mounted') continue;
      const stats = await engine.rc(runtime.port, 'core/stats', {}, 2500);
      if (stats) {
        runtime.stats = {
          bytes: stats.bytes ?? 0,
          speed: stats.speed ?? 0,
          uploads: stats.bytes > 0 ? stats.bytes : 0,
          errors: stats.errors ?? 0,
          checks: stats.checks ?? 0,
          transfers: stats.transfers ?? 0,
          transferring: (stats.transferring || []).slice(0, 20).map((t) => ({
            name: t.name,
            size: t.size,
            bytes: t.bytes,
            percentage: t.percentage,
            speed: t.speed,
            eta: t.eta,
          })),
        };
      }
      const vfs = await engine.rc(runtime.port, 'vfs/stats', {}, 2500);
      if (vfs && vfs.diskCache) {
        runtime.cache = {
          bytes: vfs.diskCache.bytesUsed ?? 0,
          files: vfs.diskCache.files ?? 0,
          maxBytes: vfs.diskCache.maxCacheSize ?? 0,
        };
      }
      if (Date.now() - runtime.lastQuotaAt > 300_000) refreshQuota(id).catch(() => {});
    }
    emit();
  }, 2000);
}

/** Kill any engine processes left behind by a crash of the app itself. */
async function reapOrphans() {
  if (!paths.isWindows) return;
  const { powershell } = require('./util');
  await powershell(
    "Get-CimInstance Win32_Process -Filter \"Name='rclone.exe' OR Name='rclone-extra.exe'\" | " +
      "Where-Object { $_.CommandLine -like '*FreeDrive*' } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }",
    { timeout: 20000 },
  );
}

module.exports = {
  start,
  stop,
  stopAll,
  list,
  state,
  onUpdate,
  mountPointFor,
  refreshQuota,
  tailLog,
  reapOrphans,
  logFileFor,
};

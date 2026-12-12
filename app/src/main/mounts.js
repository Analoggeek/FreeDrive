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

/**
 * Mount flags.
 *
 * Three profiles, because "fast" means different things on a 4 MB/s line and a 400 MB/s line:
 *
 *   turbo       long directory cache + polling (listings are instant, changes still appear), large
 *               read-ahead and parallel chunk streams — this is the default
 *   balanced    middle ground for medium connections
 *   data-saver  small buffers, few connections, longer timeouts — stable on a slow or metered link
 *
 * Every profile keeps `--vfs-cache-mode full`, so writes go to disk first: Explorer never waits on a
 * cloud round-trip, and a dropped connection cannot truncate a file.
 */
function speedFlags(profile, settings) {
  const health = [
    '--low-level-retries', '20',
    '--retries', '5',
    '--timeout', '5m',
    '--contimeout', '30s',
  ];
  if (profile === 'data-saver') {
    return [...health,
      '--dir-cache-time', '1h',
      '--poll-interval', '60s',
      '--attr-timeout', '15s',
      '--vfs-read-chunk-size', '8M',
      '--vfs-read-chunk-size-limit', '256M',
      '--vfs-read-ahead', '16M',
      '--buffer-size', '16M',
      '--vfs-write-back', '10s',
      '--transfers', '2',
      '--checkers', '4',
      '--tpslimit', '6',
      '--tpslimit-burst', '6',
    ];
  }
  if (profile === 'balanced') {
    return [...health,
      '--dir-cache-time', '12h',
      '--poll-interval', '15s',
      '--attr-timeout', '10s',
      '--vfs-read-chunk-size', '32M',
      '--vfs-read-chunk-size-limit', '1G',
      '--vfs-read-ahead', '64M',
      '--buffer-size', '32M',
      '--vfs-write-back', '5s',
      '--transfers', '4',
      '--checkers', '8',
      '--tpslimit', '12',
      '--multi-thread-streams', '4',
      '--multi-thread-cutoff', '16M',
    ];
  }
  // turbo — instant listings, maximum read throughput, writes hitting disk immediately
  return [...health,
    '--dir-cache-time', '24h',
    '--poll-interval', '15s',
    '--attr-timeout', '30s',
    '--vfs-read-chunk-size', '64M',
    '--vfs-read-chunk-size-limit', '4G',
    '--vfs-read-ahead', '128M',
    '--buffer-size', '64M',
    '--vfs-write-back', '2s',
    '--vfs-fast-fingerprint',
    '--transfers', '8',
    '--checkers', '16',
    '--tpslimit', '0',
    '--multi-thread-streams', '8',
    '--multi-thread-cutoff', '24M',
    '--drive-chunk-size', '64M',
  ];
}

function speedProfile(drive, settings) {
  const explicit = String(drive.speedProfile || settings.speedProfile || '').trim();
  if (['turbo', 'balanced', 'data-saver'].includes(explicit)) {
    return settings.lowBandwidth && explicit === 'turbo' ? 'balanced' : explicit;
  }
  return settings.lowBandwidth ? 'data-saver' : 'turbo';
}

function baseFlags(drive) {
  const settings = store.settings();
  const cacheSize = Math.max(1, Math.min(4096, Number(drive.cacheSizeGb || settings.defaultCacheSizeGb || 20)));
  const profile = speedProfile(drive, settings);
  return [
    '--vfs-cache-mode', 'full',
    '--vfs-cache-max-size', `${cacheSize}G`,
    // rclone wants a duration here: "off" in the UI means "practically never".
    '--vfs-cache-max-age', settings.cacheMaxAge && settings.cacheMaxAge !== 'off' ? String(settings.cacheMaxAge) : '1000000h',
    '--cache-dir', cacheDirFor(drive),
    '--file-perms', '0777',
    '--dir-perms', '0777',
    '--umask', '000',
    '--volname', `FreeDrive · ${drive.name}`,
    ...speedFlags(profile, settings),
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
    ...(store.settings().bandwidthLimit
      ? ['--bwlimit', store.settings().bandwidthLimit]
      : store.settings().lowBandwidth
        ? ['--bwlimit', '3M']
        : []),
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
    history: [],
    sessionBytes: 0,
    lastSampleBytes: 0,
    lastActivityAt: Date.now(),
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
  runtime.lastActivityAt = Date.now();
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
      history: runtime.history,
      sessionBytes: runtime.sessionBytes,
      idleForMs: Date.now() - (runtime.lastActivityAt || Date.now()),
      cache: runtime.cache,
      quota: runtime.quota,
      lowBandwidth: Boolean(store.settings().lowBandwidth),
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
        const delta = Math.max(0, (stats.bytes ?? 0) - (runtime.lastSampleBytes || 0));
        runtime.lastSampleBytes = stats.bytes ?? 0;
        if (delta > 0) runtime.sessionBytes += delta;
        // Browsing folders moves no bytes, so metadata work (checks/transfers) also
        // counts as activity — an idle timer must not pull a drive out from under Explorer.
        const metaWork =
          (stats.checks ?? 0) !== (runtime.lastChecks ?? 0) || (stats.transfers ?? 0) !== (runtime.lastTransfers ?? 0);
        runtime.lastChecks = stats.checks ?? 0;
        runtime.lastTransfers = stats.transfers ?? 0;
        if (delta > 0 || metaWork || (stats.transferring || []).length) runtime.lastActivityAt = Date.now();
        runtime.history.push({
          t: Date.now(),
          speed: Math.round(stats.speed ?? 0),
          bytes: Math.round(stats.bytes ?? 0),
        });
        if (runtime.history.length > 90) runtime.history.splice(0, runtime.history.length - 90);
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
      // Storage numbers have to feel live: poll while the drive is in use, and re-read the moment a
      // transfer finishes (that is when uploads/deletes actually change the provider's usage).
      const transferringNow = (runtime.stats?.transferring || []).length;
      const justFinished = runtime.lastTransferring > 0 && transferringNow === 0;
      runtime.lastTransferring = transferringNow;
      if (justFinished || Date.now() - (runtime.lastQuotaAt || 0) > 60_000) refreshQuota(id).catch(() => {});

      const idleMinutes = Number(store.settings().idleUnmountMinutes || 0);
      if (idleMinutes > 0 && runtime.lastActivityAt && Date.now() - runtime.lastActivityAt > idleMinutes * 60_000) {
        log('mount', `${store.findDrive(id)?.name || id} was idle for ${idleMinutes} min — unmounting`);
        stop(id, { quiet: true }).catch(() => {});
      }
    }
    emit();
  }, 2000);
}

/** Delete a drive's staged cache (only safe once it is unmounted). */
async function clearCache(driveId) {
  const runtime = mounts.get(driveId);
  if (runtime && ['starting', 'mounted', 'stopping'].includes(runtime.state)) {
    throw new Error('Unmount the drive before clearing its cache.');
  }
  const drive = store.findDrive(driveId);
  if (!drive) throw new Error('Drive not found.');
  const dir = cacheDirFor(drive);
  let freed = 0;
  try {
    freed = directorySize(dir);
    fs.rmSync(dir, { recursive: true, force: true });
    fs.mkdirSync(dir, { recursive: true });
  } catch (error) {
    throw new Error(`Could not clear the cache: ${error.message}`);
  }
  log('cache', `Cleared ${(freed / 1e6).toFixed(1)} MB of cache for ${drive.name}`);
  return { freed };
}

/** Remount everything that is currently mounted — used after changing flags. */
async function restartAll() {
  const active = [...mounts.entries()].filter(([, runtime]) => runtime.state === 'mounted').map(([id]) => id);
  for (const id of active) await stop(id, { quiet: true });
  const results = [];
  for (const id of active) {
    try {
      await start(id);
      results.push({ id, ok: true });
    } catch (error) {
      results.push({ id, ok: false, error: error.message });
    }
    await sleep(200);
  }
  return results;
}

function directorySize(dir) {
  let total = 0;
  try {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) total += directorySize(full);
      else {
        try { total += fs.statSync(full).size; } catch { /* ignore */ }
      }
    }
  } catch { /* ignore */ }
  return total;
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
  speedProfile,
  speedFlags,
  start,
  stop,
  stopAll,
  list,
  state,
  onUpdate,
  mountPointFor,
  refreshQuota,
  clearCache,
  restartAll,
  directorySize,
  tailLog,
  reapOrphans,
  logFileFor,
};

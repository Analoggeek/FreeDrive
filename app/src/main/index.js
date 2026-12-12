'use strict';

const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { paths, ensureRuntimeDirs } = require('./paths');
const store = require('./store');
const util = require('./util');
const { sleep } = util;
const log = store.log;

const argv = process.argv.slice(2);
const has = (flag) => argv.includes(flag);

/* ------------------------------------------------------------------- helpers */
/**
 * Node 22 has no runtime for Windows 7/8.1 — the executable cannot start there, and Windows only says
 * "this app can't run on your PC". Say it in words instead, before anything else happens.
 */
function unsupportedWindows() {
  if (!paths.isWindows) return null;
  const release = os.release();               // e.g. "10.0.19045", "6.3.9600", "6.1.7601"
  const [major, minor] = release.split('.').map(Number);
  const supported = major > 10 || (major === 10 && minor >= 0) && major !== 6;
  const modern = major >= 10;
  if (modern) return null;
  return { release, name: major === 6 && minor === 1 ? 'Windows 7' : major === 6 && minor === 3 ? 'Windows 8.1' : `Windows ${release}` };
}


/** Keep the last fatal reason in its own file so support can read one line instead of a log. */
function writeLastError(detail) {
  try {
    fs.mkdirSync(paths.logDir, { recursive: true });
    fs.writeFileSync(
      path.join(paths.logDir, 'last-error.txt'),
      `FreeDrive ${require('./installer').buildInfo().version}\n${new Date().toISOString()}\n` +
      `executable: ${process.execPath}\nportable: ${paths.portable}\n\n${detail}\n`,
      'utf8',
    );
    return path.join(paths.logDir, 'last-error.txt');
  } catch {
    return '';
  }
}

function readRuntime() {
  try {
    return JSON.parse(fs.readFileSync(paths.runtimeFile, 'utf8'));
  } catch {
    return null;
  }
}

function writeRuntime(data) {
  try {
    fs.mkdirSync(path.dirname(paths.runtimeFile), { recursive: true });
    fs.writeFileSync(paths.runtimeFile, JSON.stringify(data, null, 2), 'utf8');
  } catch { /* ignore */ }
}

function clearRuntime() {
  try { fs.rmSync(paths.runtimeFile, { force: true }); } catch { /* ignore */ }
}

function processAlive(pid) {
  if (!pid) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

async function existingInstance() {
  const runtime = readRuntime();
  if (!runtime || !runtime.port) return null;
  if (!processAlive(runtime.pid)) return null;
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 1200);
    const res = await fetch(`http://127.0.0.1:${runtime.port}/api/health`, {
      headers: { 'x-fd-token': runtime.token || '' },
      signal: controller.signal,
    });
    clearTimeout(timer);
    if (!res.ok) return null;
    const body = await res.json();
    return body && body.ok ? runtime : null;
  } catch {
    return null;
  }
}

/* --------------------------------------------------------------------- modes */

async function uninstallMode() {
  ensureRuntimeDirs();
  store.load();
  store.openLog();
  const mounts = require('./mounts');
  const winsetup = require('./winsetup');
  const installer = require('./installer');
  try { await mounts.reapOrphans(); } catch { /* ignore */ }
  try { await mounts.stopAll(); } catch { /* ignore */ }
  await winsetup.setStartWithWindows(false, installer.installedExe());
  await installer.uninstall({ purge: has('--purge') });
  process.exit(0);
}

async function main() {
  ensureRuntimeDirs();
  store.load();
  store.openLog();
  const bootInstaller = require('./installer');
  const bootInfo = bootInstaller.buildInfo();
  log(
    'app',
    `FreeDrive ${bootInfo.version} starting from ${process.execPath}` +
    `${paths.portable ? ' (portable)' : ''} — flags: ${argv.join(' ') || 'none'}`,
  );

  if (has('--uninstall')) return uninstallMode();

  const unsupported = unsupportedWindows();
  if (unsupported) {
    const message =
      `FreeDrive needs 64-bit Windows 10 or 11. This PC reports ${unsupported.name} (${unsupported.release}).\n\n` +
      'Node.js 22 — the runtime FreeDrive is built on — has no Windows 7/8.1 build, so nothing can start here.\n\n' +
      `Report saved to: ${path.join(paths.logDir, 'last-error.txt')}`;
    log('app', `Unsupported Windows: ${unsupported.name} ${unsupported.release}`);
    writeLastError(message);
    const winsetupModule = require('./winsetup');
    await winsetupModule.showFatalError('FreeDrive — unsupported Windows version', message);
    process.exit(2);
  }

  const background = has('--background');
  const headless = has('--headless') || process.env.FREEDRIVE_HEADLESS === '1';
  const skipSetup = has('--no-install') || process.env.FREEDRIVE_SKIP_SETUP === '1';

  // A second launch should just bring the dashboard forward.
  const running = await existingInstance();
  if (running) {
    const winsetup = require('./winsetup');
    if (!background) winsetup.openAppWindow(`http://127.0.0.1:${running.port}/?t=${running.token}`);
    process.exit(0);
    return;
  }

  const installer = require('./installer');
  const info = installer.buildInfo();
  const needsInstall = installer.needsSetup(info, { skip: skipSetup });

  const token = util.randomToken(24);
  const { startServer } = require('./server');
  const { port } = await startServer({ token });
  writeRuntime({ pid: process.pid, port, token, version: info.version, startedAt: new Date().toISOString() });

  const url = `http://127.0.0.1:${port}/?t=${token}`;
  const api = require('./api');
  const winsetup = require('./winsetup');
  const mounts = require('./mounts');
  const tray = require('./tray');

  api.setRuntime({ port, token, url });

  mounts.reapOrphans().catch(() => {});

  if (!background && !headless) winsetup.openAppWindow(url);
  try { tray.startTray({ port, token, url }); } catch { /* tray is optional */ }
  log('app', `Dashboard served on http://127.0.0.1:${port}${needsInstall ? ' (setup mode)' : ''}`);

  process.on('exit', () => {
    try { tray.stopTray(); } catch { /* ignore */ }
    clearRuntime();
  });
  process.on('SIGINT', () => {
    mounts.stopAll().finally(() => process.exit(0));
  });
  process.on('SIGTERM', () => {
    mounts.stopAll().finally(() => process.exit(0));
  });

  if (needsInstall) {
    try {
      api.setSetup({ active: true, percent: 4, label: 'Preparing FreeDrive', error: null });
      const result = await installer.install({
        onProgress: (progress) => api.setSetup({ active: true, percent: progress.percent, label: progress.label, error: null }),
      });
      api.setSetup({ active: true, percent: 100, label: 'FreeDrive is ready — opening the dashboard…', error: null });
      log('app', 'Install complete — relaunching the installed copy');
      await sleep(1400);
      // Hand over to the installed copy so the shortcuts point at the real app.
      const installed = installer.installedExe();
      if (!fs.existsSync(installed)) {
        log('app', `The installed copy is missing (${installed}) — staying on this executable`);
        api.broadcast({ type: 'state-dirty' });
        return;
      }
      util.launchDetached(installed, background ? ['--background'] : []);
      process.exit(0);
      return;
    } catch (error) {
      // Do not die here: the dashboard is already open and every asset it needs is in this executable.
      log('app', `Install failed: ${error.message}`);
      writeLastError(`setup: ${error.stack || error.message}`);
      await winsetup.showFatalError(
        `FreeDrive ${info.version} — setup could not finish`,
        `${error.message}\n\nFreeDrive will keep running from this file. It just will not have a Start-menu ` +
        `entry or a desktop shortcut until the install step succeeds.\n\nLog folder: ${paths.logDir}`,
      );
      api.setSetup({ active: false, percent: 100, label: 'Running without installing', error: error.message });
    }
  }

  // Normal start: report the environment, then mount what the user asked for.
  const winfsp = await api.winfspSafe();
  log('app', `WinFsp: ${winfsp.installed ? `installed${winfsp.version ? ` (${winfsp.version})` : ''}` : 'missing'}`);
  api.broadcast({ type: 'winfsp', status: winfsp });

  const settings = store.settings();
  if (settings.mountOnLaunch) {
    const targets = store.drives().filter((d) => d.startOnLaunch && d.letter);
    if (targets.length && (!paths.isWindows || winfsp.installed)) {
      log('app', `Mounting ${targets.length} drive(s) at launch`);
      for (const drive of targets) {
        try {
          await mounts.start(drive.id);
        } catch (error) {
          log('app', `Could not mount ${drive.name}: ${error.message}`);
        }
        await sleep(200);
      }
    }
  }
  api.broadcast({ type: 'state-dirty' });

  // A manual uninstall often leaves the folder but no shortcuts; restore them once, quietly.
  if (!needsInstall && !background) installer.ensureShortcuts().catch(() => {});
}

main().catch(async (error) => {
  const detail = error && (error.stack || error.message) ? error.stack || error.message : String(error);
  try { log('app', `Fatal: ${detail}`); } catch { /* logging must never mask the error */ }
  writeLastError(detail);
  if (process.env.FREEDRIVE_DEBUG === '1' || argv.includes('--debug')) {
    // stderr so a console launched from a terminal shows the real reason (and so CI logs do too).
    console.error(`FreeDrive fatal: ${detail}`);
  }
  const logHint = `\n\nLog folder: ${paths.logDir}`;
  try {
    const winsetup = require('./winsetup');
    let version = 'unknown';
    try { version = require('./installer').buildInfo().version; } catch { /* keep unknown */ }
    await winsetup.showFatalError(
      `FreeDrive ${version} could not start`,
      `${error && error.message ? error.message : detail}\n\nRunning from: ${process.execPath}${logHint}`,
    );
  } catch { /* nothing else we can do */ }
  process.exit(1);
});

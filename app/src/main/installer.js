'use strict';

const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');
const { paths } = require('./paths');
const { run, launchDetached } = require('./util');
const { log } = require('./store');
const winsetup = require('./winsetup');

const UI_FILES = ['index.html', 'styles.css', 'brand-logos.js', 'app.js', 'logo.png', 'logo.svg', 'favicon.ico', 'app-icon.png'];

function seaAvailable() {
  try {
    return require('node:sea').isSea();
  } catch {
    return false;
  }
}

/** Read a build asset from the single-file executable (or from the repo in dev). */
function readAsset(name) {
  if (seaAvailable()) {
    try {
      const sea = require('node:sea');
      const buffer = sea.getAsset(name);
      return Buffer.from(buffer);
    } catch (error) {
      throw new Error(`Bundled asset ${name} is unavailable: ${error.message}`);
    }
  }
  // Portable build: assets sit next to the launcher inside FREEDRIVE_HOME.
  if (paths.portable) {
    const onDisk = path.join(paths.installDir, name);
    if (fs.existsSync(onDisk)) return fs.readFileSync(onDisk);
  }
  const devRoot = path.resolve(__dirname, '..', '..', '..');
  const map = {
    'engine/rclone.exe.gz': path.join(devRoot, 'vendor', 'engine', 'rclone.exe.gz'),
    'engine/rclone.exe': path.join(devRoot, 'vendor', 'engine', 'rclone.exe'),
    'meta/version.json': path.join(devRoot, 'app', 'build-info.json'),
    'notice/THIRD_PARTY_NOTICES.md': path.join(devRoot, 'THIRD_PARTY_NOTICES.md'),
  };
  if (name.startsWith('ui/')) return fs.readFileSync(path.join(__dirname, '..', 'renderer', name.slice(3)));
  const direct = map[name];
  if (direct && fs.existsSync(direct)) return fs.readFileSync(direct);
  throw new Error(`Asset ${name} is not available in dev mode.`);
}

function buildInfo() {
  try {
    return JSON.parse(readAsset('meta/version.json').toString('utf8'));
  } catch {
    return { version: require('../../package.json').version, build: 'dev' };
  }
}

function installedInfo() {
  try {
    return JSON.parse(fs.readFileSync(path.join(paths.installDir, 'install.json'), 'utf8'));
  } catch {
    return null;
  }
}

function installedExe() {
  // Portable builds are already "installed": they are started by their launcher.
  if (paths.portable) return path.join(paths.installDir, 'FreeDrive.cmd');
  return path.join(paths.installDir, 'FreeDrive.exe');
}

/**
 * Does the app have to unpack itself before it can run?
 * A portable copy never does — it is launched from its own folder.
 */
function needsSetup(info, { skip = false } = {}) {
  if (skip || paths.portable) return false;
  if (!paths.isWindows) return false;
  return !isInstalled() || installedInfo()?.version !== info.version;
}

function isInstalled() {
  if (paths.portable) return true;
  const info = installedInfo();
  if (!info) return false;
  try {
    return fs.existsSync(installedExe()) && fs.statSync(installedExe()).size > 1_000_000;
  } catch {
    return false;
  }
}

/**
 * Unpack the app from the single-file setup executable.
 * Runs on first launch and again after an update.
 */
async function install({ onProgress = () => {}, silent = false } = {}) {
  const info = buildInfo();
  onProgress({ phase: 'prepare', percent: 2, label: 'Preparing FreeDrive' });
  fs.mkdirSync(paths.installDir, { recursive: true });
  fs.mkdirSync(paths.engineDir, { recursive: true });

  const uiDir = path.join(paths.installDir, 'ui');
  fs.mkdirSync(uiDir, { recursive: true });
  let step = 0;
  for (const file of UI_FILES) {
    step += 1;
    onProgress({ phase: 'ui', percent: 5 + Math.round((step / UI_FILES.length) * 15), label: 'Installing interface' });
    try {
      fs.writeFileSync(path.join(uiDir, file), readAsset(`ui/${file}`));
    } catch (error) {
      if (file === 'favicon.ico' || file === 'app-icon.png') continue;
      throw error;
    }
  }

  onProgress({ phase: 'engine', percent: 22, label: 'Unpacking the storage engine' });
  const engineTarget = path.join(paths.engineDir, 'rclone.exe');
  let needsEngine = true;
  try {
    needsEngine = !fs.existsSync(engineTarget) || fs.statSync(engineTarget).size < 10_000_000;
  } catch {
    needsEngine = true;
  }
  if (needsEngine) {
    let raw;
    try {
      raw = readAsset('engine/rclone.exe.gz');
    } catch {
      raw = readAsset('engine/rclone.exe');
      fs.writeFileSync(engineTarget, raw);
      raw = null;
    }
    if (raw) {
      onProgress({ phase: 'engine', percent: 40, label: 'Unpacking the storage engine' });
      const unpacked = zlib.gunzipSync(raw);
      fs.writeFileSync(`${engineTarget}.tmp`, unpacked);
      fs.renameSync(`${engineTarget}.tmp`, engineTarget);
    }
  }

  onProgress({ phase: 'shortcuts', percent: 62, label: 'Creating shortcuts' });
  // Copy ourselves to a stable location so shortcuts survive moving the setup file.
  const self = process.execPath;
  if (path.resolve(self) !== path.resolve(installedExe())) {
    try {
      fs.copyFileSync(self, installedExe());
    } catch (error) {
      log('install', `Could not copy the executable: ${error.message}`);
    }
  }

  try {
    fs.writeFileSync(
      path.join(paths.installDir, 'install.json'),
      JSON.stringify({ version: info.version, build: info.build, installedAt: new Date().toISOString() }, null, 2),
    );
    const notice = readAsset('notice/THIRD_PARTY_NOTICES.md');
    fs.writeFileSync(path.join(paths.installDir, 'THIRD_PARTY_NOTICES.md'), notice);
  } catch { /* notices are best effort */ }

  // The executable itself carries Node's icon (its resources are left untouched so Windows always
  // accepts the image), so shortcuts point at a real .ico unpacked next to it.
  let iconPath = '';
  try {
    iconPath = path.join(paths.installDir, 'FreeDrive.ico');
    fs.writeFileSync(iconPath, readAsset('icon/FreeDrive.ico'));
  } catch { iconPath = ''; }

  onProgress({ phase: 'register', percent: 76, label: 'Registering with Windows' });
  // Shell integration is a convenience, never a reason for setup to "not finish". Each step reports
  // its own failure and the install carries on.
  const warnings = [];
  try {
    await winsetup.writeUninstallEntry(installedExe(), info.version);
  } catch (error) {
    warnings.push(`uninstall entry: ${error.message}`);
    log('install', `Uninstall entry could not be written: ${error.message}`);
  }
  if (!silent) {
    try {
      const shortcuts = await winsetup.createShortcuts(installedExe(), iconPath);
      if (shortcuts && shortcuts.ok === false) {
        warnings.push(`shortcuts: ${shortcuts.failures.join(', ')}`);
        log('install', `Shortcuts could not be created in: ${shortcuts.failures.join(', ')}`);
      }
    } catch (error) {
      warnings.push(`shortcuts: ${error.message}`);
      log('install', `Shortcuts could not be created: ${error.message}`);
    }
  }

  onProgress({ phase: 'done', percent: 100, label: 'FreeDrive is ready' });
  log('install', `Installed FreeDrive ${info.version} to ${paths.installDir}${warnings.length ? ` (${warnings.length} warning(s))` : ''}`);
  return { installDir: paths.installDir, version: info.version, warnings };
}

/**
 * Re-create the desktop / Start-menu entry when both are gone (typical after a manual uninstall that
 * left the folder, or an unzip-over-the-top install). Never touches an existing shortcut.
 */
async function ensureShortcuts() {
  if (!paths.isWindows || paths.portable || !isInstalled()) return false;
  const exe = installedExe();
  if (!fs.existsSync(exe)) return false;
  try {
    const desktop = await winsetup.desktopPath();
    const startMenu = await winsetup.startMenuPath();
    const links = [path.join(desktop, 'FreeDrive.lnk'), startMenu ? path.join(startMenu, 'FreeDrive.lnk') : ''];
    if (links.some((link) => link && fs.existsSync(link))) return false;
    const icon = path.join(paths.installDir, 'FreeDrive.ico');
    const result = await winsetup.createShortcuts(exe, fs.existsSync(icon) ? icon : '');
    log('install', `Shortcuts restored (${result.ok ? 'ok' : 'partial'})`);
    return result.ok;
  } catch (error) {
    log('install', `Could not restore shortcuts: ${error.message}`);
    return false;
  }
}

async function uninstall({ purge = false, silent = false } = {}) {
  log('install', 'Uninstalling FreeDrive');
  await winsetup.removeShortcuts();
  await winsetup.removeUninstallEntry();
  await winsetup.setStartWithWindows(false, installedExe());
  const target = paths.installDir;
  if (silent) {
    await run('cmd.exe', ['/c', `timeout /t 2 >nul & rmdir /s /q "${target}"`], { timeout: 10000 });
  } else {
    // Remove what we can now; the exe file itself is still running.
    for (const entry of ['ui', 'engine', 'install.json', 'THIRD_PARTY_NOTICES.md']) {
      try {
        fs.rmSync(path.join(target, entry), { recursive: true, force: true });
      } catch { /* ignore */ }
    }
    launchDetached('cmd.exe', ['/c', `timeout /t 2 >nul & rmdir /s /q "${target}"`]);
  }
  if (purge) {
    try {
      fs.rmSync(paths.dataDir, { recursive: true, force: true });
    } catch { /* ignore */ }
  }
  return true;
}

module.exports = {
  ensureShortcuts,
  needsSetup,
  readAsset,
  buildInfo,
  installedInfo,
  installedExe,
  isInstalled,
  install,
  uninstall,
  UI_FILES,
};

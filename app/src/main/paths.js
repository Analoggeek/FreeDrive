'use strict';

const os = require('node:os');
const path = require('node:path');
const fs = require('node:fs');

const isWindows = process.platform === 'win32';

const APP_NAME = 'FreeDrive';
const isDev = process.argv.includes('--dev') || process.env.FREEDRIVE_MODE === 'dev';

/** Where user data (settings, rclone.conf, logs, runtime info) lives. */
const dataDir = isWindows
  ? path.join(process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local'), isDev ? 'FreeDrive Dev' : 'FreeDrive')
  : path.join(os.homedir(), '.freedrive-dev');

/** A portable build sets FREEDRIVE_HOME to the folder it was unpacked into. */
const portableHome = process.env.FREEDRIVE_HOME ? path.resolve(process.env.FREEDRIVE_HOME) : null;

/** Where the app itself is installed. */
const installDir = portableHome || (isWindows
  ? path.join(process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local'), 'Programs', 'FreeDrive')
  : path.dirname(process.execPath));

const engineDir = path.join(installDir, 'engine');
const logDir = path.join(dataDir, 'logs');

const paths = {
  appName: APP_NAME,
  isWindows,
  portable: Boolean(portableHome),
  isDev,
  dataDir,
  installDir,
  engineDir,
  logDir,
  settingsFile: path.join(dataDir, 'settings.json'),
  rcloneConfig: path.join(dataDir, 'rclone.conf'),
  runtimeFile: path.join(dataDir, 'runtime.json'),
  cacheDir: path.join(dataDir, 'cache'),
  tempDir: path.join(dataDir, 'tmp'),
  browserProfile: path.join(dataDir, 'browser'),
  bundledEngine: path.join(engineDir, 'rclone.exe'),
  extraEngine: path.join(engineDir, 'rclone-extra.exe'),
  uninstallKey: 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\FreeDrive',
  pidFile: path.join(dataDir, 'freedrive.pid'),
};

function ensureRuntimeDirs() {
  for (const dir of [paths.dataDir, paths.logDir, paths.cacheDir, paths.tempDir]) {
    try {
      fs.mkdirSync(dir, { recursive: true });
    } catch { /* ignore */ }
  }
}

module.exports = { paths, ensureRuntimeDirs };

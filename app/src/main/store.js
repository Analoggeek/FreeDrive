'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { paths } = require('./paths');

const DEFAULTS = {
  version: 1,
  drives: [],
  settings: {
    theme: 'dark',
    accent: 'aurora',
    startWithWindows: false,
    mountOnLaunch: true,
    defaultCacheSizeGb: 20,
    defaultExtraFlags: '',
    engine: 'bundled',
    launchWindow: true,
    closeToBackground: true,
    confirmBeforeUnmount: false,
    bandwidthLimit: '',
    cachePerDrive: true,
    cacheMaxAge: '72h',
    idleUnmountMinutes: 0,
    lowBandwidth: false,
    showTray: true,
    speedProfile: 'turbo',
  },
};

function clone(value) {
  return JSON.parse(JSON.stringify(value));
}

let state = clone(DEFAULTS);
let writeTimer = null;

function load() {
  try {
    const raw = fs.readFileSync(paths.settingsFile, 'utf8');
    const parsed = JSON.parse(raw);
    state = {
      ...clone(DEFAULTS),
      ...parsed,
      settings: { ...clone(DEFAULTS).settings, ...(parsed.settings || {}) },
      drives: Array.isArray(parsed.drives) ? parsed.drives : [],
    };
  } catch {
    state = clone(DEFAULTS);
  }
  return state;
}

function get() {
  return state;
}

function settings() {
  return state.settings;
}

function drives() {
  return state.drives;
}

function findDrive(id) {
  return state.drives.find((d) => d.id === id) || null;
}

function persistNow() {
  try {
    fs.mkdirSync(path.dirname(paths.settingsFile), { recursive: true });
    const tmp = `${paths.settingsFile}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(state, null, 2), 'utf8');
    fs.renameSync(tmp, paths.settingsFile);
  } catch (error) {
    log('store', `Could not save settings: ${error.message}`);
  }
}

/** Debounced save so rapid UI toggles do not thrash the disk. */
function save() {
  if (writeTimer) clearTimeout(writeTimer);
  writeTimer = setTimeout(() => {
    writeTimer = null;
    persistNow();
  }, 120);
}

function updateSettings(patch) {
  state.settings = { ...state.settings, ...patch };
  save();
  return state.settings;
}

function addDrive(drive) {
  state.drives.push(drive);
  save();
  return drive;
}

function updateDrive(id, patch) {
  const drive = findDrive(id);
  if (!drive) return null;
  Object.assign(drive, patch);
  save();
  return drive;
}

function setDrives(next) {
  state.drives = next;
  save();
  return state.drives;
}

function removeDrive(id) {
  const before = state.drives.length;
  state.drives = state.drives.filter((d) => d.id !== id);
  save();
  return state.drives.length !== before;
}

/* ------------------------------------------------------------------ logging */

const logRing = [];
let logStream = null;

function openLog() {
  try {
    fs.mkdirSync(paths.logDir, { recursive: true });
    const file = path.join(paths.logDir, `freedrive-${new Date().toISOString().slice(0, 10)}.log`);
    logStream = fs.createWriteStream(file, { flags: 'a' });
  } catch {
    logStream = null;
  }
}

function log(scope, message) {
  const line = {
    at: new Date().toISOString(),
    scope,
    message: String(message).replace(/\s+$/, ''),
  };
  logRing.push(line);
  if (logRing.length > 800) logRing.splice(0, logRing.length - 800);
  if (logStream) {
    try {
      logStream.write(`${line.at} [${scope}] ${line.message}\n`);
    } catch { /* ignore */ }
  }
  return line;
}

function logs(limit = 300) {
  if (!limit) return [];
  return logRing.slice(-limit);
}

function clearLogs() {
  logRing.length = 0;
}

module.exports = {
  load,
  get,
  settings,
  drives,
  findDrive,
  save,
  persistNow,
  updateSettings,
  addDrive,
  updateDrive,
  setDrives,
  removeDrive,
  openLog,
  log,
  logs,
  clearLogs,
};

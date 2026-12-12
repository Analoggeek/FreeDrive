'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { EventEmitter } = require('node:events');
const { paths } = require('./paths');
const engine = require('./engine');
const store = require('./store');
const mounts = require('./mounts');
const winsetup = require('./winsetup');
const installer = require('./installer');
const providersCatalog = require('./providers');
const oauth = require('./oauth');
const cookies = require('./cookies');
const tray = require('./tray');
const { sleep } = require('./util');
const { log } = store;

const bus = new EventEmitter();
bus.setMaxListeners(64);

/** Filled in by index.js once the server is listening (used by the tray icon). */
let runtimeCtx = {};
function setRuntime(ctx) {
  runtimeCtx = { ...runtimeCtx, ...ctx };
  return runtimeCtx;
}

/** Live first-run install state, mirrored into /api/state so a late window still sees it. */
let setupState = { active: false, percent: 0, label: '' };

function setSetup(patch) {
  setupState = { ...setupState, ...patch };
  broadcast({ type: 'setup', ...setupState });
  return setupState;
}

function broadcast(event) {
  bus.emit('event', event);
}

mounts.onUpdate((list) => broadcast({ type: 'mounts', mounts: list }));

function fail(message, code = 'ERROR') {
  const error = new Error(message);
  error.code = code;
  return error;
}

/** Refresh and store the account a drive is signed in as. */
async function resolveUser(drive, { persist = true } = {}) {
  try {
    const info = await engine.userInfo(drive.remote);
    if (!info) return null;
    const user = {
      email: info.email || null,
      name: info.name || info.displayName || null,
      raw: info.raw || null,
      checkedAt: Date.now(),
    };
    if (persist) store.updateDrive(drive.id, { user });
    return user;
  } catch {
    return null;
  }
}

function sanitizeDrive(drive) {
  const provider = providersCatalog.getProvider(drive.providerId);
  const runtime = mounts.state(drive.id);
  return {
    ...drive,
    provider: provider
      ? {
          id: provider.id,
          name: provider.name,
          color: provider.color,
          glyph: provider.glyph,
          auth: provider.auth,
          category: provider.category,
        }
      : { id: drive.providerId, name: drive.providerId, color: '#7C5CFF', glyph: 'cloud' },
    user: drive.user || null,
    runtime: {
      state: runtime.state || 'idle',
      history: runtime.history || [],
      sessionBytes: runtime.sessionBytes || 0,
      idleForMs: runtime.idleForMs || 0,
      mountPoint: runtime.mountPoint || (drive.letter ? `${drive.letter}:` : null),
      error: runtime.error || null,
      since: runtime.since || null,
      stats: runtime.stats || { bytes: 0, speed: 0, transferring: [], errors: 0 },
      cache: runtime.cache || null,
      quota: runtime.quota || null,
      pid: runtime.pid || null,
    },
  };
}

async function stateSnapshot() {
  const info = installer.buildInfo();
  const installed = installer.installedInfo();
  const letters = paths.isWindows ? await winsetup.suggestLetters(6) : { free: ['F', 'G', 'H'], suggestions: ['F', 'G', 'H'] };
  return {
    app: {
      name: 'FreeDrive',
      version: info.version,
      build: info.build,
      installedAt: installed?.installedAt || null,
      platform: process.platform,
      isWindows: paths.isWindows,
      installDir: paths.installDir,
      dataDir: paths.dataDir,
      configPath: paths.rcloneConfig,
      logDir: paths.logDir,
      pid: process.pid,
    },
    engine: await engineStatusSafe(),
    winfsp: await winfspSafe(),
    letters: letters.free,
    setup: setupState,
    drives: store.drives().map(sanitizeDrive),
    mounts: mounts.list(),
    settings: store.settings(),
    providers: providersCatalog.listProviders(),
    logs: store.logs(120),
  };
}

async function engineStatusSafe() {
  try {
    const status = engine.engineStatus();
    return { ...status, version: await engine.version() };
  } catch {
    return { present: false, version: null, extraPackInstalled: false };
  }
}

async function winfspSafe() {
  try {
    return await winsetup.winfspStatus();
  } catch {
    return { installed: false, version: null, source: 'unknown' };
  }
}

function validateFields(provider, input) {
  const errors = [];
  for (const field of provider.fields) {
    if (!field.required) continue;
    const value = input[field.key];
    if (value === undefined || value === null || String(value).trim() === '') {
      errors.push(`${field.label} is required.`);
    }
  }
  return errors;
}

async function buildRemoteParams(provider, input) {
  const params = {};
  for (const field of provider.fields) {
    let value = input[field.key];
    if (field.type === 'checkbox') {
      params[field.key] = value ? 'true' : 'false';
      continue;
    }
    if (value === undefined || value === null || String(value).trim() === '') {
      if (field.default !== undefined && field.type === 'select') params[field.key] = String(field.default);
      continue;
    }
    value = String(value).trim();
    if (field.obscure) value = await engine.obscure(value);
    params[field.key] = value;
  }
  return params;
}

function makeId() {
  return `d${Math.random().toString(36).slice(2, 8)}${Date.now().toString(36).slice(-3)}`;
}

/* ------------------------------------------------------------------ handlers */

const handlers = {
  async 'GET /api/state'() {
    return stateSnapshot();
  },

  async 'GET /api/providers'() {
    return providersCatalog.listProviders();
  },

  async 'GET /api/letters'() {
    return winsetup.suggestLetters(8);
  },

  async 'POST /api/drives'(body) {
    const provider = providersCatalog.getProvider(body.providerId);
    if (!provider) throw fail('Unknown provider.', 'PROVIDER');
    const name = String(body.name || provider.name).trim().slice(0, 60) || provider.name;
    const letter = String(body.letter || '').toUpperCase().replace(':', '');
    if (letter && !/^[A-Z]$/.test(letter)) throw fail('Drive letters must be a single letter.', 'LETTER');
    if (letter && store.drives().some((d) => d.letter === letter && d.id !== body.id)) {
      throw fail(`Drive ${letter}: is already used by another FreeDrive drive.`, 'LETTER_TAKEN');
    }

    const errors = validateFields(provider, body.fields || {});
    if (errors.length) throw fail(errors.join(' '), 'VALIDATION');

    const id = makeId();
    const remote = `fd_${id}`;
    const params = await buildRemoteParams(provider, body.fields || {});

    if (provider.auth === 'oauth') {
      if (!body.token || !body.token.access_token) throw fail('Finish the browser sign-in first.', 'OAUTH_REQUIRED');
      params.token = JSON.stringify(body.token);
    }
    if (provider.auth === 'cookie' && !params.cookie) {
      throw fail('Sign in with the browser (or paste your cookie) first.', 'COOKIE_REQUIRED');
    }

    await engine.createRemote(remote, provider.type, params);

    let check;
    try {
      check = await engine.probe(remote, 60_000);
    } catch (error) {
      check = { ok: false, error: error.message };
    }
    if (!check.ok && !body.force) {
      await engine.deleteRemote(remote);
      throw fail(check.error || 'The provider rejected this connection.', 'PROBE_FAILED');
    }

    const drive = {
      id,
      name,
      providerId: provider.id,
      type: provider.type,
      engine: provider.engine || 'base',
      remote,
      letter,
      cacheSizeGb: Number(body.cacheSizeGb || store.settings().defaultCacheSizeGb || 20),
      readOnly: Boolean(body.readOnly),
      startOnLaunch: body.startOnLaunch === undefined ? true : Boolean(body.startOnLaunch),
      extraFlags: String(body.extraFlags || '').slice(0, 400),
      createdAt: Date.now(),
      lastMountedAt: null,
      connected: Boolean(check.ok),
      note: String(body.note || '').slice(0, 160),
    };
    store.addDrive(drive);
    await resolveUser(drive);
    store.log('drive', `Added ${drive.name} (${provider.name})`);
    broadcast({ type: 'state-dirty' });

    if (body.mountNow && letter) {
      try {
        await mounts.start(drive.id);
      } catch (error) {
        store.log('drive', `Mount after connect failed: ${error.message}`);
      }
    }
    return { drive: sanitizeDrive(drive), probe: check };
  },

  async 'PATCH /api/drives/:id'(body, params) {
    const drive = store.findDrive(params.id);
    if (!drive) throw fail('Drive not found.', 'NOT_FOUND');
    const patch = {};
    if (body.name !== undefined) patch.name = String(body.name).trim().slice(0, 60) || drive.name;
    if (body.letter !== undefined) {
      const letter = String(body.letter).toUpperCase().replace(':', '');
      if (letter && !/^[A-Z]$/.test(letter)) throw fail('Drive letters must be a single letter.', 'LETTER');
      if (letter && store.drives().some((d) => d.letter === letter && d.id !== drive.id)) {
        throw fail(`Drive ${letter}: is already used.`, 'LETTER_TAKEN');
      }
      patch.letter = letter;
    }
    if (body.cacheSizeGb !== undefined) patch.cacheSizeGb = Math.max(1, Math.min(4096, Number(body.cacheSizeGb) || 20));
    if (body.readOnly !== undefined) patch.readOnly = Boolean(body.readOnly);
    if (body.startOnLaunch !== undefined) patch.startOnLaunch = Boolean(body.startOnLaunch);
    if (body.extraFlags !== undefined) patch.extraFlags = String(body.extraFlags).slice(0, 400);
    if (body.note !== undefined) patch.note = String(body.note).slice(0, 160);
    store.updateDrive(drive.id, patch);
    broadcast({ type: 'state-dirty' });
    return { drive: sanitizeDrive(store.findDrive(drive.id)) };
  },

  async 'DELETE /api/drives/:id'(body, params) {
    const drive = store.findDrive(params.id);
    if (!drive) throw fail('Drive not found.', 'NOT_FOUND');
    await mounts.stop(drive.id, { quiet: true });
    await engine.deleteRemote(drive.remote);
    store.removeDrive(drive.id);
    store.log('drive', `Removed ${drive.name}`);
    broadcast({ type: 'state-dirty' });
    return { removed: true };
  },

  async 'POST /api/drives/:id/mount'(body, params) {
    const drive = store.findDrive(params.id);
    if (!drive) throw fail('Drive not found.', 'NOT_FOUND');
    if (!drive.letter) throw fail('Choose a drive letter first.', 'NO_LETTER');
    const winfsp = await winfspSafe();
    if (paths.isWindows && !winfsp.installed) {
      throw fail('WinFsp is not installed yet. Install the driver first.', 'WINFSP_MISSING');
    }
    const runtime = await mounts.start(drive.id);
    store.updateDrive(drive.id, { lastMountedAt: Date.now() });
    broadcast({ type: 'state-dirty' });
    return { mount: runtime.state, mountPoint: runtime.mountPoint };
  },

  async 'POST /api/drives/:id/unmount'(body, params) {
    await mounts.stop(params.id);
    broadcast({ type: 'state-dirty' });
    return { state: 'idle' };
  },

  async 'POST /api/mount-all'() {
    const winfsp = await winfspSafe();
    if (paths.isWindows && !winfsp.installed) {
      throw fail('WinFsp is not installed yet. Install the driver first.', 'WINFSP_MISSING');
    }
    const results = [];
    for (const drive of store.drives()) {
      if (!drive.letter) {
        results.push({ id: drive.id, ok: false, error: 'No drive letter' });
        continue;
      }
      if (['mounted', 'starting'].includes(mounts.state(drive.id).state)) {
        results.push({ id: drive.id, ok: true, skipped: true });
        continue;
      }
      try {
        await mounts.start(drive.id);
        results.push({ id: drive.id, ok: true });
      } catch (error) {
        results.push({ id: drive.id, ok: false, error: error.message });
      }
      await sleep(250);
    }
    broadcast({ type: 'state-dirty' });
    return { results };
  },

  async 'POST /api/unmount-all'() {
    await mounts.stopAll();
    broadcast({ type: 'state-dirty' });
    return { state: 'idle' };
  },

  async 'POST /api/drives/:id/userinfo'(body, params) {
    const drive = store.findDrive(params.id);
    if (!drive) throw fail('Drive not found.', 'NOT_FOUND');
    const user = await resolveUser(drive);
    broadcast({ type: 'state-dirty' });
    if (!user) throw fail('This provider does not report account details. Give the drive a name instead.', 'NO_USERINFO');
    return { user };
  },

  async 'POST /api/userinfo/refresh'() {
    const results = [];
    for (const drive of store.drives()) {
      const user = await resolveUser(drive);
      results.push({ id: drive.id, ok: Boolean(user), user });
    }
    broadcast({ type: 'state-dirty' });
    return { results };
  },

  async 'POST /api/drives/:id/cache/clear'(body, params) {
    const result = await mounts.clearCache(params.id);
    broadcast({ type: 'state-dirty' });
    return result;
  },

  async 'POST /api/drives/reorder'(body) {
    const order = Array.isArray(body.order) ? body.order : [];
    const drives = store.drives();
    const byId = new Map(drives.map((d) => [d.id, d]));
    const reordered = [];
    for (const id of order) {
      const drive = byId.get(id);
      if (drive) {
        reordered.push(drive);
        byId.delete(id);
      }
    }
    for (const drive of byId.values()) reordered.push(drive);
    store.setDrives(reordered);
    broadcast({ type: 'state-dirty' });
    return { order: reordered.map((d) => d.id) };
  },

  async 'POST /api/mounts/restart'() {
    const results = await mounts.restartAll();
    broadcast({ type: 'state-dirty' });
    return { results };
  },

  async 'POST /api/drives/:id/test'(body, params) {
    const drive = store.findDrive(params.id);
    if (!drive) throw fail('Drive not found.', 'NOT_FOUND');
    const probe = await engine.probe(drive.remote, 45_000);
    const quota = probe.ok ? await engine.about(drive.remote) : null;
    if (probe.ok) store.updateDrive(drive.id, { connected: true });
    return { probe, quota };
  },

  async 'POST /api/drives/:id/open'(body, params) {
    const drive = store.findDrive(params.id);
    if (!drive) throw fail('Drive not found.', 'NOT_FOUND');
    const runtime = mounts.state(drive.id);
    const target = runtime.mountPoint || (drive.letter ? `${drive.letter}:\\` : null);
    if (!target) throw fail('This drive is not mounted.', 'NOT_MOUNTED');
    await winsetup.openInExplorer(target);
    return { opened: target };
  },

  async 'POST /api/drives/:id/quota'(body, params) {
    const quota = await mounts.refreshQuota(params.id);
    return { quota };
  },

  async 'POST /api/settings'(body) {
    const patch = {};
    const allowed = [
      'theme',
      'accent',
      'startWithWindows',
      'mountOnLaunch',
      'defaultCacheSizeGb',
      'defaultExtraFlags',
      'launchWindow',
      'closeToBackground',
      'confirmBeforeUnmount',
      'bandwidthLimit',
      'cachePerDrive',
      'cacheMaxAge',
      'idleUnmountMinutes',
      'lowBandwidth',
      'showTray',
    ];
    for (const key of allowed) {
      if (body[key] !== undefined) patch[key] = body[key];
    }
    // These values end up on the rclone command line, so tame them before saving.
    if (patch.cacheMaxAge !== undefined) {
      const ages = ['1h', '24h', '72h', '168h', 'off'];
      patch.cacheMaxAge = ages.includes(String(patch.cacheMaxAge)) ? String(patch.cacheMaxAge) : '72h';
    }
    if (patch.idleUnmountMinutes !== undefined) {
      const minutes = Number(patch.idleUnmountMinutes);
      patch.idleUnmountMinutes = Number.isFinite(minutes) ? Math.min(1440, Math.max(0, Math.round(minutes))) : 0;
    }
    if (patch.accent !== undefined) {
      const accents = ['aurora', 'emerald', 'sunset', 'mono'];
      patch.accent = accents.includes(String(patch.accent)) ? String(patch.accent) : 'aurora';
    }
    if (patch.defaultCacheSizeGb !== undefined) {
      const gb = Number(patch.defaultCacheSizeGb);
      patch.defaultCacheSizeGb = Number.isFinite(gb) ? Math.min(4096, Math.max(1, Math.round(gb))) : 20;
    }
    store.updateSettings(patch);
    if (patch.startWithWindows !== undefined && paths.isWindows) {
      await winsetup.setStartWithWindows(Boolean(patch.startWithWindows), installer.installedExe());
    }
    if (patch.showTray !== undefined && paths.isWindows) {
      if (patch.showTray) tray.startTray(runtimeCtx);
      else tray.stopTray();
    }
    broadcast({ type: 'state-dirty' });
    return store.settings();
  },

  async 'POST /api/winfsp/download'() {
    if (!paths.isWindows) throw fail('WinFsp is only required on Windows.', 'PLATFORM');
    const opened = await winsetup.openWinFspDownload();
    if (!opened) throw fail(`Open ${winsetup.WINFSP_DOWNLOAD_URL} in a browser to install WinFsp.`, 'OPEN_FAILED');
    return { opened: true, url: winsetup.WINFSP_DOWNLOAD_URL };
  },

  async 'POST /api/winfsp/install'() {
    if (!paths.isWindows) throw fail('WinFsp is only required on Windows.', 'PLATFORM');
    const jobId = `winfsp_${Date.now().toString(36)}`;
    (async () => {
      try {
        const status = await winsetup.installWinFsp((progress) =>
          broadcast({ type: 'progress', job: jobId, scope: 'winfsp', ...progress }),
        );
        broadcast({ type: 'progress', job: jobId, scope: 'winfsp', phase: 'done', percent: 100, label: 'Driver installed' });
        broadcast({ type: 'winfsp', status });
      } catch (error) {
        broadcast({ type: 'progress', job: jobId, scope: 'winfsp', phase: 'error', percent: 100, label: error.message });
      }
    })();
    return { jobId };
  },

  async 'POST /api/engine/extra'() {
    const jobId = `engine_${Date.now().toString(36)}`;
    (async () => {
      try {
        await engine.installExtraEngine((progress) =>
          broadcast({ type: 'progress', job: jobId, scope: 'engine', ...progress }),
        );
        broadcast({ type: 'progress', job: jobId, scope: 'engine', phase: 'done', percent: 100, label: 'Extra engines installed' });
        broadcast({ type: 'state-dirty' });
      } catch (error) {
        broadcast({ type: 'progress', job: jobId, scope: 'engine', phase: 'error', percent: 100, label: error.message });
      }
    })();
    return { jobId };
  },

  async 'POST /api/oauth/start'(body) {
    const provider = providersCatalog.getProvider(body.providerId);
    if (!provider) throw fail('Unknown provider.', 'PROVIDER');
    if (provider.auth !== 'oauth') throw fail('This provider does not use browser sign-in.', 'AUTH');
    const jobId = `o_${Date.now().toString(36)}`;
    // Free the loopback port from any earlier attempt before spawning a new engine.
    try { oauth.cancelAll(); } catch { /* nothing running */ }
    // A custom OAuth app is passed to rclone as positional arguments (see oauth.authorizeArgs).
    const clientId = String(body.clientId || '').trim();
    const clientSecret = String(body.clientSecret || '').trim();
    if (Boolean(clientId) !== Boolean(clientSecret)) {
      throw fail('Enter both the client ID and the client secret (or leave both empty).', 'OAUTH_APP');
    }
    oauth.startOAuth(provider.type, {
      clientId,
      clientSecret,
      extraArgs: [],
      onUrl: (url) => {
        // Open the consent page in a throw-away profile so the provider always
        // shows its account picker — required for a second Google/Microsoft account.
        try { winsetup.openSignInWindow(url); } catch { /* the UI can retry */ }
        broadcast({ type: 'oauth', job: jobId, phase: 'url', url });
      },
      onDone: (token) => {
        try { winsetup.clearSignInProfiles(); } catch { /* ignore */ }
        broadcast({ type: 'oauth', job: jobId, phase: 'token', token });
      },
      onError: (error) => {
        try { winsetup.clearSignInProfiles(); } catch { /* ignore */ }
        broadcast({ type: 'oauth', job: jobId, phase: 'error', message: error.message });
      },
    });
    return { jobId };
  },

  // Fallback that works even when the browser↔loopback handshake is blocked (firewall, antivirus,
  // corporate proxy): the user runs `rclone authorize` elsewhere — or pastes the token FreeDrive
  // itself printed — and we accept it here.
  async 'POST /api/oauth/token'(body) {
    const provider = providersCatalog.getProvider(body.providerId);
    if (!provider) throw fail('Unknown provider.', 'PROVIDER');
    if (provider.auth !== 'oauth') throw fail('This provider does not use browser sign-in.', 'AUTH');
    let token;
    try {
      token = oauth.parseToken(body.token);
    } catch (error) {
      throw fail(error.message, 'TOKEN');
    }
    try { oauth.cancelAll('Sign-in completed with a pasted token.'); } catch { /* ignore */ }
    try { winsetup.clearSignInProfiles(); } catch { /* ignore */ }
    return { token };
  },

  async 'POST /api/signin/open'(body) {
    const target = String(body.url || '');
    if (!/^https?:\/\//i.test(target)) throw fail('That sign-in link is not a web address.', 'URL');
    const profile = winsetup.openSignInWindow(target);
    return { profile, opened: true };
  },

  async 'POST /api/cookie/start'(body) {
    const provider = providersCatalog.getProvider(body.providerId);
    if (!provider) throw fail('Unknown provider.', 'PROVIDER');
    const jobId = `c_${Date.now().toString(36)}`;
    const defaults = {
      terabox: { url: 'https://www.terabox.com/main', domainPart: 'terabox', requiredCookie: 'ndus' },
    };
    const config = { ...(defaults[provider.id] || {}), ...(body.config || {}) };
    if (!config.url) throw fail('No sign-in URL is configured for this provider.', 'CONFIG');
    cookies.startCookieCapture({
      ...config,
      onStatus: (status) => broadcast({ type: 'cookie', job: jobId, phase: 'status', ...status }),
      onCookie: (cookie) => broadcast({ type: 'cookie', job: jobId, phase: 'cookie', cookie }),
      onError: (error) => broadcast({ type: 'cookie', job: jobId, phase: 'error', message: error.message }),
    });
    return { jobId };
  },

  async 'GET /api/activity'() {
    const list = [];
    for (const runtime of mounts.list()) {
      for (const transfer of runtime.stats?.transferring || []) {
        list.push({ driveId: runtime.id, ...transfer });
      }
    }
    return { transfers: list, mounts: mounts.list(), logs: store.logs(200) };
  },

  async 'GET /api/logs'(body, params, query) {
    const limit = Math.min(800, Number(query.get('limit') || 300));
    return { logs: store.logs(limit) };
  },

  async 'POST /api/logs/clear'() {
    store.clearLogs();
    return { cleared: true };
  },

  async 'POST /api/window'() {
    return { opened: true };
  },

  async 'POST /api/reveal'(body) {
    const target = body.target === 'data' ? paths.dataDir : body.target === 'logs' ? paths.logDir : paths.installDir;
    await winsetup.openInExplorer(target);
    return { opened: target };
  },

  async 'POST /api/quit'() {
    broadcast({ type: 'goodbye' });
    setImmediate(async () => {
      tray.stopTray();
      await mounts.stopAll();
      store.persistNow();
      process.exit(0);
    });
    return { quitting: true };
  },

  async 'POST /api/uninstall'(body) {
    broadcast({ type: 'goodbye' });
    setImmediate(async () => {
      tray.stopTray();
      await mounts.stopAll();
      await installer.uninstall({ purge: Boolean(body.purge) });
      process.exit(0);
    });
    return { uninstalling: true };
  },

  async 'POST /api/restart'() {
    setImmediate(async () => {
      await mounts.stopAll();
      const { spawn } = require('node:child_process');
      spawn(installer.installedExe(), [], { detached: true, stdio: 'ignore' });
      process.exit(0);
    });
    return { restarting: true };
  },

  async 'GET /api/health'() {
    return { ok: true, pid: process.pid, version: installer.buildInfo().version };
  },
};

/* ------------------------------------------------------------------- routing */

function matchRoute(method, pathname) {
  const key = `${method} ${pathname}`;
  if (handlers[key]) return { handler: handlers[key], params: {} };
  for (const route of Object.keys(handlers)) {
    const [routeMethod, routePath] = route.split(' ');
    if (routeMethod !== method) continue;
    const routeParts = routePath.split('/');
    const urlParts = pathname.split('/');
    if (routeParts.length !== urlParts.length) continue;
    const params = {};
    let ok = true;
    for (let i = 0; i < routeParts.length; i += 1) {
      const rp = routeParts[i];
      if (rp.startsWith(':')) params[rp.slice(1)] = decodeURIComponent(urlParts[i]);
      else if (rp !== urlParts[i]) {
        ok = false;
        break;
      }
    }
    if (ok) return { handler: handlers[route], params };
  }
  return null;
}

async function handleApi(method, pathname, body, query) {
  const match = matchRoute(method, pathname);
  if (!match) throw fail(`No such endpoint: ${method} ${pathname}`, 'NOT_FOUND');
  return match.handler(body, match.params, query);
}

module.exports = {
  bus,
  setRuntime,
  setSetup,
  getSetup: () => setupState,
  broadcast,
  handleApi,
  stateSnapshot,
  engineStatusSafe,
  winfspSafe,
  sanitizeDrive,
  paths,
  fs,
  path,
  log,
};

/* FreeDrive dashboard — vanilla JS, no build step, no framework. */
'use strict';

const TOKEN = window.__FD_TOKEN__;

const state = {
  app: {},
  engine: {},
  winfsp: { installed: false },
  drives: [],
  mounts: [],
  settings: {},
  providers: { categories: [], providers: [] },
  letters: [],
  logs: [],
  transfers: [],
  route: 'dashboard',
  filter: 'all',
  setup: { active: false, percent: 0, label: '' },
  wizard: null,
  editing: null,
};

/* ------------------------------------------------------------------ helpers */

const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

function esc(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function fmtBytes(bytes) {
  const n = Number(bytes) || 0;
  if (n <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB', 'TB', 'PB'];
  const i = Math.min(units.length - 1, Math.floor(Math.log(n) / Math.log(1024)));
  return `${(n / 1024 ** i).toFixed(i === 0 ? 0 : 1)} ${units[i]}`;
}

function fmtSpeed(bytes) {
  return `${fmtBytes(bytes)}/s`;
}

function timeAgo(ts) {
  if (!ts) return '';
  const seconds = Math.max(1, Math.round((Date.now() - ts) / 1000));
  if (seconds < 60) return `${seconds}s ago`;
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  return `${Math.round(hours / 24)}d ago`;
}

async function api(method, path, body) {
  const res = await fetch(path, {
    method,
    headers: { 'x-fd-token': TOKEN, 'content-type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  let payload = {};
  try {
    payload = await res.json();
  } catch {
    payload = { ok: false, error: `Request failed (${res.status})` };
  }
  if (!payload.ok) {
    const error = new Error(payload.error || 'Something went wrong.');
    error.code = payload.code;
    throw error;
  }
  return payload.data;
}

const providerById = (id) => state.providers.providers.find((p) => p.id === id) || null;

const glyphFor = (drive) => drive.provider?.glyph || 'cloud';

const GLYPHS = {
  drive: 'i-cloud', onedrive: 'i-cloud', dropbox: 'i-cloud', box: 'i-cloud', pcloud: 'i-cloud',
  mega: 'i-shield', terabox: 'i-drives', proton: 'i-shield', pikpak: 'i-cloud', yandex: 'i-cloud',
  jotta: 'i-cloud', koofr: 'i-cloud', photos: 'i-photos', icloud: 'i-photos', s3: 'i-bucket',
  b2: 'i-bucket', azure: 'i-bucket', gcs: 'i-bucket', storj: 'i-bucket', swift: 'i-bucket',
  webdav: 'i-server', sftp: 'i-server', ftp: 'i-server', smb: 'i-server', seafile: 'i-server',
  folder: 'i-folder', http: 'i-globe', internxt: 'i-shield', 'f ichier': 'i-bucket', fichier: 'i-bucket',
  filen: 'i-shield', zoho: 'i-cloud', opendrive: 'i-cloud', ulozto: 'i-cloud', cloud: 'i-cloud',
};

const iconFor = (glyph) => GLYPHS[glyph] || 'i-cloud';

/* -------------------------------------------------------------------- toasts */

function toast(kind, title, message, timeout = 5200) {
  const node = document.createElement('div');
  node.className = `toast ${kind}`;
  node.innerHTML = `<span class="bar"></span><div><strong>${esc(title)}</strong>${message ? `<p>${esc(message)}</p>` : ''}</div>`;
  $('#toasts').appendChild(node);
  setTimeout(() => {
    node.classList.add('out');
    setTimeout(() => node.remove(), 220);
  }, timeout);
}

/** Tiny inline sparkline from the 90-sample transfer history. */
function sparklineHtml(history, { width = 96, height = 26 } = {}) {
  const samples = (history || []).slice(-60).map((h) => Number(h.speed) || 0);
  if (samples.length < 2) {
    return `<svg class="spark" viewBox="0 0 ${width} ${height}" preserveAspectRatio="none"><path class="line" d="M0 ${height - 2} L${width} ${height - 2}" opacity="0.35"/></svg>`;
  }
  const max = Math.max(1, ...samples);
  const step = width / (samples.length - 1);
  const points = samples.map((v, i) => [i * step, height - 1.5 - (v / max) * (height - 4)]);
  const line = points.map(([x, y], i) => `${i ? 'L' : 'M'}${x.toFixed(1)} ${y.toFixed(1)}`).join(' ');
  const area = `${line} L${width} ${height} L0 ${height} Z`;
  return `<svg class="spark" viewBox="0 0 ${width} ${height}" preserveAspectRatio="none" aria-hidden="true"><path class="area" d="${area}"/><path class="line" d="${line}"/></svg>`;
}

/* --------------------------------------------------------------------- state */

function mergeRuntime(drive) {
  const runtime = (state.mounts || []).find((m) => m.id === drive.id);
  if (!runtime) return drive;
  return {
    ...drive,
    runtime: {
      ...drive.runtime,
      state: runtime.state,
      mountPoint: runtime.mountPoint,
      error: runtime.error,
      since: runtime.since,
      stats: runtime.stats || drive.runtime.stats,
      cache: runtime.cache || drive.runtime.cache,
      quota: runtime.quota || drive.runtime.quota,
      pid: runtime.pid,
      history: runtime.history || [],
      sessionBytes: Number(runtime.sessionBytes) || 0,
      idleForMs: Number(runtime.idleForMs) || 0,
      lowBandwidth: Boolean(runtime.lowBandwidth),
    },
  };
}

async function refresh({ quiet = true } = {}) {
  try {
    const data = await api('GET', '/api/state');
    state.app = data.app;
    state.engine = data.engine;
    state.winfsp = data.winfsp;
    state.settings = data.settings;
    state.providers = data.providers;
    state.letters = data.letters;
    state.drives = data.drives;
    state.mounts = data.mounts;
    state.logs = data.logs || state.logs;
    state.setup = data.setup || { active: false, percent: 0, label: '' };
    renderAll();
    applyTheme();
    return true;
  } catch (error) {
    if (!quiet) toast('error', 'Cannot reach FreeDrive', error.message);
    return false;
  }
}

async function refreshActivity() {
  if (state.route !== 'activity') return;
  try {
    const data = await api('GET', '/api/activity');
    state.transfers = data.transfers || [];
    state.logs = data.logs || state.logs;
    state.mounts = data.mounts || state.mounts;
    renderActivity();
  } catch { /* ignore */ }
}

/* ------------------------------------------------------------------ rendering */

function applyTheme() {
  const theme = state.settings.theme || 'dark';
  document.documentElement.dataset.theme = theme;
  document.documentElement.dataset.accent = state.settings.accent || 'aurora';
  $$('#theme-segmented button').forEach((b) => b.classList.toggle('active', b.dataset.themeValue === theme));
}

function renderAll() {
  renderSetup();
  if (state.setup.active) return;
  $('#app-version').textContent = `v${state.app.version || '1.0.0'}`;
  const mounted = state.drives.filter((d) => d.runtime.state === 'mounted');
  $('#nav-drive-count').textContent = String(state.drives.length);
  $('#stat-mounted').textContent = String(mounted.length);
  $('#stat-total').textContent = `/ ${state.drives.length} drives`;

  const totals = state.drives.reduce(
    (acc, drive) => {
      const stats = drive.runtime.stats || {};
      acc.speed += Number(stats.speed) || 0;
      acc.read += Number(stats.bytes) || 0;
      acc.transfers += (stats.transferring || []).length;
      acc.cache += Number(drive.runtime.cache?.bytes) || 0;
      acc.errors += Number(stats.errors) || 0;
      return acc;
    },
    { speed: 0, read: 0, transfers: 0, cache: 0, errors: 0 },
  );
  $('#stat-speed').textContent = fmtSpeed(totals.speed);
  $('#stat-read').textContent = fmtBytes(totals.read);
  $('#stat-write').textContent = `${totals.errors} err`;
  $('#stat-transfers').textContent = String(totals.transfers);
  $('#stat-transfer-note').textContent = totals.transfers ? 'Copying files right now' : 'Nothing moving right now';
  $('#stat-cache').textContent = fmtBytes(totals.cache);
  $('#stat-cache-note').textContent = state.settings.cachePerDrive === false ? 'Shared cache folder' : 'Cache is kept per drive';

  renderEngineChip();
  renderWinfspBanner();
  const drives = state.drives.map(mergeRuntime);
  renderDriveGrid(drives);
  renderDrivesTable(drives);
  renderSettings();
  renderActivity();
  renderSetup();
}

function renderEngineChip() {
  const chip = $('#engine-chip');
  const ready = Boolean(state.engine?.present);
  chip.classList.toggle('ok', ready);
  chip.classList.toggle('bad', !ready);
  $('#engine-name').textContent = state.engine?.extraPackInstalled ? 'Extra engine' : 'Bundled engine';
  $('#engine-version').textContent = ready
    ? `rclone ${state.engine.version || ''} · WinFsp ${state.winfsp?.installed ? 'ready' : 'missing'}`
    : 'engine missing';
  $('#engine-state').textContent = ready ? (state.engine.version ? `rclone ${state.engine.version}` : 'ready') : 'missing';
}

function renderWinfspBanner() {
  const banner = $('#banner-winfsp');
  const missing = state.app.isWindows && !state.winfsp?.installed;
  banner.classList.toggle('hidden', !missing);
}

function driveCardHtml(drive) {
  const runtime = drive.runtime || {};
  const status = runtime.state || 'idle';
  const mounted = status === 'mounted';
  const quota = runtime.quota || {};
  const usedPercent = quota.total && quota.used ? Math.min(100, Math.round((quota.used / quota.total) * 100)) : null;
  const provider = drive.provider || {};
  const label = {
    idle: 'Offline',
    starting: 'Mounting…',
    mounted: `Mounted · ${timeAgo(runtime.since)}`,
    stopping: 'Stopping…',
    error: 'Needs attention',
  }[status] || status;

  const actions = mounted
    ? `<button class="btn small ghost" data-action="open" data-id="${drive.id}"><svg><use href="#i-folder"/></svg>Open</button>
       <button class="btn small ghost" data-action="unmount" data-id="${drive.id}"><svg><use href="#i-stop"/></svg>Unmount</button>`
    : `<button class="btn small primary" data-action="mount" data-id="${drive.id}"><svg><use href="#i-play"/></svg>Mount</button>
       <button class="btn small ghost" data-action="test" data-id="${drive.id}"><svg><use href="#i-refresh"/></svg>Test</button>`;

  const account = drive.user && (drive.user.email || drive.user.name) ? drive.user.email || drive.user.name : '';

  return `
  <article class="drive-card ${mounted ? 'mounted' : ''}" style="--glyph-color:${esc(provider.color || '#8B5CF6')}" data-id="${drive.id}" draggable="true">
    <span class="drag-handle"><svg><use href="#i-menu"/></svg></span>
    <div class="drive-top">
      <div class="drive-glyph"><svg><use href="#${iconFor(glyphFor(drive))}"/></svg></div>
      <div class="drive-ident">
        <div class="drive-name" title="${esc(drive.name)}">${esc(drive.name)}</div>
        <div class="drive-provider">${esc(provider.name || drive.type)}${drive.readOnly ? ' · read-only' : ''}</div>
        ${account ? `<div class="drive-user" title="${esc(account)}"><svg><use href="#i-key"/></svg>${esc(account)}</div>` : ''}
      </div>
      <span class="letter-badge">${drive.letter ? `${esc(drive.letter)}:` : 'no letter'}</span>
    </div>
    <div class="status ${status}"><span class="dot"></span>${esc(label)}</div>
    ${runtime.error && status === 'error' ? `<div class="drive-error">${esc(runtime.error)}</div>` : ''}
    <div class="usage">
      <div class="usage-bar"><div class="usage-fill" style="width:${usedPercent === null ? 8 : usedPercent}%"></div></div>
      <div class="usage-meta">
        <span>${usedPercent === null ? 'Usage unavailable' : `${fmtBytes(quota.used)} of ${fmtBytes(quota.total)}`}</span>
        <span>${mounted && runtime.cache ? `cache ${fmtBytes(runtime.cache.bytes)}` : `${drive.cacheSizeGb || 20} GB cache`}</span>
      </div>
    </div>
    <div class="drive-foot">
      <span class="muted" style="font-size:11px">${mounted ? `${fmtBytes(runtime.sessionBytes || 0)} this session` : 'Drag to reorder'}</span>
      ${mounted ? sparklineHtml(runtime.history) : ''}
    </div>
    <div class="drive-actions">
      ${actions}
      <button class="btn small ghost" data-action="edit" data-id="${drive.id}" aria-label="Drive settings" style="flex:0 0 auto"><svg><use href="#i-settings"/></svg></button>
    </div>
  </article>`;
}

function renderDriveGrid(drives) {
  bindDragReorder();
  const filter = state.filter;
  const filtered = drives.filter((d) => {
    if (filter === 'mounted') return d.runtime.state === 'mounted';
    if (filter === 'offline') return d.runtime.state !== 'mounted';
    return true;
  });
  const grid = $('#drive-grid');
  if (!drives.length) {
    grid.innerHTML = '';
    $('#empty-state').classList.remove('hidden');
    return;
  }
  $('#empty-state').classList.add('hidden');
  grid.innerHTML = filtered.length
    ? filtered.map(driveCardHtml).join('')
    : `<div class="empty" style="grid-column:1/-1"><h3>Nothing here</h3><p>No drives match this filter.</p></div>`;
}

function renderDrivesTable(drives) {
  const body = $('#drives-tbody');
  if (!body) return;
  if (!drives.length) {
    body.innerHTML = `<tr><td colspan="7" class="muted">No drives yet — add one to get started.</td></tr>`;
    return;
  }
  body.innerHTML = drives
    .map((drive) => {
      const status = drive.runtime.state;
      const statusLabel = status === 'mounted' ? 'Mounted' : status === 'error' ? 'Error' : status === 'starting' ? 'Mounting' : 'Offline';
      const account = drive.user && (drive.user.email || drive.user.name) ? drive.user.email || drive.user.name : '—';
      return `<tr data-id="${drive.id}">
        <td><div class="cell-drive">
          <span class="drive-glyph" style="width:32px;height:32px;--glyph-color:${esc(drive.provider.color)}"><svg style="width:17px;height:17px"><use href="#${iconFor(glyphFor(drive))}"/></svg></span>
          <div><strong>${esc(drive.name)}</strong><div class="muted" style="font-size:11.5px">${esc(drive.provider.name)}</div></div>
        </div></td>
        <td class="muted" title="${esc(account)}">${esc(account.length > 26 ? `${account.slice(0, 25)}…` : account)}</td>
        <td><span class="letter-badge">${drive.letter ? `${esc(drive.letter)}:` : '—'}</span></td>
        <td><span class="status ${status}" style="margin:0"><span class="dot"></span>${statusLabel}</span></td>
        <td class="muted">${drive.cacheSizeGb || 20} GB${drive.readOnly ? ' · read-only' : ''}</td>
        <td class="muted">${drive.startOnLaunch ? 'Auto-mount' : 'Manual'}</td>
        <td style="text-align:right">
          ${drive.runtime.state === 'mounted'
            ? `<button class="btn small ghost" data-action="unmount" data-id="${drive.id}">Unmount</button>`
            : `<button class="btn small" data-action="mount" data-id="${drive.id}">Mount</button>`}
          <button class="btn small ghost" data-action="edit" data-id="${drive.id}">Settings</button>
        </td>
      </tr>`;
    })
    .join('');
}

function renderActivity() {
  const list = $('#transfer-list');
  if (!list) return;
  const transfers = [];
  for (const mount of state.mounts) {
    const drive = state.drives.find((d) => d.id === mount.id);
    for (const transfer of mount.stats?.transferring || []) {
      transfers.push({ ...transfer, drive: drive ? drive.name : mount.id });
    }
  }
  $('#activity-count').textContent = String(transfers.length);
  list.innerHTML = transfers.length
    ? transfers
        .map(
          (t) => `<div class="transfer-row">
            <div class="row-1"><span class="name">${esc(t.name)}</span><span class="muted">${t.percentage ?? 0}%</span></div>
            <div class="meta">${esc(t.drive)} · ${fmtBytes(t.bytes)} of ${fmtBytes(t.size)}${t.speed ? ` · ${fmtSpeed(t.speed)}` : ''}${t.eta ? ` · ${esc(t.eta)} left` : ''}</div>
            <div class="mini-bar"><span style="width:${Math.max(0, Math.min(100, Number(t.percentage) || 0))}%"></span></div>
          </div>`,
        )
        .join('')
    : `<p class="muted" style="margin:0">No active transfers. Files appear here while Windows reads or writes them.</p>`;

  renderAnalytics(transfers);

  const logs = (state.logs || []).slice().reverse().slice(0, 200);
  $('#log-list').innerHTML = logs.length
    ? logs
        .map(
          (entry) => `<div class="log-row">
            <span class="t">${new Date(entry.at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })}</span>
            <span class="s">${esc(entry.scope)}</span>
            <span class="m">${esc(entry.message)}</span>
          </div>`,
        )
        .join('')
    : `<p class="muted" style="margin:0">Nothing logged yet.</p>`;
}

function renderAnalytics(transfers = []) {
  const list = $('#analytics-list');
  if (!list) return;
  const drives = state.drives.map(mergeRuntime).filter((d) => d.runtime.state === 'mounted');
  const sessionTotal = drives.reduce((sum, d) => sum + (Number(d.runtime.sessionBytes) || 0), 0);
  const peak = state.mounts.reduce((max, m) => Math.max(max, Number(m.stats?.speed) || 0), 0);
  const idle = drives.filter((d) => (Number(d.runtime.idleForMs) || 0) > 5 * 60_000).length;
  $('#ana-total').textContent = fmtBytes(sessionTotal);
  $('#ana-peak').textContent = fmtSpeed(peak);
  $('#ana-idle').textContent = String(idle);

  if (!drives.length) {
    list.innerHTML = `<p class="muted" style="margin:0">Mount a drive to start collecting transfer analytics. Samples are kept in memory for this session only.</p>`;
    return;
  }
  list.innerHTML = drives
    .map((drive) => {
      const history = (drive.runtime.history || []).slice(-30);
      const avg = history.length ? history.reduce((sum, h) => sum + (Number(h.speed) || 0), 0) / history.length : 0;
      const idleFor = Number(drive.runtime.idleForMs) || 0;
      return `<div class="analytics-row">
        <div class="name">${esc(drive.name)}<small>${esc(drive.provider?.name || drive.type)} · ${drive.letter ? `${esc(drive.letter)}:` : 'no letter'}</small></div>
        ${sparklineHtml(history, { width: 240, height: 34 })}
        <div class="nums"><strong>${fmtBytes(drive.runtime.sessionBytes || 0)}</strong>avg ${fmtSpeed(avg)} · idle ${idleFor > 60_000 ? timeAgo(Date.now() - idleFor) : 'now'}</div>
      </div>`;
    })
    .join('');
}

function renderSettings() {
  const s = state.settings;
  const setChecked = (sel, value) => {
    const el = $(sel);
    if (el) el.checked = Boolean(value);
  };
  setChecked('#set-startup', s.startWithWindows);
  setChecked('#set-mount-launch', s.mountOnLaunch);
  setChecked('#set-confirm', s.confirmBeforeUnmount);
  setChecked('#set-tray', s.showTray);
  setChecked('#set-lowbw', s.lowBandwidth);
  const age = $('#set-cache-age');
  if (age) age.value = String(s.cacheMaxAge || '72h');
  const idle = $('#set-idle');
  if (idle) idle.value = String(Number(s.idleUnmountMinutes) || 0);
  $$('#accent-swatches .swatch').forEach((b) => b.classList.toggle('active', (s.accent || 'aurora') === b.dataset.accentValue));
  const cache = $('#set-cache');
  if (cache) {
    cache.value = String(s.defaultCacheSizeGb || 20);
    $('#set-cache-out').textContent = `${s.defaultCacheSizeGb || 20} GB`;
  }
  const bw = $('#set-bwlimit');
  if (bw && document.activeElement !== bw) bw.value = s.bandwidthLimit || '';
  const flags = $('#set-flags');
  if (flags && document.activeElement !== flags) flags.value = s.defaultExtraFlags || '';
  $('#about-version').textContent = state.app.version || '1.0.0';
}

function renderSetup() {
  const overlay = $('#setup');
  const setup = state.setup;
  overlay.classList.toggle('hidden', !setup.active);
  if (!setup.active) return;
  $('#setup-fill').style.width = `${Math.max(4, setup.percent || 0)}%`;
  $('#setup-label').textContent = setup.label || 'Working…';
  if (setup.error) {
    $('#setup-hint').textContent = setup.error;
    $('#setup-label').textContent = 'Setup could not finish';
  }
}

/* ------------------------------------------------------------------- routing */

const TITLES = {
  dashboard: ['Dashboard', 'Every cloud account, one Explorer window away.'],
  drives: ['Drives', 'All connected accounts, side by side.'],
  activity: ['Activity', 'Live transfers and the engine event log.'],
  settings: ['Settings', 'Tune the engine, startup and appearance.'],
};

function setRoute(route) {
  state.route = route;
  document.documentElement.dataset.route = route;
  $$('#nav .nav-item').forEach((item) => item.classList.toggle('active', item.dataset.route === route));
  $$('.view').forEach((view) => view.classList.add('hidden'));
  $(`#view-${route}`)?.classList.remove('hidden');
  const [title, subtitle] = TITLES[route] || TITLES.dashboard;
  $('#view-title').textContent = title;
  $('#view-subtitle').textContent = subtitle;
  if (route === 'activity') refreshActivity();
}

function openModal(html, { title, subtitle, steps = [], foot = '' }) {
  $('#modal-title').textContent = title;
  $('#modal-subtitle').textContent = subtitle || '';
  const stepsEl = $('#modal-steps');
  stepsEl.innerHTML = steps.map((s, i) => `<span class="step ${s.state}" data-step="${i + 1}">${esc(s.label)}</span>`).join('');
  stepsEl.classList.toggle('hidden', !steps.length);
  $('#modal-body').innerHTML = html;
  $('#modal-foot').innerHTML = foot;
  $('#modal-root').classList.remove('hidden');
}

function closeModal() {
  $('#modal-root').classList.add('hidden');
  state.wizard = null;
  state.editing = null;
}

/* -------------------------------------------------------------- add-drive flow */

function startWizard() {
  state.wizard = {
    step: 1,
    providerId: null,
    fields: {},
    showAdvanced: false,
    search: '',
    category: 'All',
    oauth: { state: 'idle', message: '', token: null },
    cookie: { state: 'idle', message: '', value: null },
    name: '',
    letter: state.letters?.[0] || '',
    cacheSizeGb: state.settings.defaultCacheSizeGb || 20,
    readOnly: false,
    startOnLaunch: true,
    mountNow: true,
    busy: false,
    error: null,
  };
  renderWizard();
}

function wizardSteps() {
  const step = state.wizard.step;
  const labels = ['Provider', 'Sign in', 'Options'];
  return labels.map((label, i) => ({
    label,
    state: i + 1 < step ? 'done' : i + 1 === step ? 'active' : '',
  }));
}

function renderWizard() {
  const wizard = state.wizard;
  if (!wizard) return;
  const body = wizard.step === 1 ? providerStepHtml() : wizard.step === 2 ? detailsStepHtml() : optionsStepHtml();
  const provider = providerById(wizard.providerId);
  const canContinue = wizard.step !== 1 || Boolean(wizard.providerId);
  const foot = `
    <div>${wizard.step > 1 ? '<button class="btn ghost" data-wizard="back">Back</button>' : ''}</div>
    <div style="display:flex;gap:8px;align-items:center">
      ${wizard.error ? `<small style="color:var(--bad)">${esc(wizard.error)}</small>` : ''}
      ${wizard.step < 3
        ? `<button class="btn primary" data-wizard="next" ${canContinue ? '' : 'disabled'}>Continue</button>`
        : `<button class="btn primary" data-wizard="connect" ${wizard.busy ? 'disabled' : ''}>${wizard.busy ? 'Connecting…' : 'Connect drive'}</button>`}
    </div>`;
  openModal(body, {
    title: 'Add a drive',
    subtitle: provider ? `${provider.name} — ${provider.blurb}` : 'Pick a provider to connect',
    steps: wizardSteps(),
    foot,
  });
}

function providerStepHtml() {
  const wizard = state.wizard;
  const { categories, providers } = state.providers;
  const search = wizard.search.toLowerCase();
  const filtered = providers.filter((p) => {
    const matchesCategory = wizard.category === 'All' || p.category === wizard.category;
    const matchesSearch = !search || `${p.name} ${p.blurb} ${p.category}`.toLowerCase().includes(search);
    return matchesCategory && matchesSearch;
  });
  return `
    <div class="provider-search">
      <input class="input" id="provider-search" placeholder="Search 30+ providers — Drive, TeraBox, S3, WebDAV…" value="${esc(wizard.search)}" />
    </div>
    <div class="provider-cats">
      ${['All', ...categories].map((c) => `<button class="chip ${wizard.category === c ? 'active' : ''}" data-category="${esc(c)}">${esc(c)}</button>`).join('')}
    </div>
    <div class="provider-grid">
      ${filtered
        .map(
          (p) => `<button class="provider-card ${wizard.providerId === p.id ? 'selected' : ''}" data-provider="${p.id}" style="--glyph-color:${esc(p.color)}">
            <span class="glyph"><svg><use href="#${iconFor(p.glyph)}"/></svg></span>
            <span><strong>${esc(p.name)}</strong><small>${esc(p.category)}${p.engine === 'extra' ? ' · extra pack' : ''}</small></span>
          </button>`,
        )
        .join('')}
    </div>`;
}

function fieldHtml(field, value, prefix = 'field') {
  const id = `${prefix}-${field.key}`;
  const v = value === undefined || value === null ? field.default ?? '' : value;
  if (field.type === 'checkbox') {
    return `<div class="field check full" style="grid-column:1/-1">
      <input type="checkbox" id="${id}" data-field="${field.key}" ${v ? 'checked' : ''} />
      <label for="${id}">${esc(field.label)}</label>
    </div>`;
  }
  if (field.type === 'select') {
    return `<div class="field ${field.key === 'url' ? 'full' : ''}">
      <label for="${id}">${esc(field.label)}</label>
      <select class="select" id="${id}" data-field="${field.key}">
        ${field.options.map(([val, label]) => `<option value="${esc(val)}" ${String(v) === String(val) ? 'selected' : ''}>${esc(label)}</option>`).join('')}
      </select>
      ${field.help ? `<span class="help">${esc(field.help)}</span>` : ''}
    </div>`;
  }
  const wide = ['url', 'root', 'cookie', 'host', 'endpoint', 'service_account_file'].includes(field.key) ? 'full' : '';
  return `<div class="field ${wide}">
    <label for="${id}">${esc(field.label)}${field.required ? ' *' : ''}</label>
    <input class="input" id="${id}" data-field="${field.key}" type="${field.type === 'password' ? 'password' : field.type === 'number' ? 'number' : 'text'}"
      value="${esc(v)}" placeholder="${esc(field.placeholder || '')}" autocomplete="off" spellcheck="false" />
    ${field.help ? `<span class="help">${esc(field.help)}</span>` : ''}
  </div>`;
}

function detailsStepHtml() {
  const wizard = state.wizard;
  const provider = providerById(wizard.providerId);
  if (!provider) return '<p class="muted">Pick a provider first.</p>';
  const basic = provider.fields.filter((f) => !f.advanced);
  const advanced = provider.fields.filter((f) => f.advanced);
  const authBox =
    provider.auth === 'oauth'
      ? `<div class="oauth-box">
          <span class="oauth-icon">${wizard.oauth.state === 'waiting' ? '<svg class="spin"><use href="#i-loader"/></svg>' : wizard.oauth.state === 'done' ? '<svg><use href="#i-check"/></svg>' : '<svg><use href="#i-key"/></svg>'}</span>
          <div style="flex:1">
            <strong>${wizard.oauth.state === 'done' ? 'Signed in' : 'Sign in with your browser'}</strong>
            <small>FreeDrive opens the official ${esc(provider.name)} page. Your password never enters this app.</small>
            <div class="status-line">${esc(wizard.oauth.message || 'No browser window open yet.')}</div>
          </div>
          <div style="display:flex;flex-direction:column;gap:6px">
            <button class="btn ${wizard.oauth.state === 'done' ? 'ghost' : 'primary'}" data-wizard="oauth" ${wizard.oauth.state === 'waiting' && !wizard.oauth.url ? 'disabled' : ''}>
              ${wizard.oauth.state === 'done' ? 'Sign in again' : wizard.oauth.url ? 'Reopen window' : 'Open sign-in'}
            </button>
            ${wizard.oauth.url ? `<button class="btn small ghost" data-wizard="oauth-link">Copy link</button>` : ''}
          </div>
        </div>`
      : provider.auth === 'cookie'
        ? `<div class="oauth-box">
            <span class="oauth-icon">${wizard.cookie.state === 'waiting' ? '<svg class="spin"><use href="#i-loader"/></svg>' : wizard.cookie.state === 'done' ? '<svg><use href="#i-check"/></svg>' : '<svg><use href="#i-key"/></svg>'}</span>
            <div style="flex:1">
              <strong>${wizard.cookie.state === 'done' ? 'Session captured' : 'Sign in once in a real browser'}</strong>
              <small>A separate browser window opens. Log in to ${esc(provider.name)} and FreeDrive grabs the session cookie automatically.</small>
              <div class="status-line">${esc(wizard.cookie.message || 'No sign-in window open yet.')}</div>
            </div>
            <button class="btn ${wizard.cookie.state === 'done' ? 'ghost' : 'primary'}" data-wizard="cookie" ${wizard.cookie.state === 'waiting' ? 'disabled' : ''}>
              ${wizard.cookie.state === 'done' ? 'Sign in again' : 'Open sign-in'}
            </button>
          </div>`
        : '';

  return `
    ${authBox}
    ${provider.engine === 'extra' && !state.engine.extraPackInstalled
      ? `<div class="drive-error" style="margin-top:12px">This provider needs the Extra Engines pack. Install it from Settings → Engine before connecting — or continue and FreeDrive will remind you.</div>`
      : ''}
    <div class="form-grid" style="margin-top:${authBox ? '16px' : '4px'}">
      ${basic.map((f) => fieldHtml(f, wizard.fields[f.key])).join('')}
    </div>
    ${advanced.length
      ? `<div class="advanced-toggle"><button class="link" data-wizard="advanced">${wizard.showAdvanced ? 'Hide' : 'Show'} advanced options</button></div>
         <div class="form-grid" style="margin-top:10px;${wizard.showAdvanced ? '' : 'display:none'}">
           ${advanced.map((f) => fieldHtml(f, wizard.fields[f.key])).join('')}
         </div>`
      : ''}`;
}

function optionsStepHtml() {
  const wizard = state.wizard;
  const provider = providerById(wizard.providerId);
  const letters = state.letters || [];
  return `
    <div class="form-grid">
      <div class="field">
        <label for="opt-name">Drive name</label>
        <input class="input" id="opt-name" data-opt="name" value="${esc(wizard.name || provider?.name || '')}" placeholder="Work Drive" />
      </div>
      <div class="field">
        <label for="opt-letter">Drive letter</label>
        <select class="select" id="opt-letter" data-opt="letter">
          <option value="">Choose later</option>
          ${letters.map((l) => `<option value="${l}" ${wizard.letter === l ? 'selected' : ''}>${l}:</option>`).join('')}
          ${wizard.letter && !letters.includes(wizard.letter) ? `<option value="${esc(wizard.letter)}" selected>${esc(wizard.letter)}:</option>` : ''}
        </select>
      </div>
      <div class="field">
        <label for="opt-cache">Cache limit</label>
        <input class="input" id="opt-cache" data-opt="cacheSizeGb" type="number" min="1" max="4096" value="${wizard.cacheSizeGb}" />
        <span class="help">Recent files stay on disk for faster reads. 20 GB is a good start.</span>
      </div>
      <div class="field">
        <label for="opt-flags">Extra engine flags</label>
        <input class="input" id="opt-flags" data-opt="extraFlags" value="${esc(wizard.extraFlags || '')}" placeholder="optional" />
      </div>
      <div class="field check"><input type="checkbox" id="opt-ro" data-opt="readOnly" ${wizard.readOnly ? 'checked' : ''} /><label for="opt-ro">Read-only (block uploads)</label></div>
      <div class="field check"><input type="checkbox" id="opt-auto" data-opt="startOnLaunch" ${wizard.startOnLaunch ? 'checked' : ''} /><label for="opt-auto">Mount at startup</label></div>
      <div class="field check full"><input type="checkbox" id="opt-now" data-opt="mountNow" ${wizard.mountNow ? 'checked' : ''} /><label for="opt-now">Mount right after connecting</label></div>
    </div>`;
}

async function wizardNext() {
  const wizard = state.wizard;
  wizard.error = null;
  if (wizard.step === 1) {
    if (!wizard.providerId) return;
    const provider = providerById(wizard.providerId);
    wizard.step = 2;
    if (!wizard.name) wizard.name = provider.name;
    renderWizard();
    return;
  }
  if (wizard.step === 2) {
    const provider = providerById(wizard.providerId);
    const missing = provider.fields.filter((f) => f.required && !String(wizard.fields[f.key] || '').trim());
    if (provider.auth === 'oauth' && wizard.oauth.state !== 'done') missing.push({ label: 'Browser sign-in' });
    if (provider.auth === 'cookie' && !wizard.cookie.value) missing.push({ label: 'Browser sign-in' });
    if (missing.length) {
      wizard.error = `Still needed: ${missing.map((m) => m.label).join(', ')}`;
      renderWizard();
      return;
    }
    wizard.step = 3;
    renderWizard();
    return;
  }
  await connectDrive();
}

async function connectDrive() {
  const wizard = state.wizard;
  const provider = providerById(wizard.providerId);
  wizard.busy = true;
  wizard.error = null;
  renderWizard();
  try {
    const payload = {
      providerId: provider.id,
      name: wizard.name || provider.name,
      letter: wizard.letter,
      cacheSizeGb: Number(wizard.cacheSizeGb) || 20,
      readOnly: wizard.readOnly,
      startOnLaunch: wizard.startOnLaunch,
      mountNow: wizard.mountNow,
      extraFlags: wizard.extraFlags || '',
      fields: { ...wizard.fields },
      token: wizard.oauth.token || null,
    };
    if (provider.auth === 'cookie' && wizard.cookie.value && !payload.fields.cookie) {
      payload.fields.cookie = wizard.cookie.value;
    }
    const result = await api('POST', '/api/drives', payload);
    closeModal();
    await refresh();
    toast('ok', 'Drive connected', `${result.drive.name} is ready${result.drive.letter ? ` on ${result.drive.letter}:` : ''}.`);
    if (result.drive.runtime?.state === 'error') toast('error', 'Mounted with a problem', result.drive.runtime.error);
  } catch (error) {
    wizard.busy = false;
    wizard.error = error.message;
    renderWizard();
    if (error.code === 'EXTRA_ENGINE_REQUIRED' || error.code === 'ENGINE_MISSING') {
      toast('error', 'Engine missing', error.message);
    }
  }
}

/* --------------------------------------------------------------- drive editing */

function openDriveSettings(id) {
  const drive = state.drives.map(mergeRuntime).find((d) => d.id === id);
  if (!drive) return;
  state.editing = { id, drive };
  const letters = state.letters || [];
  const html = `
    <div class="form-grid">
      <div class="field"><label>Drive name</label><input class="input" data-edit="name" value="${esc(drive.name)}" /></div>
      <div class="field"><label>Drive letter</label>
        <select class="select" data-edit="letter">
          ${letters.map((l) => `<option value="${l}" ${drive.letter === l ? 'selected' : ''}>${l}:</option>`).join('')}
          ${drive.letter && !letters.includes(drive.letter) ? `<option value="${esc(drive.letter)}" selected>${esc(drive.letter)}:</option>` : ''}
        </select>
      </div>
      <div class="field"><label>Cache limit (GB)</label><input class="input" type="number" min="1" max="4096" data-edit="cacheSizeGb" value="${drive.cacheSizeGb || 20}" /></div>
      <div class="field"><label>Extra flags</label><input class="input" data-edit="extraFlags" value="${esc(drive.extraFlags || '')}" placeholder="optional" /></div>
      <div class="field check"><input type="checkbox" data-edit="readOnly" ${drive.readOnly ? 'checked' : ''} id="edit-ro" /><label for="edit-ro">Read-only</label></div>
      <div class="field check"><input type="checkbox" data-edit="startOnLaunch" ${drive.startOnLaunch ? 'checked' : ''} id="edit-auto" /><label for="edit-auto">Mount at startup</label></div>
      <div class="field full">
        <label>Connection</label>
        <span class="help">Provider: ${esc(drive.provider.name)} · engine: ${esc(drive.engine)} · remote <code>${esc(drive.remote)}</code></span>
      </div>
      <div class="field full">
        <label>Account</label>
        <span class="help">${
          drive.user && (drive.user.email || drive.user.name)
            ? `${esc(drive.user.email || drive.user.name)}${drive.user.plan ? ` · ${esc(drive.user.plan)}` : ''}<br/>`
            : ''
        }${drive.runtime.state === 'mounted' ? `Cached on disk: ${fmtBytes(drive.runtime.cache?.bytes || 0)}` : 'Mount the drive to see cached data'}</span>
      </div>
      <div class="field full row-actions" style="display:flex;gap:8px;flex-wrap:wrap">
        <button class="btn ghost small" data-action="refresh-user" data-id="${drive.id}"><svg><use href="#i-key"/></svg>Refresh account info</button>
        <button class="btn ghost small" data-action="clear-cache" data-id="${drive.id}" ${drive.runtime.state === 'mounted' ? 'disabled title="Unmount the drive first"' : ''}><svg><use href="#i-bucket"/></svg>Clear cached data</button>
      </div>
    </div>`;
  const foot = `
    <button class="btn danger small" data-action="delete" data-id="${drive.id}"><svg><use href="#i-trash"/></svg>Remove drive</button>
    <div style="display:flex;gap:8px">
      <button class="btn ghost" data-close="1">Cancel</button>
      <button class="btn primary" data-action="save-settings" data-id="${drive.id}">Save</button>
    </div>`;
  openModal(html, { title: `Settings — ${drive.name}`, subtitle: 'Mount point, cache and startup behaviour', steps: [], foot });
}

async function saveDriveSettings(id) {
  const editing = state.editing;
  if (!editing) return;
  const body = {
    name: $('[data-edit="name"]').value,
    letter: $('[data-edit="letter"]').value,
    cacheSizeGb: Number($('[data-edit="cacheSizeGb"]').value),
    extraFlags: $('[data-edit="extraFlags"]').value,
    readOnly: $('[data-edit="readOnly"]').checked,
    startOnLaunch: $('[data-edit="startOnLaunch"]').checked,
  };
  try {
    await api('PATCH', `/api/drives/${id}`, body);
    closeModal();
    await refresh();
    toast('ok', 'Saved', 'Drive settings updated. Re-mount to apply cache changes.');
  } catch (error) {
    toast('error', 'Could not save', error.message);
  }
}

/* ------------------------------------------------------------------ operations */

async function withBusy(button, fn) {
  if (button) button.disabled = true;
  try {
    return await fn();
  } finally {
    if (button) button.disabled = false;
  }
}

async function mountDrive(id, button) {
  await withBusy(button, async () => {
    try {
      await api('POST', `/api/drives/${id}/mount`);
      toast('ok', 'Mounting', 'Windows will show this drive in a moment.');
    } catch (error) {
      toast('error', 'Could not mount', error.message);
      if (error.code === 'WINFSP_MISSING') $('#banner-winfsp').classList.remove('hidden');
      if (error.code === 'EXTRA_ENGINE_REQUIRED') toast('error', 'Extra Engines pack needed', 'Open Settings → Engine and install it.');
    }
    await refresh();
  });
}

async function unmountDrive(id, button) {
  const drive = state.drives.find((d) => d.id === id);
  if (state.settings.confirmBeforeUnmount && drive && !window.confirm(`Unmount ${drive.name}?`)) return;
  await withBusy(button, async () => {
    try {
      await api('POST', `/api/drives/${id}/unmount`);
      toast('ok', 'Unmounted', 'Pending uploads were finished first.');
    } catch (error) {
      toast('error', 'Could not unmount', error.message);
    }
    await refresh();
  });
}

async function testDrive(id, button) {
  await withBusy(button, async () => {
    try {
      const result = await api('POST', `/api/drives/${id}/test`);
      if (result.probe.ok) toast('ok', 'Connection OK', `Listed ${result.probe.entries ?? 0} items in ${result.probe.ms} ms.`);
      else toast('error', 'Connection failed', result.probe.error);
      await refresh();
    } catch (error) {
      toast('error', 'Test failed', error.message);
    }
  });
}

async function removeDrive(id) {
  const drive = state.drives.find((d) => d.id === id);
  if (!drive) return;
  if (!window.confirm(`Remove “${drive.name}”? The account itself is untouched.`)) return;
  try {
    await api('DELETE', `/api/drives/${id}`);
    closeModal();
    await refresh();
    toast('ok', 'Drive removed', 'Nothing was deleted from your cloud account.');
  } catch (error) {
    toast('error', 'Could not remove', error.message);
  }
}

/* ------------------------------------------------------------------ listeners */

function bindGlobalEvents() {
  $$('#nav .nav-item').forEach((item) =>
    item.addEventListener('click', () => setRoute(item.dataset.route)),
  );
  $('#btn-refresh-state').addEventListener('click', () => refresh({ quiet: false }));
  $('#btn-add-drive').addEventListener('click', startWizard);
  $('#btn-add-drive-empty').addEventListener('click', startWizard);

  $('#btn-mount-all').addEventListener('click', async (event) => {
    const button = event.currentTarget;
    await withBusy(button, async () => {
      try {
        const result = await api('POST', '/api/mount-all');
        const failed = result.results.filter((r) => !r.ok);
        toast(
          failed.length ? 'error' : 'ok',
          failed.length ? `${failed.length} drive(s) failed` : 'All drives mounted',
          failed.length ? failed[0].error : 'They are now visible in File Explorer.',
        );
      } catch (error) {
        toast('error', 'Mount all failed', error.message);
      }
      await refresh();
    });
  });

  $('#btn-unmount-all').addEventListener('click', async (event) => {
    const button = event.currentTarget;
    await withBusy(button, async () => {
      try {
        await api('POST', '/api/unmount-all');
        toast('ok', 'All drives unmounted', 'Uploads were flushed before disconnecting.');
      } catch (error) {
        toast('error', 'Unmount all failed', error.message);
      }
      await refresh();
    });
  });

  $('#btn-install-winfsp').addEventListener('click', async () => {
    $('#winfsp-progress').classList.remove('hidden');
    try {
      await api('POST', '/api/winfsp/install');
      toast('ok', 'WinFsp setup started', 'Approve the Windows administrator prompt.');
    } catch (error) {
      toast('error', 'WinFsp setup failed', error.message);
    }
  });

  $('#btn-download-winfsp').addEventListener('click', async () => {
    try {
      await api('POST', '/api/winfsp/download');
      toast('ok', 'Opened winfsp.dev', 'Download and install WinFsp, then press Install driver again.');
    } catch (error) {
      toast('error', 'Could not open the page', error.message);
    }
  });

  $('#btn-extra-engine').addEventListener('click', async () => {
    $('#engine-progress').classList.remove('hidden');
    try {
      await api('POST', '/api/engine/extra');
      toast('ok', 'Downloading engines', 'This unlocks TeraBox, SMB, PikPak and more.');
    } catch (error) {
      toast('error', 'Engine install failed', error.message);
    }
  });

  $('#chip-all').addEventListener('click', () => setFilter('all'));
  $('#chip-mounted').addEventListener('click', () => setFilter('mounted'));
  $('#chip-offline').addEventListener('click', () => setFilter('offline'));

  $('#theme-segmented').addEventListener('click', async (event) => {
    const button = event.target.closest('button[data-theme-value]');
    if (!button) return;
    await api('POST', '/api/settings', { theme: button.dataset.themeValue });
    state.settings.theme = button.dataset.themeValue;
    applyTheme();
  });

  const saveSetting = (key, value) => api('POST', '/api/settings', { [key]: value }).catch((error) => toast('error', 'Could not save', error.message));
  $('#set-startup').addEventListener('change', (e) => saveSetting('startWithWindows', e.target.checked));
  $('#set-mount-launch').addEventListener('change', (e) => saveSetting('mountOnLaunch', e.target.checked));
  $('#set-confirm').addEventListener('change', (e) => saveSetting('confirmBeforeUnmount', e.target.checked));
  $('#set-cache').addEventListener('input', (e) => {
    $('#set-cache-out').textContent = `${e.target.value} GB`;
  });
  $('#set-cache').addEventListener('change', (e) => saveSetting('defaultCacheSizeGb', Number(e.target.value)));
  $('#set-bwlimit').addEventListener('change', (e) => saveSetting('bandwidthLimit', e.target.value.trim()));
  $('#set-flags').addEventListener('change', (e) => saveSetting('defaultExtraFlags', e.target.value.trim()));
  $('#set-tray').addEventListener('change', (e) => saveSetting('showTray', e.target.checked));
  $('#set-lowbw').addEventListener('change', (e) => {
    state.settings.lowBandwidth = e.target.checked;
    saveSetting('lowBandwidth', e.target.checked);
    toast('ok', e.target.checked ? 'Low-bandwidth mode on' : 'Low-bandwidth mode off', 'Apply to running drives to take effect.');
  });
  $('#set-cache-age').addEventListener('change', (e) => {
    state.settings.cacheMaxAge = e.target.value;
    saveSetting('cacheMaxAge', e.target.value);
  });
  $('#set-idle').addEventListener('change', (e) => {
    state.settings.idleUnmountMinutes = Number(e.target.value);
    saveSetting('idleUnmountMinutes', Number(e.target.value));
  });
  $('#btn-apply-flags').addEventListener('click', async (event) => {
    const button = event.currentTarget;
    if (!window.confirm('Restart every mounted drive? Open Explorer windows will briefly disconnect.')) return;
    await withBusy(button, async () => {
      try {
        await api('POST', '/api/mounts/restart');
        toast('ok', 'Drives restarted', 'New cache and bandwidth settings are live.');
      } catch (error) {
        toast('error', 'Restart failed', error.message);
      }
      await refresh();
    });
  });

  $('#accent-swatches').addEventListener('click', async (event) => {
    const button = event.target.closest('button[data-accent-value]');
    if (!button) return;
    state.settings.accent = button.dataset.accentValue;
    applyTheme();
    renderSettings();
    await api('POST', '/api/settings', { accent: button.dataset.accentValue }).catch((error) =>
      toast('error', 'Could not save', error.message),
    );
  });

  $('#btn-refresh-users').addEventListener('click', async (event) => {
    const button = event.currentTarget;
    await withBusy(button, async () => {
      try {
        await api('POST', '/api/userinfo/refresh');
        toast('ok', 'Account details refreshed', 'Each signed-in account was queried again.');
      } catch (error) {
        toast('error', 'Refresh failed', error.message);
      }
      await refresh();
    });
  });

  $('#btn-reveal-install').addEventListener('click', () => api('POST', '/api/reveal', { target: 'install' }).catch(() => {}));
  $('#btn-reveal-logs').addEventListener('click', () => api('POST', '/api/reveal', { target: 'logs' }).catch(() => {}));
  $('#btn-open-config').addEventListener('click', () => api('POST', '/api/reveal', { target: 'data' }).catch(() => {}));
  $('#btn-restart').addEventListener('click', async () => {
    await api('POST', '/api/restart').catch(() => {});
    document.body.innerHTML = '<div style="display:grid;place-items:center;height:100vh;font-family:var(--font);color:#a3aecb">Restarting FreeDrive…</div>';
  });
  $('#btn-quit').addEventListener('click', async () => {
    if (!window.confirm('Quit FreeDrive? Mounted drives will be disconnected.')) return;
    await api('POST', '/api/quit').catch(() => {});
    document.body.innerHTML = '<div style="display:grid;place-items:center;height:100vh;font-family:var(--font);color:#a3aecb">FreeDrive has quit. You can close this window.</div>';
  });
  $('#btn-uninstall').addEventListener('click', async () => {
    if (!window.confirm('Uninstall FreeDrive? Your cloud files are not touched.')) return;
    await api('POST', '/api/uninstall', { purge: false }).catch(() => {});
    document.body.innerHTML = '<div style="display:grid;place-items:center;height:100vh;font-family:var(--font);color:#a3aecb">FreeDrive has been removed.</div>';
  });
  $('#btn-clear-log').addEventListener('click', async () => {
    state.logs = [];
    renderActivity();
  });

  // Delegated card/table actions
  document.addEventListener('click', (event) => {
    const action = event.target.closest('[data-action]');
    if (action) {
      const id = action.dataset.id;
      const name = action.dataset.action;
      if (name === 'mount') return mountDrive(id, action);
      if (name === 'unmount') return unmountDrive(id, action);
      if (name === 'test') return testDrive(id, action);
      if (name === 'open') {
        api('POST', `/api/drives/${id}/open`).catch((error) => toast('error', 'Could not open', error.message));
        return undefined;
      }
      if (name === 'edit') return openDriveSettings(id);
      if (name === 'delete') return removeDrive(id);
      if (name === 'save-settings') return saveDriveSettings(id);
      if (name === 'refresh-user') {
        if (!action.dataset.busy) {
          action.dataset.busy = '1';
          api('POST', `/api/drives/${id}/userinfo`)
            .then(async () => {
              await refresh();
              openDriveSettings(id);
              toast('ok', 'Account updated', 'FreeDrive asked the provider who is signed in.');
            })
            .catch((error) => toast('error', 'Could not read account', error.message))
            .finally(() => delete action.dataset.busy);
        }
        return undefined;
      }
      if (name === 'clear-cache') {
        if (!window.confirm('Delete cached copies for this drive? Cloud files are untouched; open files may reload.')) return undefined;
        return api('POST', `/api/drives/${id}/cache/clear`)
          .then((result) => {
            toast('ok', 'Cache cleared', `${fmtBytes(result?.freed || 0)} freed.`);
            return refresh();
          })
          .catch((error) => toast('error', 'Could not clear cache', error.message));
      }
    }
    if (event.target.closest('[data-close]')) {
      closeModal();
      return;
    }
    const wizardAction = event.target.closest('[data-wizard]');
    if (wizardAction) {
      const kind = wizardAction.dataset.wizard;
      if (kind === 'next') wizardNext();
      if (kind === 'back') {
        state.wizard.step = Math.max(1, state.wizard.step - 1);
        state.wizard.error = null;
        renderWizard();
      }
      if (kind === 'connect') connectDrive();
      if (kind === 'advanced') {
        state.wizard.showAdvanced = !state.wizard.showAdvanced;
        renderWizard();
      }
      if (kind === 'oauth') {
        if (state.wizard?.oauth?.url && state.wizard.oauth.state !== 'done') {
          api('POST', '/api/signin/open', { url: state.wizard.oauth.url })
            .then(() => toast('ok', 'Sign-in window reopened', 'Finish signing in and come back here.'))
            .catch((error) => toast('error', 'Could not open the window', error.message));
          return;
        }
        startOAuthFlow();
      }
      if (kind === 'oauth-link') {
        const url = state.wizard?.oauth?.url || '';
        if (!url) return;
        if (navigator.clipboard?.writeText) {
          navigator.clipboard.writeText(url).then(
            () => toast('ok', 'Link copied', 'Paste it into any browser to finish signing in.'),
            () => toast('error', 'Could not copy', 'Select the link from the status line instead.'),
          );
        }
        return;
      }
      if (kind === 'cookie') startCookieFlow();
      return;
    }
    const providerCard = event.target.closest('[data-provider]');
    if (providerCard) {
      state.wizard.providerId = providerCard.dataset.provider;
      state.wizard.fields = {};
      state.wizard.oauth = { state: 'idle', message: '', token: null, url: null };
      state.wizard.cookie = { state: 'idle', message: '', value: null };
      renderWizard();
      return;
    }
    const category = event.target.closest('[data-category]');
    if (category) {
      state.wizard.category = category.dataset.category;
      renderWizard();
    }
  });

  // Live input capture inside the wizard
  document.addEventListener('input', (event) => {
    const target = event.target;
    if (target.id === 'provider-search' && state.wizard) {
      state.wizard.search = target.value;
      const html = providerStepHtml();
      $('#modal-body').innerHTML = html;
      const input = $('#provider-search');
      input.focus();
      input.setSelectionRange(input.value.length, input.value.length);
      return;
    }
    if (target.dataset.field && state.wizard) {
      state.wizard.fields[target.dataset.field] = target.type === 'checkbox' ? target.checked : target.value;
    }
    if (target.dataset.opt && state.wizard) {
      const key = target.dataset.opt;
      state.wizard[key] = target.type === 'checkbox' ? target.checked : target.value;
    }
  });

  document.addEventListener('change', (event) => {
    const target = event.target;
    if (target.dataset.field && state.wizard) {
      state.wizard.fields[target.dataset.field] = target.type === 'checkbox' ? target.checked : target.value;
    }
    if (target.dataset.opt && state.wizard) {
      const key = target.dataset.opt;
      state.wizard[key] = target.type === 'checkbox' ? target.checked : target.value;
    }
  });

  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') closeModal();
    if (event.ctrlKey && event.key.toLowerCase() === 'n') {
      event.preventDefault();
      startWizard();
    }
    if (event.key === 'Enter' && state.wizard && $('#modal-root').classList.contains('hidden') === false) {
      if (event.target.tagName === 'INPUT') wizardNext();
    }
  });
}

function bindDragReorder() {
  const grid = $('#drive-grid');
  if (!grid || grid.dataset.dragBound) return;
  grid.dataset.dragBound = '1';
  let dragging = null;

  grid.addEventListener('dragstart', (event) => {
    const card = event.target.closest('.drive-card');
    if (!card) return;
    dragging = card.dataset.id;
    card.classList.add('dragging');
    event.dataTransfer.effectAllowed = 'move';
    try { event.dataTransfer.setData('text/plain', dragging); } catch { /* ignore */ }
  });

  grid.addEventListener('dragover', (event) => {
    const card = event.target.closest('.drive-card');
    if (!card || !dragging || card.dataset.id === dragging) return;
    event.preventDefault();
    $$('.drive-card.drop-target', grid).forEach((c) => c !== card && c.classList.remove('drop-target'));
    card.classList.add('drop-target');
  });

  grid.addEventListener('dragleave', (event) => {
    const card = event.target.closest('.drive-card');
    if (card) card.classList.remove('drop-target');
  });

  grid.addEventListener('dragend', () => {
    dragging = null;
    $$('.drive-card', grid).forEach((c) => c.classList.remove('dragging', 'drop-target'));
  });

  grid.addEventListener('drop', async (event) => {
    const card = event.target.closest('.drive-card');
    if (!card || !dragging || card.dataset.id === dragging) return;
    event.preventDefault();
    const order = state.drives.map((d) => d.id).filter((id) => id !== dragging);
    const targetIndex = order.indexOf(card.dataset.id);
    order.splice(targetIndex < 0 ? order.length : targetIndex, 0, dragging);
    // optimistic reorder so the grid does not flicker back
    state.drives = order.map((id) => state.drives.find((d) => d.id === id)).filter(Boolean);
    dragging = null;
    $$('.drive-card', grid).forEach((c) => c.classList.remove('dragging', 'drop-target'));
    renderAll();
    try {
      await api('POST', '/api/drives/reorder', { order });
      toast('ok', 'Drive order saved', 'The new order is used everywhere, including the mount-all list.');
    } catch (error) {
      toast('error', 'Could not save order', error.message);
      await refresh();
    }
  });
}

function setFilter(filter) {
  state.filter = filter;
  $$('.section-tools .chip').forEach((chip) => chip.classList.toggle('active', chip.id === `chip-${filter}`));
  renderDriveGrid(state.drives.map(mergeRuntime));
}

async function startOAuthFlow() {
  const wizard = state.wizard;
  const provider = providerById(wizard.providerId);
  wizard.oauth = { state: 'waiting', message: 'Waiting for the browser…', token: null, url: null };
  renderWizard();
  try {
    await api('POST', '/api/oauth/start', {
      providerId: provider.id,
      clientId: wizard.fields.client_id || undefined,
      clientSecret: wizard.fields.client_secret || undefined,
    });
  } catch (error) {
    wizard.oauth = { state: 'error', message: error.message, token: null };
    renderWizard();
  }
}

async function startCookieFlow() {
  const wizard = state.wizard;
  const provider = providerById(wizard.providerId);
  wizard.cookie = { state: 'waiting', message: 'Sign in inside the browser window…', value: null };
  renderWizard();
  try {
    await api('POST', '/api/cookie/start', { providerId: provider.id });
  } catch (error) {
    wizard.cookie = { state: 'error', message: error.message, value: null };
    renderWizard();
  }
}

/* ------------------------------------------------------------------- SSE feed */

function connectEvents() {
  try {
    const source = new EventSource(`/api/events?t=${TOKEN}`);
    source.onmessage = (message) => {
      let event;
      try {
        event = JSON.parse(message.data);
      } catch {
        return;
      }
      handleEvent(event);
    };
    source.onerror = () => {
      source.close();
      setTimeout(connectEvents, 3000);
    };
  } catch { /* ignore */ }
}

function handleEvent(event) {
  if (event.type === 'mounts') {
    state.mounts = event.mounts;
    state.drives = state.drives.map(mergeRuntime);
    renderDriveGrid(state.drives.map(mergeRuntime));
    renderDrivesTable(state.drives.map(mergeRuntime));
    if (state.route === 'activity') refreshActivity();
    const mounted = state.drives.filter((d) => d.runtime.state === 'mounted').length;
    $('#stat-mounted').textContent = String(mounted);
  } else if (event.type === 'state-dirty') {
    refresh();
  } else if (event.type === 'progress') {
    if (event.scope === 'winfsp') {
      if (event.phase === 'error') {
        // Keep the driver error on screen: a toast disappears before anyone can read it.
        const body = $('#banner-winfsp');
        if (body) {
          body.classList.remove('hidden');
          const label = $('#winfsp-label');
          if (label) label.textContent = event.label || 'WinFsp could not be installed';
        }
      }
      $('#winfsp-progress').classList.remove('hidden');
      $('#winfsp-fill').style.width = `${event.percent || 0}%`;
      $('#winfsp-label').textContent = event.label || '';
      if (event.phase === 'done') toast('ok', 'WinFsp installed', 'You can mount drives now.');
      if (event.phase === 'error') toast('error', 'WinFsp setup failed', event.label);
    }
    if (event.scope === 'engine') {
      $('#engine-progress').classList.remove('hidden');
      $('#engine-fill').style.width = `${event.percent || 0}%`;
      $('#engine-label').textContent = event.label || '';
      if (event.phase === 'done') toast('ok', 'Extra engines ready', 'TeraBox, SMB, PikPak and more are now available.');
      if (event.phase === 'error') toast('error', 'Engine install failed', event.label);
    }
  } else if (event.type === 'winfsp') {
    state.winfsp = event.status;
    renderWinfspBanner();
    renderEngineChip();
  } else if (event.type === 'oauth' && state.wizard) {
    if (event.phase === 'url') {
      state.wizard.oauth = {
        state: 'waiting',
        message: 'A browser window opened. Finish signing in, then come back here.',
        token: null,
        url: event.url || null,
      };
      renderWizard();
    }
    if (event.phase === 'token') {
      state.wizard.oauth = { state: 'done', message: 'Signed in. Continue to the next step.', token: event.token, url: null };
      renderWizard();
    }
    if (event.phase === 'error') {
      state.wizard.oauth = { state: 'error', message: event.message, token: null, url: null };
      renderWizard();
    }
  } else if (event.type === 'cookie' && state.wizard) {
    if (event.phase === 'status') {
      state.wizard.cookie = { state: 'waiting', message: event.label || 'Waiting…', value: null };
      renderWizard();
    }
    if (event.phase === 'cookie') {
      state.wizard.cookie = { state: 'done', message: 'Session captured — you can close the browser window.', value: event.cookie };
      state.wizard.fields.cookie = event.cookie;
      renderWizard();
    }
    if (event.phase === 'error') {
      state.wizard.cookie = { state: 'error', message: event.message, value: null };
      renderWizard();
    }
  } else if (event.type === 'setup') {
    if (event.phase === 'start') {
      state.setup = { active: true, percent: 4, label: 'Preparing your drive engine…' };
    }
    if (event.phase === 'progress') {
      state.setup = { active: true, percent: event.percent || 0, label: event.label || 'Working…' };
    }
    if (event.phase === 'done') {
      state.setup = { active: true, percent: 100, label: 'FreeDrive is ready — opening the dashboard…' };
    }
    if (event.phase === 'error') {
      state.setup = { active: true, percent: 100, label: 'Setup failed', error: event.label };
    }
    renderSetup();
  } else if (event.type === 'goodbye') {
    $('#modal-root').classList.add('hidden');
  }
}

/* ----------------------------------------------------------------------- boot */

async function boot() {
  applyTheme();
  setRoute('dashboard');
  bindGlobalEvents();
  connectEvents();
  const ok = await refresh({ quiet: false });
  if (!ok) {
    toast('error', 'FreeDrive is starting', 'If this message stays, close this window and launch FreeDrive again.', 12000);
  }
  setInterval(() => refresh(), 6000);
  setInterval(() => refreshActivity(), 2500);
}

document.addEventListener('DOMContentLoaded', boot);

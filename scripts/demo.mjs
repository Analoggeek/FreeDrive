#!/usr/bin/env node
/**
 * FreeDrive UI preview server.
 *
 * Serves the real dashboard (same HTML/CSS/JS that ships inside the Windows app)
 * against a simulated backend, so the interface can be explored in any browser
 * without Windows, WinFsp or a cloud account.
 *
 *   node scripts/demo.mjs [--port 8080]
 */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const uiDir = path.join(root, 'app', 'src', 'renderer');
const portArg = process.argv.indexOf('--port');
const PORT = portArg > -1 ? Number(process.argv[portArg + 1]) : 8080;
const TOKEN = 'demo';

const HOUR = 3600_000;
const now = Date.now();

// providers.js is CommonJS — evaluate it directly to reuse the exact catalog the app ships.
const providerModule = { exports: {} };
const providerSource = fs.readFileSync(path.join(root, 'app', 'src', 'main', 'providers.js'), 'utf8');
new Function('module', 'exports', 'require', providerSource)(providerModule, providerModule.exports, () => ({}));
const catalog = providerModule.exports.listProviders();

const driveTemplates = [
  {
    id: 'demo1',
    name: 'Work Drive',
    providerId: 'gdrive',
    letter: 'G',
    user: { email: 'ananya@studio-lumen.com', name: 'Ananya Kaur', plan: 'Google One 200 GB' },
    cacheSizeGb: 40,
    state: 'mounted',
    used: 132 * 1024 ** 3,
    total: 200 * 1024 ** 3,
    since: now - 3 * HOUR,
  },
  {
    id: 'demo2',
    name: 'OneDrive — Family',
    providerId: 'onedrive',
    letter: 'H',
    user: { email: 'ananya.kaur@outlook.com', name: 'Ananya Kaur', plan: 'Microsoft 365 Family' },
    cacheSizeGb: 20,
    state: 'mounted',
    used: 62 * 1024 ** 3,
    total: 1024 * 1024 ** 3,
    since: now - 44 * 60_000,
  },
  {
    id: 'demo3',
    name: 'TeraBox 1 TB',
    providerId: 'terabox',
    letter: 'T',
    user: { email: 'freedrive.ba/terabox', name: 'sparrow-9182', plan: 'Free 1 TB' },
    cacheSizeGb: 30,
    state: 'idle',
    used: 340 * 1024 ** 3,
    total: 1024 ** 4,
  },
  {
    id: 'demo4',
    name: 'Media Vault',
    providerId: 's3',
    letter: 'M',
    user: { email: 'media-vault · ap-south-1', name: 'media-vault', plan: 'AWS S3 Standard' },
    cacheSizeGb: 100,
    state: 'mounted',
    used: 480 * 1024 ** 3,
    total: 5 * 1024 ** 4,
    since: now - 9 * HOUR,
  },
  {
    id: 'demo5',
    name: 'Home NAS',
    providerId: 'smb',
    letter: 'N',
    user: { email: 'nas\\ananya', name: 'NAS', plan: 'SMB share' },
    cacheSizeGb: 20,
    state: 'error',
    error: 'This drive needs the Extra Engines pack (SMB). Install it from Settings → Engine.',
    used: 900 * 1024 ** 3,
    total: 4 * 1024 ** 4,
  },
];

const transfersSeed = [
  { name: 'Design/FreeDrive/brand-guidelines.pdf', size: 24_500_000, bytes: 14_200_000, drive: 'demo1' },
  { name: 'Photos/2026/IMG_4821.RAW', size: 62_000_000, bytes: 18_400_000, drive: 'demo2' },
  { name: 'Archive/backup-2026-11.zip', size: 4_200_000_000, bytes: 1_100_000_000, drive: 'demo4' },
];

let tick = 0;

function driveState() {
  tick += 1;
  return driveTemplates.map((template) => {
    const provider = catalog.providers.find((p) => p.id === template.providerId);
    const mounted = template.state === 'mounted';
    const transferring = mounted
      ? transfersSeed
          .filter((t) => t.drive === template.id)
          .map((t) => {
            const bytes = Math.min(t.size, t.bytes + tick * 2_400_000 + Math.random() * 900_000);
            return {
              name: t.name,
              size: t.size,
              bytes,
              percentage: Math.round((bytes / t.size) * 100),
              speed: 4_800_000 + Math.random() * 3_200_000,
              eta: '00:00:12',
            };
          })
      : [];
    return {
      id: template.id,
      name: template.name,
      providerId: template.providerId,
      type: provider?.type || 'drive',
      engine: provider?.engine || 'base',
      remote: `fd_${template.id}`,
      letter: template.letter,
      cacheSizeGb: template.cacheSizeGb,
      readOnly: false,
      startOnLaunch: template.providerId !== 'terabox',
      extraFlags: '',
      createdAt: now - 86_400_000,
      connected: true,
      note: '',
      user: template.user || null,
      provider: {
        id: provider?.id,
        name: provider?.name,
        color: provider?.color,
        glyph: provider?.glyph,
        auth: provider?.auth,
        category: provider?.category,
      },
      runtime: {
        state: template.state,
        mountPoint: `${template.letter}:`,
        error: template.error || null,
        since: template.since || null,
        pid: mounted ? 9000 + Number(template.id.slice(-1)) : null,
        stats: {
          bytes: mounted ? 240_000_000 + tick * 1_200_000 : 0,
          speed: transferring.reduce((acc, t) => acc + t.speed, 0),
          errors: 0,
          transferring,
        },
        cache: mounted ? { bytes: 6_400_000_000 + tick * 100_000, files: 412, maxBytes: template.cacheSizeGb * 1024 ** 3 } : null,
        history: mounted ? historySeed(template.id) : [],
        sessionBytes: mounted ? 1_240_000_000 + tick * 3_000_000 : 0,
        idleForMs: mounted ? (template.id === '4' ? 42 * 60_000 : 12_000) : 0,
        lowBandwidth: false,
        quota: { used: template.used, total: template.total, free: template.total - template.used },
      },
    };
  });
}

/** Deterministic-ish transfer history so the sparkline has something to draw. */
function historySeed(id) {
  const base = 2_000_000 + (Number(id) || 1) * 900_000;
  const out = [];
  const count = 48;
  for (let i = 0; i < count; i += 1) {
    const wave = Math.sin((i + Number(id || 0)) / 4.2) * 0.45 + Math.sin(i / 1.7) * 0.18;
    const speed = i > count - 9 ? 0 : Math.max(0, Math.round(base * (1 + wave)));
    out.push({ t: now - (count - i) * 4000, speed, bytes: 240_000_000 + i * 1_200_000 });
  }
  return out;
}

const logs = [
  ['app', 'FreeDrive 1.0.0 started'],
  ['engine', 'rclone v1.76.0 ready · 74 backends'],
  ['mount', 'Work Drive mounted on G:'],
  ['mount', 'OneDrive — Family mounted on H:'],
  ['drive', 'Media Vault connected · latency 84 ms'],
];

function state() {
  const drives = driveState();
  return {
    app: {
      name: 'FreeDrive',
      version: '1.0.0',
      build: '2026-12-02 18:00',
      platform: 'win32',
      isWindows: true,
      installDir: 'C:\\Users\\you\\AppData\\Local\\Programs\\FreeDrive',
      dataDir: 'C:\\Users\\you\\AppData\\Local\\FreeDrive',
      configPath: 'C:\\Users\\you\\AppData\\Local\\FreeDrive\\rclone.conf',
      logDir: 'C:\\Users\\you\\AppData\\Local\\FreeDrive\\logs',
      pid: 1234,
      preview: true,
    },
    engine: { present: true, version: '1.76.0', extraPackInstalled: false, size: 85_000_000 },
    winfsp: { installed: true, version: '2.2', source: 'registry' },
    letters: ['F', 'I', 'J', 'K', 'L', 'O'],
    setup: { active: false, percent: 0, label: '' },
    drives,
    mounts: drives
      .filter((d) => d.runtime.state === 'mounted')
      .map((d) => ({
        id: d.id,
        state: d.runtime.state,
        mountPoint: d.runtime.mountPoint,
        port: 47900,
        pid: d.runtime.pid,
        since: d.runtime.since,
        error: null,
        stats: d.runtime.stats,
        cache: d.runtime.cache,
        quota: d.runtime.quota,
        history: d.runtime.history,
        sessionBytes: d.runtime.sessionBytes,
        idleForMs: d.runtime.idleForMs,
        lowBandwidth: d.runtime.lowBandwidth,
      })),
    settings: {
      theme: 'dark',
      accent: 'aurora',
      startWithWindows: true,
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
    },
    providers: catalog,
    logs: logs.map(([scope, message], i) => ({
      at: new Date(now - (logs.length - i) * 90_000).toISOString(),
      scope,
      message,
    })),
  };
}

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
};

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  const pathname = decodeURIComponent(url.pathname);

  if (pathname === '/api/state') {
    res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' });
    res.end(JSON.stringify({ ok: true, data: state() }));
    return;
  }
  if (pathname === '/api/events') {
    res.writeHead(200, {
      'content-type': 'text/event-stream',
      'cache-control': 'no-store',
      connection: 'keep-alive',
    });
    const timer = setInterval(() => {
      const drives = driveState();
      res.write(`data: ${JSON.stringify({ type: 'mounts', mounts: drives.filter((d) => d.runtime.state === 'mounted').map((d) => ({ id: d.id, state: 'mounted', mountPoint: d.runtime.mountPoint, since: d.runtime.since, stats: d.runtime.stats, cache: d.runtime.cache, quota: d.runtime.quota })) })}\n\n`);
    }, 1800);
    req.on('close', () => clearInterval(timer));
    return;
  }
  if (pathname.startsWith('/api/')) {
    // Any action in preview mode resolves successfully so the UI can be explored.
    let body = '';
    req.on('data', (chunk) => {
      body += chunk;
    });
    req.on('end', () => {
      const payload = body ? JSON.parse(body || '{}') : {};
      const data = pathname === '/api/activity'
        ? { transfers: [], mounts: state().mounts, logs: state().logs }
        : pathname === '/api/health'
          ? { ok: true, pid: 1234, version: '1.0.0' }
          : pathname.startsWith('/api/oauth') || pathname.startsWith('/api/cookie')
            ? { jobId: 'preview' }
            : pathname === '/api/drives'
              ? { drive: state().drives[0], probe: { ok: true, ms: 60, entries: 12 } }
              : { ok: true, ...payload };
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ ok: true, data }));
    });
    return;
  }

  const rel = pathname === '/' ? 'index.html' : pathname.replace(/^\/+/, '');
  const file = path.join(uiDir, rel);
  if (!file.startsWith(uiDir) || !fs.existsSync(file)) {
    res.writeHead(404);
    res.end('Not found');
    return;
  }
  let data = fs.readFileSync(file);
  if (rel === 'index.html') data = Buffer.from(data.toString('utf8').replaceAll('__FD_TOKEN_VALUE__', TOKEN));
  res.writeHead(200, { 'content-type': MIME[path.extname(file)] || 'application/octet-stream', 'cache-control': 'no-store' });
  res.end(data);
});

server.listen(PORT, '0.0.0.0', () => {
  console.log(`FreeDrive UI preview → http://localhost:${PORT}/`);
});

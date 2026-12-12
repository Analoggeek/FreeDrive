'use strict';

const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { paths } = require('./paths');
const api = require('./api');
const store = require('./store');
const installer = require('./installer');
const { randomToken } = require('./util');
const log = store.log;

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.png': 'image/png',
  '.json': 'application/json; charset=utf-8',
  '.woff2': 'font/woff2',
};

let resolvedUi = null;

/**
 * Where the dashboard files live: the install folder, or a copy in the data
 * folder. If both are missing (half-finished install, manual cleanup) the UI is
 * unpacked again from the single-file executable so the window is never blank.
 */
function uiDirectory() {
  if (resolvedUi) return resolvedUi;
  for (const dir of [path.join(paths.installDir, 'ui'), path.join(paths.dataDir, 'ui')]) {
    try {
      if (fs.existsSync(path.join(dir, 'index.html'))) {
        resolvedUi = dir;
        return dir;
      }
    } catch { /* ignore */ }
  }
  const fallback = path.join(paths.dataDir, 'ui');
  try {
    fs.mkdirSync(fallback, { recursive: true });
    for (const file of installer.UI_FILES) {
      try {
        fs.writeFileSync(path.join(fallback, file), installer.readAsset(`ui/${file}`));
      } catch { /* optional files */ }
    }
    if (fs.existsSync(path.join(fallback, 'index.html'))) {
      resolvedUi = fallback;
      log('ui', 'Dashboard files were restored from the executable');
      return fallback;
    }
  } catch { /* ignore */ }
  return path.join(__dirname, '..', 'renderer');
}

function send(res, status, body, headers = {}) {
  res.writeHead(status, {
    'cache-control': 'no-store',
    'x-content-type-options': 'nosniff',
    'referrer-policy': 'no-referrer',
    ...headers,
  });
  res.end(body);
}

function sendJson(res, status, payload) {
  send(res, status, JSON.stringify(payload), { 'content-type': 'application/json; charset=utf-8' });
}

function readBody(req, limit = 1_000_000) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > limit) {
        reject(new Error('Payload too large'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (!chunks.length) return resolve({});
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')));
      } catch {
        resolve({});
      }
    });
    req.on('error', reject);
  });
}

function hostAllowed(req) {
  const host = String(req.headers.host || '').split(':')[0];
  return ['127.0.0.1', 'localhost', '[::1]', '::1'].includes(host);
}

function startServer({ token }) {
  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url, 'http://127.0.0.1');
    const pathname = decodeURIComponent(url.pathname);

    if (!hostAllowed(req)) {
      send(res, 403, 'Forbidden');
      return;
    }

    // Server-sent events stream for live status (auth token travels in the query).
    if (pathname === '/api/events') {
      if (url.searchParams.get('t') !== token) {
        send(res, 401, 'Unauthorized');
        return;
      }
      res.writeHead(200, {
        'content-type': 'text/event-stream',
        'cache-control': 'no-store',
        connection: 'keep-alive',
        'x-accel-buffering': 'no',
      });
      res.write(`retry: 2000\n\n`);
      const onEvent = (event) => {
        try {
          res.write(`data: ${JSON.stringify(event)}\n\n`);
        } catch { /* client gone */ }
      };
      api.bus.on('event', onEvent);
      const heartbeat = setInterval(() => {
        try {
          res.write(': ping\n\n');
        } catch { /* ignore */ }
      }, 15_000);
      req.on('close', () => {
        clearInterval(heartbeat);
        api.bus.off('event', onEvent);
      });
      return;
    }

    if (pathname.startsWith('/api/')) {
      if (req.headers['x-fd-token'] !== token) {
        sendJson(res, 401, { ok: false, error: 'Unauthorized', code: 'AUTH' });
        return;
      }
      try {
        const body = req.method === 'GET' ? {} : await readBody(req);
        const result = await api.handleApi(req.method, pathname, body, url.searchParams);
        sendJson(res, 200, { ok: true, data: result });
      } catch (error) {
        const code = error.code || 'ERROR';
        if (code !== 'NOT_FOUND') log('api', `${pathname}: ${error.message}`);
        sendJson(res, 200, { ok: false, error: error.message, code });
      }
      return;
    }

    // Static UI
    const rel = pathname === '/' ? 'index.html' : pathname.replace(/^\/+/, '');
    if (rel.includes('..')) {
      send(res, 400, 'Bad path');
      return;
    }
    const file = path.join(uiDirectory(), rel);
    if (!file.startsWith(uiDirectory())) {
      send(res, 403, 'Forbidden');
      return;
    }
    fs.readFile(file, (error, data) => {
      if (error) {
        send(res, 404, 'Not found');
        return;
      }
      const ext = path.extname(file).toLowerCase();
      if (ext === '.html') {
        const injected = data
          .toString('utf8')
          .replaceAll('__FD_TOKEN_VALUE__', token);
        send(res, 200, injected, {
          'content-type': MIME['.html'],
          'content-security-policy':
            "default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; script-src 'self' 'unsafe-inline'; connect-src 'self'; frame-ancestors 'none'",
        });
        return;
      }
      send(res, 200, data, { 'content-type': MIME[ext] || 'application/octet-stream' });
    });
  });

  return new Promise((resolve, reject) => {
    // Never leave a rejection registered next to the retry: the old version rejected on EADDRINUSE
    // *and* retried, so a port that was already in use killed the whole app instead of picking
    // another one.
    const tryListen = (port) => {
      const onError = (error) => {
        server.removeListener('listening', onListening);
        server.removeListener('error', onError);
        if (error.code === 'EADDRINUSE' && port !== 0) {
          log('ui', `Port ${port} is busy — switching to a free port`);
          tryListen(0);
          return;
        }
        reject(error);
      };
      const onListening = () => {
        server.removeListener('error', onError);
        server.removeListener('listening', onListening);
        resolve({ server, port: server.address().port });
      };
      server.once('error', onError);
      server.once('listening', onListening);
      server.listen(port, '127.0.0.1');
    };
    tryListen(47_821);
  });
}

module.exports = { startServer, uiDirectory, randomToken };

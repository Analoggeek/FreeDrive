'use strict';

const { MiniWebSocket } = require('./ws');
const { sleep } = require('./util');
const { log } = require('./store');
const winsetup = require('./winsetup');

/**
 * Session-cookie capture for providers that authenticate with browser cookies
 * (TeraBox). FreeDrive opens a real Edge/Chrome window with a throw-away profile
 * and reads the cookies over the DevTools protocol — no password ever touches
 * the app, and the profile can be wiped afterwards.
 */

const sessions = new Map();

function findDebugPort() {
  return 47_820 + Math.floor(Math.random() * 120);
}

async function fetchJson(url, timeout = 2000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeout);
  try {
    const res = await fetch(url, { signal: controller.signal });
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

async function waitForDevtools(port, deadline) {
  while (Date.now() < deadline) {
    const version = await fetchJson(`http://127.0.0.1:${port}/json/version`);
    if (version && version.webSocketDebuggerUrl) return version;
    await sleep(700);
  }
  return null;
}

function cookiesToHeader(cookies, domainPart) {
  const relevant = cookies
    .filter((c) => String(c.domain || '').includes(domainPart))
    .filter((c) => c.name && c.value !== undefined && c.value !== '');
  if (!relevant.length) return null;
  const seen = new Map();
  for (const cookie of relevant) seen.set(cookie.name, cookie.value);
  return [...seen.entries()].map(([name, value]) => `${name}=${value}`).join('; ');
}

async function rpc(ws, id, method, params = {}) {
  const payload = JSON.stringify({ id, method, params });
  ws.send(payload);
  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      ws.off('message', onMessage);
      resolve(null);
    }, 6000);
    function onMessage(text) {
      let parsed;
      try {
        parsed = JSON.parse(text);
      } catch {
        return;
      }
      if (parsed.id === id) {
        clearTimeout(timer);
        ws.off('message', onMessage);
        resolve(parsed);
      }
    }
    ws.on('message', onMessage);
  });
}

/**
 * Start a sign-in window and watch for the session cookie.
 * onCookie receives the ready-to-use cookie header.
 */
function startCookieCapture({
  url,
  domainPart = 'terabox',
  requiredCookie = 'ndus',
  onCookie = () => {},
  onStatus = () => {},
  onError = () => {},
  timeoutMs = 10 * 60 * 1000,
}) {
  const id = `cookie_${Date.now().toString(36)}`;
  const port = findDebugPort();
  const deadline = Date.now() + timeoutMs;
  let cancelled = false;
  let ws = null;
  let signInProfile = null;

  const session = {
    id,
    cancel() {
      cancelled = true;
      try { ws?.destroy(); } catch { /* ignore */ }
      sessions.delete(id);
    },
  };
  sessions.set(id, session);

  (async () => {
    try {
      onStatus({ label: 'Opening the sign-in window', state: 'launching' });
      // A brand-new browser profile each time: TeraBox then shows its own login
      // form instead of reusing a previous account.
      signInProfile = `signin-cookie-${id}`;
      winsetup.openSignInWindow(url, signInProfile, '1000,760', { debugPort: port });
      const version = await waitForDevtools(port, Date.now() + 60_000);
      if (!version) throw new Error('Could not reach the browser window. Is Microsoft Edge installed?');
      onStatus({ label: 'Waiting for you to sign in', state: 'waiting' });
      ws = await new MiniWebSocket(version.webSocketDebuggerUrl).connect(10_000);
      await rpc(ws, 1, 'Network.enable');
      await rpc(ws, 2, 'Page.enable');

      let rpcId = 10;
      let lastHeader = null;
      while (!cancelled && Date.now() < deadline) {
        rpcId += 1;
        let response = await rpc(ws, rpcId, 'Storage.getCookies');
        if (!response || response.error) {
          rpcId += 1;
          response = await rpc(ws, rpcId, 'Network.getAllCookies');
        }
        const cookies = response?.result?.cookies || [];
        const header = cookiesToHeader(cookies, domainPart);
        if (header) {
          lastHeader = header;
          if (!requiredCookie || header.includes(`${requiredCookie}=`)) {
            onCookie(header);
            session.cancel();
            await rpc(ws, 999, 'Browser.close');
            return;
          }
        }
        await sleep(1500);
      }
      if (!cancelled) {
        if (lastHeader) {
          onCookie(lastHeader);
        } else {
          onError(new Error('No session cookie appeared. Finish signing in and try again.'));
        }
      }
      session.cancel();
    } catch (error) {
      if (!cancelled) {
        log('cookie', `Capture failed: ${error.message}`);
        onError(error);
      }
      session.cancel();
    } finally {
      // Wipe the throw-away browser profile so the session leaves no trace on disk.
      try { winsetup.clearSignInProfiles(); } catch { /* ignore */ }
    }
  })();

  return session;
}

module.exports = { startCookieCapture };

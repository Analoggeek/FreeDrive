'use strict';

const fs = require('node:fs');
const { spawn } = require('node:child_process');
const { paths } = require('./paths');
const engine = require('./engine');
const { log } = require('./store');

/**
 * Browser-based OAuth through `rclone authorize`.
 *
 * rclone runs its own loopback listener and opens the default browser; we capture the URL (so the
 * UI can show it) and the resulting token JSON, then the caller stores it with
 * `rclone config create … token=…`.
 *
 * Everything that can go wrong on a real Windows PC is handled here, because "sign-in just doesn't
 * work" is never a useful answer:
 *
 *   - engine missing            → tell the user to repair the install instead of spawning a ghost
 *   - a previous job still open → kill it first, otherwise port 53682 stays taken and the *next*
 *                                 attempt fails with an opaque "Failed to start auth webserver"
 *   - the browser never returns → stall detector (no output for a while) instead of a silent hang
 *   - rclone exits with text    → translate the common failures (blocked port, wrong client id,
 *                                 workspace policy, no network) and keep the raw tail for support
 */
const jobs = new Map();

const AUTH_PORT = 53682;
const STALL_MS = 3 * 60 * 1000;
const TOTAL_MS = 10 * 60 * 1000;

const HINTS = [
  {
    // Google retired rclone's shared OAuth client during 2026 — "Access blocked: This app is blocked"
    // is what every user sees with the built-in ID now. There is no way around it from our side.
    test: /access blocked|this app is blocked|has not completed the verification|app has not been verified|not verified by google|error 403: access_denied|error 400: invalid_request/i,
    message:
      'The provider blocked its shared app ID (Google retired rclone’s built-in Google Drive client in ' +
      '2026). Use your own OAuth app: press “Create my own app ID”, follow the 4 steps, paste the client ' +
      'ID + secret, then sign in again. A pasted token also works.',
  },
  {
    test: /redirect_uri_mismatch|AADSTS50011|reply url|redirect uri/i,
    message:
      'The redirect URI of your OAuth app does not match. Add exactly http://127.0.0.1:53682/ ' +
      '(Microsoft also accepts http://localhost:53682/) to the app and try again.',
  },
  {
    test: /AADSTS65001|AADSTS65004|admin consent|need admin approval|consent_required/i,
    message:
      'This work/school account needs an administrator to approve the app (admin consent). Ask your IT ' +
      'admin, or sign in with a personal Microsoft account.',
  },
  {
    test: /failed to start auth webserver|address already in use|bind: |only one usage of each socket address/i,
    message:
      `The sign-in port (${AUTH_PORT}) is already in use. Close other FreeDrive sign-in windows or any ` +
      'other rclone app, then try again.',
  },
  {
    test: /invalid_client|unauthorized_client|invalid_request|client_id/i,
    message:
      'The provider rejected this app ID. Open "Advanced" in this step and paste your own OAuth ' +
      'client ID / secret, or use the token option below.',
  },
  {
    test: /access_denied|admin_policy|admin has (?:not )?approved|blocked/i,
    message:
      'The provider refused the sign-in (Access denied). If this is a work/school account, an ' +
      'administrator has to approve the app. Try a personal account or your own client ID.',
  },
  {
    test: /token expired|invalid_grant|reauth/i,
    message: 'The provider says the sign-in expired before it finished. Start the sign-in again.',
  },
  {
    test: /network is unreachable|no such host|dial tcp|connection (?:refused|reset)|timeout|TLS handshake/i,
    message:
      'FreeDrive could not reach the provider. Check the internet connection, then turn off any VPN ' +
      'or proxy that blocks rclone, and try again.',
  },
  {
    test: /config file.*not found|couldn't read config|failed to load config/i,
    message: 'The stored rclone config is damaged. Repair FreeDrive from Add or remove programs.',
  },
  {
    test: /context canceled|signal: killed/i,
    message: 'The sign-in was cancelled.',
  },
];

function describeFailure(stderr, exitCode) {
  const text = String(stderr || '');
  for (const hint of HINTS) {
    if (hint.test.test(text)) return hint.message;
  }
  const lines = text.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  const tail = lines.slice(-3).join(' · ');
  if (tail) return `Sign-in failed: ${tail.slice(0, 400)}`;
  return `Sign-in failed${Number.isInteger(exitCode) ? ` (engine exit code ${exitCode})` : ''}. Try the token option below.`;
}

/** Kill every in-flight sign-in so the loopback port is free for the next attempt. */
/**
 * `rclone authorize` takes a custom app as **positional arguments** —
 * `rclone authorize drive <client_id> <client_secret>` — not as `--client-id` flags, which rclone
 * silently ignores. Getting this wrong is why "use your own app ID" appeared to do nothing.
 */
function authorizeArgs(type, { clientId = '', clientSecret = '', configPath = '', flags = [] } = {}) {
  const id = String(clientId || '').trim();
  const secret = String(clientSecret || '').trim();
  const args = ['authorize', type, '--auth-no-open-browser'];
  if (configPath) args.push('--config', configPath);
  args.push(...flags);
  if (id && secret) args.push(id, secret);
  return args;
}

function cancelAll(reason = 'Sign-in was restarted.') {
  for (const job of [...jobs.values()]) {
    try { job.cancel(new Error(reason)); } catch { /* already gone */ }
  }
  jobs.clear();
}

function startOAuth(
  type,
  { clientId = '', clientSecret = '', extraArgs = [], onUrl = () => {}, onDone = () => {}, onError = () => {} } = {},
) {
  const jobId = `oauth_${Date.now().toString(36)}`;

  // One sign-in at a time: two concurrent `rclone authorize` runs fight over the same fixed port.
  cancelAll();

  const binary = engine.enginePath();
  if (!binary || !fs.existsSync(binary)) {
    const error = new Error(
      'The storage engine is missing, so sign-in cannot start. Open Settings → Repair (or reinstall ' +
      'FreeDrive) and try again.',
    );
    log('oauth', error.message);
    setTimeout(() => onError(error), 0);
    return { jobId, cancel: () => {} };
  }

  // --auth-no-open-browser: we open the URL ourselves in a throw-away browser profile, so the
  // provider always offers the account chooser (this is how you add a *second* Google/Microsoft
  // account to FreeDrive).
  const args = authorizeArgs(type, {
    clientId,
    clientSecret,
    configPath: paths.rcloneConfig,
    flags: extraArgs,
  });
  let child;
  try {
    child = spawn(binary, args, {
      windowsHide: true,
      stdio: ['pipe', 'pipe', 'pipe'],
      env: { ...process.env, RCLONE_CONFIG: paths.rcloneConfig },
    });
  } catch (error) {
    setTimeout(() => onError(new Error(`Could not start the sign-in engine: ${error.message}`)), 0);
    return { jobId, cancel: () => {} };
  }

  const job = { id: jobId, child, startedAt: Date.now(), token: null, url: null, finished: false };
  jobs.set(jobId, job);

  let stdout = '';
  let stderr = '';
  let urlSeen = false;
  let stallTimer = null;

  const armStall = () => {
    clearTimeout(stallTimer);
    stallTimer = setTimeout(() => {
      if (job.finished || job.token) return;
      finish(
        new Error(
          'The browser never came back to FreeDrive. If the sign-in page said "site can’t be reached", ' +
            'a firewall or antivirus is blocking the local port — allow FreeDrive in it, then retry. ' +
            'You can also paste a token below.',
        ),
      );
    }, STALL_MS);
  };

  const handle = (text) => {
    stdout += text;
    if (stdout.length > 200_000) stdout = stdout.slice(-100_000);
    armStall();
    if (!urlSeen) {
      const match = /(https?:\/\/[^\s"']+)/.exec(text);
      if (match) {
        urlSeen = true;
        job.url = match[1];
        try { onUrl(job.url); } catch { /* UI closed */ }
      }
    }
    if (!job.token) {
      const tokenMatches = [...stdout.matchAll(/--->\s*(\{[\s\S]*?\})\s*<---/g)];
      if (tokenMatches.length) {
        const candidate = tokenMatches[tokenMatches.length - 1][1];
        try {
          job.token = JSON.parse(candidate);
          clearTimeout(stallTimer);
          try { onDone(job.token); } catch { /* UI closed */ }
        } catch { /* the JSON is still arriving */ }
      }
    }
  };

  child.stdout.on('data', (d) => handle(d.toString()));
  child.stderr.on('data', (d) => {
    stderr = (stderr + d.toString()).slice(-4000);
    armStall();
  });

  // rclone may ask small confirmation questions; answer "no" to optional extras and close stdin so
  // it never blocks waiting for more input.
  try { child.stdin.end('n\n'); } catch { /* stdin already gone */ }

  const totalTimer = setTimeout(() => {
    if (!job.finished) finish(new Error('Sign-in timed out after 10 minutes. Start it again.'));
  }, TOTAL_MS);
  armStall();

  function finish(error) {
    if (job.finished) return;
    job.finished = true;
    clearTimeout(totalTimer);
    clearTimeout(stallTimer);
    try { child.kill(); } catch { /* ignore */ }
    jobs.delete(jobId);
    if (error) {
      log('oauth', `OAuth failed: ${error.message}`);
      try { onError(error); } catch { /* UI closed */ }
    }
  }

  child.on('exit', (code) => {
    clearTimeout(totalTimer);
    clearTimeout(stallTimer);
    if (job.token) {
      job.finished = true;
      jobs.delete(jobId);
      return;
    }
    if (!job.finished) finish(new Error(describeFailure(stderr, code)));
  });

  child.on('error', (error) => {
    finish(
      new Error(
        error.code === 'ENOENT'
          ? 'The storage engine could not be launched. Repair FreeDrive and try again.'
          : `Sign-in engine error: ${error.message}`,
      ),
    );
  });

  return { jobId, cancel: (reason) => finish(reason instanceof Error ? reason : new Error('cancelled')) };
}

/**
 * Accept a token the user pasted from a manual `rclone authorize` run (or from a colleague).
 * Handles the plain JSON object, the `---> { … } <---` wrapper and a full console paste.
 */
function parseToken(input) {
  const text = String(input || '').trim();
  if (!text) throw new Error('Paste the token text first.');
  const wrapped = /--->\s*(\{[\s\S]*?\})\s*<---/.exec(text);
  const candidate = wrapped ? wrapped[1] : text;
  const start = candidate.indexOf('{');
  const end = candidate.lastIndexOf('}');
  if (start === -1 || end <= start) {
    throw new Error('That does not look like a token. It should start with { and contain "access_token".');
  }
  let parsed;
  try {
    parsed = JSON.parse(candidate.slice(start, end + 1));
  } catch (error) {
    throw new Error(`That token is not valid JSON (${error.message}). Copy the whole block between ---> and <---.`);
  }
  if (!parsed || typeof parsed !== 'object' || (!parsed.access_token && !parsed.refresh_token)) {
    throw new Error('That token has no access_token or refresh_token. Copy the full block from rclone.');
  }
  return parsed;
}

module.exports = { startOAuth, cancelAll, parseToken, describeFailure, authorizeArgs, AUTH_PORT };

'use strict';

const { spawn } = require('node:child_process');
const { paths } = require('./paths');
const engine = require('./engine');
const { log } = require('./store');

/**
 * Browser-based OAuth through `rclone authorize`.
 *
 * rclone runs its own loopback listener and opens the default browser; we capture
 * the URL (so the UI can show it) and the resulting token JSON, then the caller
 * stores it with `rclone config create … token=…`.
 */
const jobs = new Map();

function startOAuth(type, { extraArgs = [], onUrl = () => {}, onDone = () => {}, onError = () => {} } = {}) {
  const jobId = `oauth_${Date.now().toString(36)}`;
  // --auth-no-open-browser: we open the URL ourselves in a throw-away browser
  // profile, so the provider always offers the account chooser (this is how you
  // add a *second* Google/Microsoft account to FreeDrive).
  const args = ['authorize', type, '--auth-no-open-browser', '--config', paths.rcloneConfig, ...extraArgs];
  const child = spawn(engine.enginePath(), args, {
    windowsHide: true,
    stdio: ['pipe', 'pipe', 'pipe'],
    env: { ...process.env, RCLONE_CONFIG: paths.rcloneConfig },
  });

  const job = { id: jobId, child, startedAt: Date.now(), token: null, url: null, finished: false };
  jobs.set(jobId, job);

  let stdout = '';
  let stderr = '';
  let urlSeen = false;

  const handle = (text) => {
    stdout += text;
    if (!urlSeen) {
      const match = /(https?:\/\/[^\s"']+)/.exec(text);
      if (match) {
        urlSeen = true;
        job.url = match[1];
        onUrl(job.url);
      }
    }
    if (!job.token) {
      const tokenMatches = [...stdout.matchAll(/--->\s*(\{[\s\S]*?\})\s*<---/g)];
      if (tokenMatches.length) {
        const candidate = tokenMatches[tokenMatches.length - 1][1];
        try {
          job.token = JSON.parse(candidate);
          onDone(job.token);
        } catch { /* keep waiting */ }
      }
    }
  };

  child.stdout.on('data', (d) => handle(d.toString()));
  child.stderr.on('data', (d) => {
    stderr = (stderr + d.toString()).slice(-2000);
  });

  // rclone may ask small confirmation questions; answer "no" to optional extras.
  child.stdin.write('n\n');

  const timeout = setTimeout(() => {
    if (!job.finished) finish(new Error('Sign-in timed out. Close the browser window and try again.'));
  }, 6 * 60 * 1000);

  function finish(error) {
    if (job.finished) return;
    job.finished = true;
    clearTimeout(timeout);
    try { child.kill(); } catch { /* ignore */ }
    jobs.delete(jobId);
    if (error) {
      log('oauth', `OAuth failed: ${error.message}`);
      onError(error);
    }
  }

  child.on('exit', () => {
    if (!job.token) {
      finish(new Error(stderr.trim().split('\n').pop() || 'Sign-in was cancelled.'));
    } else {
      job.finished = true;
      clearTimeout(timeout);
      jobs.delete(jobId);
    }
  });

  child.on('error', (error) => finish(error));

  return { jobId, cancel: () => finish(new Error('cancelled')) };
}

module.exports = { startOAuth };

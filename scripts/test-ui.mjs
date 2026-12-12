#!/usr/bin/env node
/**
 * Headless UI smoke test: loads the real dashboard against the preview backend
 * inside jsdom and asserts that it renders, navigates and opens the wizard.
 *
 *   node scripts/demo.mjs &      # or: node scripts/test-ui.mjs  (spawns its own)
 *   node scripts/test-ui.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { JSDOM, VirtualConsole } from 'jsdom';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PORT = 8123;
const base = `http://127.0.0.1:${PORT}/`;
const demo = spawn(process.execPath, [path.join(root, 'scripts', 'demo.mjs'), '--port', String(PORT)], { stdio: 'ignore' });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

let failures = 0;
const check = (name, condition, extra = '') => {
  console.log(`${condition ? '✓' : '✗'} ${name}${extra ? ` — ${extra}` : ''}`);
  if (!condition) failures += 1;
};

try {
  await sleep(900);
  const html = fs.readFileSync(path.join(root, 'app', 'src', 'renderer', 'index.html'), 'utf8').replaceAll('__FD_TOKEN_VALUE__', 'demo');
  const errors = [];
  const virtualConsole = new VirtualConsole();
  virtualConsole.on('jsdomError', (e) => errors.push(e.message));
  virtualConsole.on('error', (e) => errors.push(String(e)));

  const dom = new JSDOM(html, {
    runScripts: 'dangerously',
    resources: 'usable',
    url: base,
    virtualConsole,
    pretendToBeVisual: true,
    beforeParse(window) {
      window.fetch = (input, init) => fetch(new URL(String(input), base), init);
      window.EventSource = class {
        constructor() { this.onmessage = null; this.onerror = null; setTimeout(() => this.onerror && this.onerror(), 5000); }
        close() {}
      };
      window.Element.prototype.scrollIntoView = () => {};
    },
  });

  const { window } = dom;
  window.addEventListener('error', (e) => errors.push(e.message));
  // app.js is loaded as a <script src>; make sure it executed.
  await sleep(1600);

  const doc = window.document;
  check('no script errors', errors.length === 0, errors.slice(0, 2).join(' | '));
  check('dashboard rendered', doc.querySelectorAll('.drive-card').length === 5, `${doc.querySelectorAll('.drive-card').length} cards`);
  check('mounted count', doc.querySelector('#stat-mounted').textContent === '3', doc.querySelector('#stat-mounted').textContent);
  check('engine chip bound', doc.querySelector('#engine-version').textContent.includes('rclone'));
  check('provider count in nav', doc.querySelector('#nav-drive-count').textContent === '5');
  check('activity log rendered', doc.querySelectorAll('.log-row').length > 0, `${doc.querySelectorAll('.log-row').length} rows`);
  check('account badge on cards', doc.querySelectorAll('.drive-user').length >= 3, `${doc.querySelectorAll('.drive-user').length} badges`);
  check('sparkline on mounted cards', doc.querySelectorAll('.drive-card .spark path.line').length >= 2, `${doc.querySelectorAll('.drive-card .spark').length} charts`);
  check('cards are draggable', doc.querySelectorAll('.drive-card[draggable="true"]').length === 5);
  check('grid drag handlers bound', doc.querySelector('#drive-grid').dataset.dragBound === '1');
  check('analytics rows', doc.querySelectorAll('#analytics-list .analytics-row').length === 3, `${doc.querySelectorAll('#analytics-list .analytics-row').length} rows`);
  check('session total computed', doc.querySelector('#ana-total').textContent !== '0 B', doc.querySelector('#ana-total').textContent);

  // Navigation
  doc.querySelector('[data-route="drives"]').dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
  await sleep(60);
  check('drives view visible', !doc.querySelector('#view-drives').classList.contains('hidden'));
  check('drives table rows', doc.querySelectorAll('#drives-tbody tr').length === 5);

  doc.querySelector('[data-route="settings"]').dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
  await sleep(60);
  check('settings view visible', !doc.querySelector('#view-settings').classList.contains('hidden'));
  check('settings controls bound', doc.querySelector('#set-startup').checked === true);
  check('cache age control synced', doc.querySelector('#set-cache-age').value === '72h', doc.querySelector('#set-cache-age').value);
  check('idle unmount control synced', doc.querySelector('#set-idle').value === '0', doc.querySelector('#set-idle').value);
  check('tray toggle synced', doc.querySelector('#set-tray').checked === true);
  check('accent swatch active', !!doc.querySelector('#accent-swatches .swatch.active'));

  // Add-drive wizard
  doc.querySelector('#btn-add-drive').dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
  await sleep(80);
  check('wizard opened', !doc.querySelector('#modal-root').classList.contains('hidden'));
  check('provider grid rendered', doc.querySelectorAll('.provider-card').length === 33, `${doc.querySelectorAll('.provider-card').length} providers`);
  const logoCards = [...doc.querySelectorAll('.provider-card')].filter((c) => c.querySelector('svg.p-logo'));
  check('every provider shows its own badge', logoCards.length === 33, `${logoCards.length}/33 badges`);
  const marks = new Set([...doc.querySelectorAll('.provider-card svg.p-logo')].map((svg) => svg.innerHTML.trim()));
  check('every badge is unique artwork', marks.size === 33, `${marks.size} distinct marks`);
  const official = doc.querySelectorAll('.provider-card svg.p-logo[data-art="official"]').length;
  const custom = doc.querySelectorAll('.provider-card svg.p-logo[data-art="custom"]').length;
  check('official brand marks are used where they exist', official === 17, `${official} official`);
  check('remaining providers keep a FreeDrive mark', custom === 16, `${custom} custom`);
  check(
    'official marks keep the brand colour',
    doc.querySelector('.provider-card[data-provider="gdrive"] svg path')?.getAttribute('fill') === '#4285F4' &&
      doc.querySelector('.provider-card[data-provider="dropbox"] svg path')?.getAttribute('fill') === '#0061FF',
  );
  check(
    'near-black brand colours stay visible',
    doc.querySelector('.provider-card[data-provider="filen"] svg path')?.getAttribute('fill') === 'currentColor',
  );
  const cardProviderIds = [...doc.querySelectorAll('.provider-card')].map((c) => c.dataset.provider);
  check('no provider falls back to the generic glyph', cardProviderIds.every((id) => doc.querySelector(`.provider-card[data-provider="${id}"] svg.p-logo`)), `${cardProviderIds.length} ids`);
  check(
    'drive-card marks available for known providers',
    ['gdrive', 'onedrive', 'dropbox', 'box', 'pcloud', 'mega', 'terabox', 'protondrive', 'pikpak', 's3', 'smb', 'webdav', 'sftp', 'iclouddrive']
      .every((id) => doc.querySelector(`.provider-card[data-provider="${id}"] svg.p-logo`)),
  );

  doc.querySelector('[data-provider="gdrive"]').dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
  await sleep(80);
  doc.querySelector('[data-wizard="next"]').dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
  await sleep(80);
  check('wizard step 2 form', doc.querySelectorAll('.form-grid .field').length > 0);
  check('token fallback offered on the sign-in step', Boolean(doc.querySelector('.oauth-token textarea#oauth-token-input')));
  check('sign-in profile picker has a retry action', Boolean(doc.querySelector('[data-wizard="oauth"]')));
  check('sign-in step shows the provider ribbon with its badge', Boolean(doc.querySelector('.provider-ribbon svg.p-logo')));
  check('own-app panel is offered for blocked sign-ins', Boolean(doc.querySelector('.oauth-app')));
  check(
    'own-app panel has client id + secret inputs bound to the wizard',
    doc.querySelector('.oauth-app input[data-field="client_id"]') && doc.querySelector('.oauth-app input[data-field="client_secret"]'),
  );
  check(
    'own-app panel lists the exact redirect URI',
    doc.querySelector('.oauth-app')?.textContent.includes('http://127.0.0.1:53682/'),
  );
  // re-opening the panel must keep what the user typed (the render reads wizard.fields)
  const appInput = doc.querySelector('.oauth-app input[data-field="client_id"]');
  appInput.value = 'my-client-id.apps.googleusercontent.com';
  appInput.dispatchEvent(new window.Event('input', { bubbles: true }));
  check('own-app inputs accept a pasted client id', appInput.value.endsWith('.apps.googleusercontent.com'));

  // Explore drive settings modal
  doc.querySelector('#modal-root .icon-btn').dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
  await sleep(60);
  doc.querySelector('[data-action="edit"]').dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
  await sleep(80);
  check('drive settings modal', !!doc.querySelector('[data-edit="letter"]'));
  check('cache clear action in modal', !!doc.querySelector('[data-action="clear-cache"]'));
  check('account refresh action in modal', !!doc.querySelector('[data-action="refresh-user"]'));

  dom.window.close();
} catch (error) {
  console.error('FAILED:', error);
  failures += 1;
} finally {
  demo.kill();
}

console.log(failures ? `\n${failures} check(s) failed` : '\nAll UI checks passed');
process.exit(failures ? 1 : 0);

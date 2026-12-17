#!/usr/bin/env node
/**
 * Headless checks for the marketing site.
 *
 * Loads the real index.html + site.js in jsdom and asserts the parts that are
 * easy to break by hand: structure, links, unique ids, mobile drawer, reveal
 * fallback, counters, and that the responsive/3D CSS is actually present.
 *
 *   node scripts/test-site.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { JSDOM, VirtualConsole } from 'jsdom';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const css = fs.readFileSync(path.join(root, 'styles.css'), 'utf8');
const js = fs.readFileSync(path.join(root, 'site.js'), 'utf8');

let failures = 0;
const check = (name, condition, extra = '') => {
  console.log(`${condition ? '✓' : '✗'} ${name}${extra ? ` — ${extra}` : ''}`);
  if (!condition) failures += 1;
};

/* ------------------------------------------------------------------ static */
check('title present', /<title>FreeDrive by Analoggeek — unlimited cloud drives on Windows<\/title>/.test(html));
check('viewport meta is device-safe', /name="viewport"[^>]*width=device-width[^>]*viewport-fit=cover/.test(html));
check('open graph image', /property="og:image" content="assets\/social\.png"/.test(html));
check('structured data', /"@type": "SoftwareApplication"/.test(html));

/* SEO surface */
check('meta description', /name="description" content="[^"]{80,300}"/.test(html));
check('meta keywords', /name="keywords" content="[^"]*FreeDrive[^"]*Analoggeek[^"]*"/.test(html));
check('canonical url', /<link rel="canonical" href="https:\/\/github\.com\/Analoggeek\/FreeDrive"/.test(html));
check('robots directive', /name="robots" content="index, follow/.test(html));
check('open graph site name', /property="og:site_name" content="FreeDrive by Analoggeek"/.test(html));
check('open graph url + type', /property="og:url"/.test(html) && /property="og:type" content="website"/.test(html));
check('twitter card metadata', /name="twitter:card" content="summary_large_image"/.test(html) && /name="twitter:title"/.test(html));
check('faq schema for rich results', /"@type": "FAQPage"/.test(html) && /"@type": "Question"/.test(html));
check('organization schema', /"@type": "Organization"/.test(html) && /"name": "Analoggeek"/.test(html));
check('brand byline on page', (html.match(/by Analoggeek/g) || []).length >= 4, `${(html.match(/by Analoggeek/g) || []).length} mentions`);
check('SEO block in README', /## Documentation|seo/i.test(fs.readFileSync(path.join(root, 'README.md'), 'utf8')));

/* licensing: proprietary, not MIT */
const license = fs.readFileSync(path.join(root, 'LICENSE'), 'utf8');
check('license is proprietary', /All rights reserved/.test(license) && /NO LICENSE GRANTED/.test(license));
check('no MIT grant left on the site', !/MIT/.test(html));
{
  const readme = fs.readFileSync(path.join(root, 'README.md'), 'utf8');
  check('README declares proprietary licensing', /proprietary/i.test(readme) && !/MIT licensed/i.test(readme));
}
check('skip link for keyboard users', /class="skip" href="#features"/.test(html));

/* CSS: breakpoints, 3D, accessibility switches */
const breakpoints = ['1080px', '900px', '760px', '520px'];
check('responsive breakpoints', breakpoints.every((bp) => css.includes(`max-width: ${bp}`)), breakpoints.join(' '));
check('3D transforms used', (css.match(/preserve-3d|perspective:/g) || []).length >= 4);
check('reduced-motion escape hatch', /@media \(prefers-reduced-motion: reduce\)/.test(css));
check('touch/hover media query', /@media \(hover: none\)/.test(css));
check('fluid type with clamp()', (css.match(/clamp\(/g) || []).length >= 15, `${(css.match(/clamp\(/g) || []).length} clamps`);
check('no horizontal overflow guard', /overflow-x: clip/.test(css));
check('print styles', /@media print/.test(css));
check('phone breakpoint at 560px', /@media \(max-width: 560px\)/.test(css));
check('small-phone breakpoint at 380px', /@media \(max-width: 380px\)/.test(css));
check('hero flattens on phones', /perspective: none/.test(css) && /\.panel-2, \.panel-3, \.ring/.test(css));
check('long filenames may wrap', /overflow-wrap: break-word/.test(css) && !/\.btn \{[^}]*white-space: nowrap/.test(css));
check('download buttons stack on phones', /\.dl-actions \{ flex-direction: column; align-items: stretch; \}/.test(css));
{
  const autoFit = (css.match(/repeat\(auto-fit, minmax\(min\(100%/g) || []).length;
  check('sections stack intrinsically (auto-fit minmax)', autoFit >= 7, `${autoFit} auto-fit tracks`);
  check('hero stacks without media queries', /\.hero-grid \{[^}]*auto-fit, minmax\(min\(100%, 520px\)/.test(css));
  check('comparison table has a container query', /@container \(max-width: 560px\)/.test(css));
}

/* ------------------------------------------------------------------- jsdom */
const errors = [];
const virtualConsole = new VirtualConsole();
virtualConsole.on('jsdomError', (e) => errors.push(e.message));
virtualConsole.on('error', (e) => errors.push(String(e)));

const inline = html
  .replace('<script src="site.js"></script>', `<script>${js}</script>`)
  .replace('<link rel="stylesheet" href="styles.css" />', '');

// A recording 2D context so the real 3D field code runs under jsdom (which has no canvas) and we can
// assert it actually draws nodes, ring segments and glows instead of silently doing nothing.
const canvasCalls = { arcs: 0, strokes: 0, fills: 0, gradients: 0, clears: 0, images: 0, maxArc: 0, maxSprite: 0 };
const fakeContext = {
  setTransform() {},
  clearRect() { canvasCalls.clears += 1; },
  beginPath() {},
  closePath() {},
  moveTo() {},
  lineTo() {},
  arc(x, y, radius) {
    canvasCalls.arcs += 1;
    canvasCalls.maxArc = Math.max(canvasCalls.maxArc, radius);
  },
  fill() { canvasCalls.fills += 1; },
  fillRect() { canvasCalls.fills += 1; },
  drawImage(sprite, x, y, w = 0, h = 0) {
    canvasCalls.images += 1;
    canvasCalls.maxSprite = Math.max(canvasCalls.maxSprite, w, h);
  },
  stroke() { canvasCalls.strokes += 1; },
  createRadialGradient() { canvasCalls.gradients += 1; return { addColorStop() {} }; },
  save() {},
  restore() {},
  fillStyle: '',
  strokeStyle: '',
  lineWidth: 1,
  globalCompositeOperation: 'source-over',
};

const dom = new JSDOM(inline, {
  runScripts: 'dangerously',
  url: 'https://freedrive.test/',
  virtualConsole,
  pretendToBeVisual: true,
  beforeParse(window) {
    window.HTMLCanvasElement.prototype.getContext = function getContext() { return fakeContext; };
    // jsdom reports a 0×0 box; give the field a realistic hero size so the projection (and therefore
    // the radius budget) is exercised at real scale instead of collapsing to 1 px.
    window.HTMLCanvasElement.prototype.getBoundingClientRect = function getBoundingClientRect() {
      return { width: 1200, height: 540, top: 0, left: 0, right: 1200, bottom: 540, x: 0, y: 0, toJSON() {} };
    };
    window.matchMedia = (query) => ({
      matches: false,
      media: query,
      addEventListener() {},
      removeEventListener() {},
      addListener() {},
      removeListener() {},
    });
  },
});

const { window } = dom;
const doc = window.document;

// jsdom has no canvas implementation and reports it on the virtual console; the page itself guards
// for that (`getContext` wrapped in try/catch and the field is skipped), so it is not a script error.
const realErrors = errors.filter((line) => !/Not implemented: HTMLCanvasElement/i.test(line));
check('no canvas errors leak to the console', !errors.some((line) => /canvas/i.test(line) && !/Not implemented/i.test(line)));
check('no script errors', realErrors.length === 0, realErrors.slice(0, 2).join(' | '));
check('hero 3D field canvas is present', Boolean(doc.querySelector('canvas.hero-field#hero-field')));
check('cursor aura layer is present', Boolean(doc.querySelector('.cursor-aura#cursor-aura')));
check('the 3D field draws nodes', canvasCalls.arcs > 40, `${canvasCalls.arcs} arcs`);
check('the 3D field draws ring segments', canvasCalls.strokes > 40, `${canvasCalls.strokes} strokes`);
check('the 3D field glows with pre-rendered sprites', canvasCalls.images > 40, `${canvasCalls.images} glow sprites`);
// Regression guard for the 1.7.0 white-out: a world-space size that was not converted to pixels made
// every glow box ~1500 px and the additive pass painted the hero white.
check('node dots stay pixel-sized', canvasCalls.maxArc <= 12, `${canvasCalls.maxArc.toFixed(1)} px`);
check('glow boxes stay inside their budget', canvasCalls.maxSprite <= 120, `${canvasCalls.maxSprite.toFixed(0)} px`);
check('glow sprites are built once, not per frame', canvasCalls.gradients <= 4, `${canvasCalls.gradients} gradients`);
check('the 3D field clears each frame', canvasCalls.clears >= 1, `${canvasCalls.clears} clears`);
check('depth layers are marked up', doc.querySelectorAll('[data-depth]').length >= 10, `${doc.querySelectorAll('[data-depth]').length} layers`);
check('feature cards', doc.querySelectorAll('#features .card').length === 9, `${doc.querySelectorAll('#features .card').length}`);
check('compare rows', doc.querySelectorAll('#compare .ct-row').length === 12, `${doc.querySelectorAll('#compare .ct-row').length}`);
check('faq items', doc.querySelectorAll('#faq details').length === 8, `${doc.querySelectorAll('#faq details').length}`);
check('hero 3D panels', doc.querySelectorAll('.scene .panel').length === 3);
check('steps', doc.querySelectorAll('#how .step').length === 3);
check('marquee duplicated for seamless loop', doc.querySelectorAll('.marquee-track span').length === 66, `${doc.querySelectorAll('.marquee-track span').length}`);
check('all 33 provider chips carry a badge', doc.querySelectorAll('.marquee-track .pchip svg').length === 66, `${doc.querySelectorAll('.marquee-track .pchip svg').length} badges`);
check('official marks are used on the site too', doc.querySelectorAll('.marquee-track .pchip[data-art="official"]').length === 34, `${doc.querySelectorAll('.marquee-track .pchip[data-art="official"]').length} official chips`);
check('official brand colour is inline', doc.querySelector('.marquee-track .pchip[data-art="official"] path')?.getAttribute('fill')?.startsWith('#'), true);

// reveal fallback: without IntersectionObserver in jsdom everything must show
const revealed = doc.querySelectorAll('.reveal.in').length;
check('reveal fallback shows content', revealed === doc.querySelectorAll('.reveal').length, `${revealed} revealed`);

// counters render their final value without IntersectionObserver
const count = doc.querySelector('[data-count="74"]');
check('counter fallback', count && count.textContent === '74', count && count.textContent);

// mobile drawer behaviour
const burger = doc.getElementById('burger');
const drawer = doc.getElementById('drawer');
burger.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
check('drawer opens', drawer.hidden === false && burger.getAttribute('aria-expanded') === 'true');
drawer.querySelector('a').dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
check('drawer closes on navigation', drawer.hidden === true && burger.getAttribute('aria-expanded') === 'false');
window.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape' }));
check('escape keeps drawer closed', drawer.hidden === true);

// accessibility basics
const imgs = Array.from(doc.querySelectorAll('img'));
check('every image has alt', imgs.every((img) => img.hasAttribute('alt')), `${imgs.length} images`);
const ids = Array.from(doc.querySelectorAll('[id]')).map((el) => el.id);
check('unique element ids', new Set(ids).size === ids.length);

// links: internal files exist, anchors resolve, externals are safe
const anchors = Array.from(doc.querySelectorAll('a[href]'));
const external = anchors.filter((a) => /^https?:/.test(a.getAttribute('href')));
check('external links open safely', external.every((a) => a.getAttribute('rel')?.includes('noreferrer')));
const files = anchors
  .map((a) => a.getAttribute('href'))
  .filter((href) => !/^https?:|^#|^mailto:/.test(href));
check('every local file exists', files.every((href) => fs.existsSync(path.join(root, href.split('#')[0]))), files.join(', '));
const inPage = anchors
  .map((a) => a.getAttribute('href'))
  .filter((href) => href.startsWith('#') && href.length > 1);
check('every in-page anchor resolves', inPage.every((href) => doc.getElementById(href.slice(1))), inPage.join(', '));

// static assets referenced by the head
const headRefs = ['assets/logo.svg', 'assets/social.png', 'assets/icon.png', 'styles.css', 'site.js'];
check('head assets exist', headRefs.every((file) => fs.existsSync(path.join(root, file))), headRefs.join(', '));

dom.window.close();

console.log(failures ? `\n${failures} check(s) failed` : '\nAll site checks passed');
process.exit(failures ? 1 : 0);

#!/usr/bin/env node
/**
 * Module contract test.
 *
 * `const { log } = require('./util')` where util exports no `log` is legal JavaScript and fails only
 * when that line runs — which for the setup path means "only on Windows". This test resolves every
 * destructured require in app/src/main and fails if a name is missing, so that class of bug cannot
 * reach a release again.
 */
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dir = path.join(root, 'app', 'src', 'main');
const require = createRequire(path.join(root, 'app', 'src', 'main', 'index.js'));

let failures = 0;
const check = (name, ok, detail = '') => {
  console.log(`  ${ok ? '✓' : '✗'} ${name}${ok || !detail ? '' : ` — ${detail}`}`);
  if (!ok) failures += 1;
};

const pattern = /const\s*\{([^}]+)\}\s*=\s*require\('(\.[^']+)'\)/g;
const files = fs.readdirSync(dir).filter((f) => f.endsWith('.js'));
console.log('\nmodule contracts');

let checked = 0;
for (const file of files) {
  const source = fs.readFileSync(path.join(dir, file), 'utf8');
  for (const match of source.matchAll(pattern)) {
    const names = match[1]
      .split(',')
      .map((part) => part.split(':')[0].trim())
      .filter(Boolean);
    const target = match[2];
    let exported;
    try {
      exported = require(path.join(dir, target));
    } catch (error) {
      check(`${file} → ${target} loads`, false, error.message);
      continue;
    }
    for (const name of names) {
      checked += 1;
      const present = exported != null && Object.prototype.hasOwnProperty.call(exported, name) && exported[name] !== undefined;
      check(`${file} → ${target} exports “${name}”`, present, `got ${exported && typeof exported[name]}`);
    }
  }
}

// Every module in app/src/main must at least load on this platform.
for (const file of files) {
  try {
    require(path.join(dir, file));
    check(`${file} loads`, true);
  } catch (error) {
    check(`${file} loads`, false, error.message);
  }
}


// Namespace calls: `winsetup.createShortcuts(...)`, `store.log(...)`, ... must exist on the export.
const namespacePattern = /const\s+(\w+)\s*=\s*require\('(\.[^']+)'\)/g;
const callPattern = (name) => new RegExp(`\\b${name}\\.([A-Za-z_$][\\w$]*)`, 'g');
const missing = new Set();

for (const file of files) {
  const source = fs.readFileSync(path.join(dir, file), 'utf8');
  for (const match of source.matchAll(namespacePattern)) {
    const [, local, target] = match;
    const exported = require(path.join(dir, target));
    for (const usage of source.matchAll(callPattern(local))) {
      const prop = usage[1];
      if (!Object.prototype.hasOwnProperty.call(exported, prop)) {
        missing.add(`${file}: ${local}.${prop}() — ${target} does not export “${prop}”`);
      }
    }
  }
}
for (const problem of missing) check(problem, false);
check('every namespace call resolves', missing.size === 0, `${missing.size} unresolved`);

console.log(failures ? `\n${failures} module contract check(s) failed` : `\nAll module contract checks passed (${checked} imports)`);
process.exit(failures ? 1 : 0);

#!/usr/bin/env node
/**
 * Portable build: the app as plain files next to the official node.exe.
 *
 * No PE rewriting, no SEA blob, no self-extracting setup — which also means no
 * way for the Windows loader to reject it. The launcher sets FREEDRIVE_HOME so
 * the app reads its UI, engine and metadata straight from the folder.
 *
 *   node scripts/build-portable.mjs            # → dist/FreeDrive-<v>-Portable-win-x64.zip
 */
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import * as esbuild from 'esbuild';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
const version = pkg.version;

const distDir = path.join(root, 'dist');
const workDir = path.join(root, '.build', 'portable');
const stage = path.join(workDir, `FreeDrive-${version}`);
const uiDir = path.join(root, 'app', 'src', 'renderer');
const nodeExe = path.join(root, 'vendor', 'win', 'node.exe');
const rcloneExe = path.join(root, 'vendor', 'engine', 'rclone.exe');
const zipPath = path.join(distDir, `FreeDrive-${version}-Portable-win-x64.zip`);

const human = (n) => `${(n / 1024 / 1024).toFixed(1)} MB`;
const step = (t) => console.log(`\n▸ ${t}`);
const fail = (message) => {
  console.error(`\n✖ ${message}`);
  process.exit(1);
};

for (const required of [nodeExe, rcloneExe]) {
  if (!fs.existsSync(required)) fail(`${path.relative(root, required)} is missing — run \`npm run vendor\` first.`);
}

fs.rmSync(workDir, { recursive: true, force: true });
fs.mkdirSync(distDir, { recursive: true });
for (const dir of ['ui', 'engine', 'meta', 'notice']) fs.mkdirSync(path.join(stage, dir), { recursive: true });

/* --------------------------------------------------------------- the bundle */
step('Bundling the backend');
await esbuild.build({
  entryPoints: [path.join(root, 'app', 'src', 'main', 'index.js')],
  bundle: true,
  platform: 'node',
  format: 'cjs',
  target: 'node22',
  outfile: path.join(stage, 'main.cjs'),
  minify: false,
  legalComments: 'none',
  logLevel: 'warning',
  define: { 'process.env.FREEDRIVE_BUILD': JSON.stringify('portable') },
});
console.log(`main.cjs ${human(fs.statSync(path.join(stage, 'main.cjs')).size)}`);

/* ------------------------------------------------------------------- assets */
step('Copying assets');
const uiFiles = ['index.html', 'styles.css', 'app.js', 'logo.png', 'logo.svg', 'favicon.ico', 'app-icon.png'];
for (const file of uiFiles) {
  const from = path.join(uiDir, file);
  if (fs.existsSync(from)) fs.copyFileSync(from, path.join(stage, 'ui', file));
}
const gz = zlib.gzipSync(fs.readFileSync(rcloneExe), { level: 9 });
fs.writeFileSync(path.join(stage, 'engine', 'rclone.exe.gz'), gz);
console.log(`engine ${human(gz.length)} compressed`);

fs.writeFileSync(
  path.join(stage, 'meta', 'version.json'),
  `${JSON.stringify(
    {
      version,
      build: new Date(
        (process.env.SOURCE_DATE_EPOCH ? Number(process.env.SOURCE_DATE_EPOCH) : Date.now() / 1000) * 1000,
      )
        .toISOString()
        .slice(0, 19)
        .replace('T', ' '),
      node: process.versions.node,
      engine: 'rclone (npm rclone-static-win32)',
      flavour: 'portable',
    },
    null,
    2,
  )}\n`,
);

const notice = path.join(root, 'THIRD_PARTY_NOTICES.md');
fs.copyFileSync(notice, path.join(stage, 'notice', 'THIRD_PARTY_NOTICES.md'));

/* ------------------------------------------------------------------ runtime */
step('Adding the runtime and launchers');
fs.copyFileSync(nodeExe, path.join(stage, 'node.exe'));
console.log(`node.exe ${human(fs.statSync(nodeExe).size)}`);

fs.writeFileSync(
  path.join(stage, 'FreeDrive.vbs'),
  `' FreeDrive portable launcher — starts the app without a console window.\r
Option Explicit\r
Dim shell, home, fso\r
Set shell = CreateObject("WScript.Shell")\r
Set fso = CreateObject("Scripting.FileSystemObject")\r
home = fso.GetParentFolderName(WScript.ScriptFullName) & "\\"\r
shell.Environment("PROCESS")("FREEDRIVE_HOME") = home\r
shell.CurrentDirectory = home\r
shell.Run """" & home & "node.exe"" """ & home & "main.cjs""", 0, False\r
`,
);

fs.writeFileSync(
  path.join(stage, 'FreeDrive.cmd'),
  `@echo off\r
rem Start FreeDrive without a console window.\r
start "" wscript.exe "%~dp0FreeDrive.vbs"\r
`,
);

fs.writeFileSync(
  path.join(stage, 'FreeDrive (debug).cmd'),
  `@echo off\r
rem Same app, but keeps the console open so errors are visible.\r
set "FREEDRIVE_HOME=%~dp0"\r
cd /d "%~dp0"\r
"%~dp0node.exe" "%~dp0main.cjs" %*\r
pause\r
`,
);

fs.writeFileSync(
  path.join(stage, 'Create desktop shortcut.cmd'),
  `@echo off\r
setlocal\r
set "HERE=%~dp0"\r
powershell -NoProfile -ExecutionPolicy Bypass -Command ^\r
  "$s=(New-Object -ComObject WScript.Shell).CreateShortcut([Environment]::GetFolderPath('Desktop')+'\\\\FreeDrive.lnk');" ^\r
  "$s.TargetPath='%HERE%FreeDrive.cmd';" ^\r
  "$s.WorkingDirectory='%HERE%';" ^\r
  "$s.IconLocation='%HERE%ui\\\\app-icon.png';" ^\r
  "$s.Description='FreeDrive by Analoggeek';" ^\r
  "$s.Save();" ^\r
  "Write-Host 'Shortcut created on the desktop.'"\r
pause\r
`,
);

fs.writeFileSync(
  path.join(stage, 'README.txt'),
  `FreeDrive ${version} — portable build (Windows 10/11 x64)\r
=====================================================\r
\r
1. Unpack this whole folder somewhere permanent, e.g. C:\\FreeDrive\r
2. Double-click FreeDrive.cmd\r
\r
Nothing is written outside this folder except your data in\r
%LOCALAPPDATA%\\FreeDrive (settings, cache, logs).\r
\r
Other files:\r
  FreeDrive (debug).cmd        starts with a visible console — use this if\r
                               nothing seems to happen, it prints the error\r
  Create desktop shortcut.cmd  puts a shortcut on your desktop\r
\r
Requirements: 64-bit Windows 10 or 11. There is no 32-bit build.\r
\r
FreeDrive is proprietary software (c) 2026 Analoggeek — all rights reserved.\r
See LICENSE in the repository. Third-party notices are in notice/.\\r
`.replace(/\n/g, '\r\n'),
);

/* ---------------------------------------------------------------------- zip */
step('Zipping');
const generated = [];
(function walk(dir, prefix = '') {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full, `${prefix}${entry.name}/`);
    else generated.push(`${prefix}${entry.name}`);
  }
})(stage);

const python = `
import zipfile, os, sys
root, out = sys.argv[1], sys.argv[2]
with zipfile.ZipFile(out, 'w', zipfile.ZIP_DEFLATED, compresslevel=6) as z:
    for base, _, files in os.walk(root):
        for name in sorted(files):
            full = os.path.join(base, name)
            z.write(full, os.path.relpath(full, os.path.dirname(root)))
print('entries', len(zipfile.ZipFile(out).namelist()))
`;
execFileSync('python3', ['-c', python, stage, zipPath], { stdio: 'inherit' });

const size = fs.statSync(zipPath).size;
console.log(`\n✔ ${path.relative(root, zipPath)}`);
console.log(`  size    ${human(size)}`);
console.log(`  files   ${generated.length}`);
console.log(`  version ${version}`);

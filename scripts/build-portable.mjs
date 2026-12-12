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
import crypto from 'node:crypto';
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
const zipPath = path.join(distDir, 'FreeDrive-Portable-win-x64.zip');   // stable download name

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
const uiFiles = ['index.html', 'styles.css', 'brand-logos.js', 'app.js', 'logo.png', 'logo.svg', 'favicon.ico', 'app-icon.png'];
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
If Not fso.FileExists(home & "node.exe") Then\r
  MsgBox "node.exe is missing from this folder." & vbCrLf & vbCrLf & _\r
    "The archive did not extract completely. Unzip the whole folder again, or run Diagnose.cmd.", _\r
    vbExclamation, "FreeDrive"\r
  WScript.Quit 1\r
End If\r
If Not fso.FileExists(home & "main.cjs") Then\r
  MsgBox "main.cjs is missing from this folder." & vbCrLf & vbCrLf & _\r
    "The archive did not extract completely. Unzip the whole folder again.", _\r
    vbExclamation, "FreeDrive"\r
  WScript.Quit 1\r
End If\r
shell.Environment("PROCESS")("FREEDRIVE_HOME") = home\r
shell.CurrentDirectory = home\r
shell.Run """" & home & "node.exe"" """ & home & "main.cjs""", 0, False\r
`,
);

fs.writeFileSync(
  path.join(stage, 'FreeDrive.cmd'),
  `@echo off\r
rem Start FreeDrive without a console window.\r
if /i "%PROCESSOR_ARCHITECTURE%"=="x86" if not defined PROCESSOR_ARCHITEW6432 (\r
  echo.\r
  echo   FreeDrive needs 64-bit Windows 10 or 11.\r
  echo   This PC is running 32-bit Windows, so the bundled 64-bit runtime cannot start.\r
  echo.\r
  echo   Run "Diagnose.cmd" for details you can send to the developer.\r
  echo.\r
  pause\r
  exit /b 1\r
)\r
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

// The shortcut needs a real .ico so Explorer draws the logo instead of a generic script glyph.
const iconSource = path.join(root, 'app', 'build', 'icon.ico');
if (fs.existsSync(iconSource)) {
  fs.copyFileSync(iconSource, path.join(stage, 'FreeDrive.ico'));
} else {
  console.warn('  ! app/build/icon.ico missing — run `npm run icons` first (shortcut will use a default icon)');
}

fs.writeFileSync(
  path.join(stage, 'Create desktop shortcut.cmd'),
  `@echo off\r
setlocal\r
set "HERE=%~dp0"\r
powershell -NoProfile -ExecutionPolicy Bypass -Command ^\r
  "$s=(New-Object -ComObject WScript.Shell).CreateShortcut([Environment]::GetFolderPath('Desktop')+'\\\\FreeDrive.lnk');" ^\r
  "$s.TargetPath='%HERE%FreeDrive.cmd';" ^\r
  "$s.WorkingDirectory='%HERE%';" ^\r
  "$s.IconLocation='%HERE%FreeDrive.ico';" ^\r
  "$s.Description='FreeDrive by Analoggeek';" ^\r
  "$s.Save();" ^\r
  "Write-Host 'Shortcut created on the desktop.'"\r
pause\r
`,
);

fs.writeFileSync(
  path.join(stage, 'Diagnose.cmd'),
  `@echo off\r
setlocal\r
set "HERE=%~dp0"\r
echo ============================================\r
echo  FreeDrive ${version} — environment report\r
echo ============================================\r
echo.\r
powershell -NoProfile -ExecutionPolicy Bypass -Command ^\r
  "$os = [Environment]::OSVersion.Version; $ok = ($os.Major -ge 10); Write-Host ('Windows      : ' + (Get-CimInstance Win32_OperatingSystem).Caption + ' build ' + $os.Build + '  ' + $(if($ok){'supported'}else{'NOT SUPPORTED - FreeDrive needs Windows 10 or 11'}));" ^\r
  "Write-Host ('Architecture : ' + $env:PROCESSOR_ARCHITECTURE + ' (64-bit OS: ' + [Environment]::Is64BitOperatingSystem + ')');" ^\r
  "Write-Host ('PowerShell   : ' + $PSVersionTable.PSVersion);" ^\r
  "$f=Join-Path '%HERE%' 'node.exe'; if(Test-Path $f){Write-Host ('node.exe     : ' + (& $f --version) + '  ' + [math]::Round((Get-Item $f).Length/1MB,1) + ' MB')}else{Write-Host 'node.exe     : MISSING — the archive did not extract completely'};" ^\r
  "$g=Join-Path '%HERE%' 'main.cjs'; if(Test-Path $g){Write-Host ('main.cjs     : ' + (Get-FileHash $g -Algorithm SHA256).Hash)}else{Write-Host 'main.cjs     : MISSING'};" ^\r
  "$w=Get-Service -Name WinFsp -ErrorAction SilentlyContinue; if($w){Write-Host 'WinFsp       : installed'}else{Write-Host 'WinFsp       : not installed (FreeDrive offers to install it on first mount)'};" ^\r
  "$installed = Join-Path $env:LOCALAPPDATA 'Programs\\FreeDrive'; if (Test-Path $installed) { $j = Join-Path $installed 'install.json'; if (Test-Path $j) { Write-Host ('installed    : ' + (Get-Content $j -Raw | ConvertFrom-Json).version + '  (' + $installed + ')') } else { Write-Host ('installed    : present but never completed a setup  (' + $installed + ')') } } else { Write-Host 'installed    : none' };"\r
  "$lnks = @((Join-Path ([Environment]::GetFolderPath('Desktop')) 'FreeDrive.lnk'), (Join-Path ([Environment]::GetFolderPath('Programs')) 'FreeDrive.lnk')) | Where-Object { Test-Path $_ };" ^\r
  "if (-not $lnks) { Write-Host 'shortcuts    : none' } else { foreach ($l in $lnks) { $t = (New-Object -ComObject WScript.Shell).CreateShortcut($l).TargetPath; if (Test-Path $t) { Write-Host ('shortcuts    : ok -> ' + $t) } else { Write-Host ('shortcuts    : BROKEN -> ' + $t) } } };\r
echo.\r
echo ---- what the last start reported ----------------------------\r
powershell -NoProfile -ExecutionPolicy Bypass -Command ^\r
  "$d = Join-Path $env:LOCALAPPDATA 'FreeDrive\\logs';" ^\r
  "$e = Join-Path $d 'last-error.txt';" ^\r
  "if (Test-Path $e) { Write-Host 'last error:'; Get-Content $e | Select-Object -Last 20 } else { Write-Host 'last error: none recorded' };" ^\r
  "$l = Get-ChildItem $d -Filter '*.log' -ErrorAction SilentlyContinue | Sort-Object LastWriteTime -Descending | Select-Object -First 1;" ^\r
  "if ($l) { Write-Host ''; Write-Host ('log tail: ' + $l.FullName); Get-Content $l.FullName | Select-Object -Last 12 }"\r
echo.\r
echo Saving the same information to freedrive-report.txt ...\r
powershell -NoProfile -ExecutionPolicy Bypass -Command ^\r
  "$out = Join-Path '%HERE%' 'freedrive-report.txt';" ^\r
  "$lines = @('FreeDrive report', ('date: ' + (Get-Date).ToString('s')), ('windows: ' + (Get-CimInstance Win32_OperatingSystem).Caption + ' build ' + [Environment]::OSVersion.Version.Build), ('release: ' + [Environment]::OSVersion.Version.ToString()), ('arch: ' + $env:PROCESSOR_ARCHITECTURE + ' 64bitOS=' + [Environment]::Is64BitOperatingSystem), ('powershell: ' + $PSVersionTable.PSVersion), ('here: ' + '%HERE%'));" ^\r
  "$e = Join-Path $env:LOCALAPPDATA 'FreeDrive\\logs\\last-error.txt'; if (Test-Path $e) { $lines += ''; $lines += '--- last-error.txt ---'; $lines += (Get-Content $e) };" ^\r
  "$d = Join-Path $env:LOCALAPPDATA 'FreeDrive\\logs'; $l = Get-ChildItem $d -Filter '*.log' -ErrorAction SilentlyContinue | Sort-Object LastWriteTime -Descending | Select-Object -First 1; if ($l) { $lines += ''; $lines += ('--- log tail: ' + $l.Name + ' ---'); $lines += (Get-Content $l.FullName | Select-Object -Last 15) };" ^\r
  "Set-Content -Path $out -Value $lines -Encoding utf8; Write-Host ('written: ' + $out)"\r
echo.\r
echo Send freedrive-report.txt (it is in this folder) if you need help:\r
echo github.com/Analoggeek/FreeDrive/issues\r
echo.\r
pause\r
`,
);

fs.writeFileSync(
  path.join(stage, 'Remove old install.cmd'),
  `@echo off\r
setlocal\r
echo ============================================\r
echo  Remove a previous FreeDrive installation\r
echo ============================================\r
echo.\r
echo This deletes:\r
echo   %%LOCALAPPDATA%%\\Programs\\FreeDrive   (the installed copy and its old build)\r
echo   the FreeDrive shortcuts and the uninstall entry\r
echo Your cloud accounts, settings and logs in %%LOCALAPPDATA%%\\FreeDrive are NOT touched.\r
echo.\r
choice /c yn /m "Continue"
if errorlevel 2 goto :done\r
echo.\r
powershell -NoProfile -ExecutionPolicy Bypass -Command ^\r
  "$dir = Join-Path $env:LOCALAPPDATA 'Programs\\FreeDrive';" ^\r
  "if (Test-Path $dir) { Remove-Item -LiteralPath $dir -Recurse -Force -ErrorAction SilentlyContinue; Write-Host ('removed ' + $dir) } else { Write-Host 'no installed copy found' };" ^\r
  "$lnk = @((Join-Path ([Environment]::GetFolderPath('Desktop')) 'FreeDrive.lnk'), (Join-Path ([Environment]::GetFolderPath('Programs')) 'FreeDrive.lnk'));" ^\r
  "foreach ($l in $lnk) { if (Test-Path $l) { Remove-Item -LiteralPath $l -Force -ErrorAction SilentlyContinue; Write-Host ('removed ' + $l) } };" ^\r
  "Remove-Item 'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\FreeDrive' -Recurse -Force -ErrorAction SilentlyContinue;"\r
echo.\r
echo Done. Now start FreeDrive again with FreeDrive.cmd, or run the new Setup .exe.\r
:done\r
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
  Remove old install.cmd       deletes a previous installed copy and its shortcuts\r
  Diagnose.cmd                 prints Windows version, architecture, file hashes\r
                               hashes — run it if FreeDrive will not start\r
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

/*
 * Deterministic ZIP writer — no external tools, works identically on Windows, macOS and Linux
 * (the Windows CI runner has no `python3`, and `Compress-Archive` is not reproducible).
 */
const zipEpoch = Number(process.env.SOURCE_DATE_EPOCH || 1764806400);
const dosDate = (() => {
  const d = new Date(zipEpoch * 1000);
  const year = Math.max(d.getUTCFullYear(), 1980);
  return {
    time: ((d.getUTCHours() << 11) | (d.getUTCMinutes() << 5) | (d.getUTCSeconds() >> 1)) & 0xffff,
    date: (((year - 1980) << 9) | ((d.getUTCMonth() + 1) << 5) | d.getUTCDate()) & 0xffff,
  };
})();

function crc32(buf) {
  let crc = 0xffffffff;
  for (let i = 0; i < buf.length; i += 1) {
    crc ^= buf[i];
    for (let bit = 0; bit < 8; bit += 1) crc = (crc >>> 1) ^ (0xedb88320 & -(crc & 1));
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function zipDirectory(dir, prefix) {
  const files = [];
  (function walk(current, rel) {
    const entries = fs.readdirSync(current, { withFileTypes: true })
      .sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
    for (const entry of entries) {
      const full = path.join(current, entry.name);
      if (entry.isDirectory()) walk(full, `${rel}${entry.name}/`);
      else files.push({ name: `${prefix}${rel}${entry.name}`, full });
    }
  })(dir, '');

  const locals = [];
  const central = [];
  let offset = 0;

  for (const file of files) {
    const raw = fs.readFileSync(file.full);
    const deflated = zlib.deflateRawSync(raw, { level: 6 });
    const stored = deflated.length >= raw.length;
    const data = stored ? raw : deflated;
    const name = Buffer.from(file.name, 'utf8');
    const crc = crc32(raw);

    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(stored ? 10 : 20, 4);
    local.writeUInt16LE(0x0800, 6);          // UTF-8 names
    local.writeUInt16LE(stored ? 0 : 8, 8);  // 0 = stored, 8 = deflate
    local.writeUInt16LE(dosDate.time, 10);
    local.writeUInt16LE(dosDate.date, 12);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(data.length, 18);
    local.writeUInt32LE(raw.length, 22);
    local.writeUInt16LE(name.length, 26);
    local.writeUInt16LE(0, 28);
    locals.push(local, name, data);

    const dir = Buffer.alloc(46);
    dir.writeUInt32LE(0x02014b50, 0);
    dir.writeUInt16LE(20, 4);
    dir.writeUInt16LE(stored ? 10 : 20, 6);
    dir.writeUInt16LE(0x0800, 8);
    dir.writeUInt16LE(stored ? 0 : 8, 10);
    dir.writeUInt16LE(dosDate.time, 12);
    dir.writeUInt16LE(dosDate.date, 14);
    dir.writeUInt32LE(crc, 16);
    dir.writeUInt32LE(data.length, 20);
    dir.writeUInt32LE(raw.length, 24);
    dir.writeUInt16LE(name.length, 28);
    dir.writeUInt16LE(0, 30);
    dir.writeUInt16LE(0, 32);
    dir.writeUInt16LE(0, 34);
    dir.writeUInt16LE(0, 36);
    dir.writeUInt32LE(0, 38);
    dir.writeUInt32LE(offset, 42);
    central.push(dir, name);

    offset += local.length + name.length + data.length;
  }

  const centralBuf = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(0, 4);
  end.writeUInt16LE(0, 6);
  end.writeUInt16LE(files.length, 8);
  end.writeUInt16LE(files.length, 10);
  end.writeUInt32LE(centralBuf.length, 12);
  end.writeUInt32LE(offset, 16);
  end.writeUInt16LE(0, 20);

  fs.writeFileSync(zipPath, Buffer.concat([...locals, centralBuf, end]));
  return files.length;
}

const zipped = zipDirectory(stage, `FreeDrive-${version}/`);
console.log(`  entries ${zipped}`);

const zipBytes = fs.readFileSync(zipPath);
fs.writeFileSync(`${zipPath}.sha256`, `${crypto.createHash('sha256').update(zipBytes).digest('hex')}  ${path.basename(zipPath)}\n`);

const size = fs.statSync(zipPath).size;
console.log(`\n✔ ${path.relative(root, zipPath)}`);
console.log(`  size    ${human(size)}`);
console.log(`  files   ${generated.length}`);
console.log(`  version ${version}`);

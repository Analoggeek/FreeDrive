'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { paths } = require('./paths');
const { run, powershell, launchDetached, psQuote, lookupOnPath } = require('./util');
const { log } = require('./store');

const WINFSP_VERSION = '2.2.26323';
const WINFSP_URL = `https://github.com/winfsp/winfsp/releases/download/v2.2/winfsp-${WINFSP_VERSION}.msi`;
const WINFSP_PUBLISHER = 'WinFsp';
const WINFSP_DOWNLOAD_URL = 'https://winfsp.dev/rel/';
const WINFSP_WINGET_ID = 'WinFsp.WinFsp';

const BROWSER_CANDIDATES = [
  path.join(process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)', 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
  path.join(process.env.ProgramFiles || 'C:\\Program Files', 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
  path.join(process.env.ProgramFiles || 'C:\\Program Files', 'Google', 'Chrome', 'Application', 'chrome.exe'),
  path.join(process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)', 'Google', 'Chrome', 'Application', 'chrome.exe'),
];

function findBrowser() {
  for (const candidate of BROWSER_CANDIDATES) {
    try {
      if (fs.existsSync(candidate)) return candidate;
    } catch { /* ignore */ }
  }
  return null;
}

/**
 * Show a blocking message box even when the process has no console.
 * A GUI-subsystem executable that dies on a missing file otherwise looks like "nothing happened".
 */
async function showFatalError(title, message) {
  const body = String(message).slice(0, 1800);
  try {
    await powershell(
      'Add-Type -AssemblyName System.Windows.Forms; ' +
      `[System.Windows.Forms.MessageBox]::Show(${psQuote(body)}, ${psQuote(title)}, 'OK', 'Error') | Out-Null`,
      { timeout: 120000 },
    );
    return true;
  } catch { /* fall through */ }
  try {
    // mshta needs no PowerShell policy and no .NET assembly load.
    const uri = `javascript:alert(${JSON.stringify(`${title}\n\n${body}`)})`;
    launchDetached('mshta.exe', [uri]);
    return true;
  } catch {
    return false;
  }
}

/** Open the FreeDrive dashboard as its own window (Edge/Chrome app mode). */
function openAppWindow(url, { profile = 'app', size = '1440,940' } = {}) {
  const browser = findBrowser();
  if (!browser) {
    // Last resort: the default browser in a normal tab.
    try {
      return launchDetached('cmd.exe', ['/c', 'start', '', url]);
    } catch (error) {
      log('ui', `Could not open the dashboard: ${error.message}`);
      return false;
    }
  }
  const userDataDir = path.join(paths.browserProfile, profile);
  try {
    fs.mkdirSync(userDataDir, { recursive: true });
  } catch { /* ignore */ }
  const args = [
    `--app=${url}`,
    `--window-size=${size}`,
    `--user-data-dir=${userDataDir}`,
    '--no-first-run',
    '--no-default-browser-check',
    '--disable-features=Translate,MediaRouter',
    '--disable-background-mode',
  ];
  return launchDetached(browser, args);
}

/**
 * Launch the browser for a "sign in and hand me the session" flow.
 * Remote debugging is enabled so FreeDrive can copy the resulting cookies.
 */
function openAuthWindow(url, port, { profile = 'auth', size = '1080,820' } = {}) {
  const browser = findBrowser();
  if (!browser) throw new Error('Microsoft Edge or Google Chrome is required for browser sign-in.');
  const userDataDir = path.join(paths.browserProfile, profile);
  fs.mkdirSync(userDataDir, { recursive: true });
  const args = [
    `--app=${url}`,
    `--window-size=${size}`,
    `--user-data-dir=${userDataDir}`,
    `--remote-debugging-port=${port}`,
    '--remote-allow-origins=*',
    '--no-first-run',
    '--no-default-browser-check',
  ];
  launchDetached(browser, args);
  return browser;
}

/**
 * Open a URL in a signed-in browser window with a brand-new profile.
 * A fresh profile means the provider shows its account picker instead of
 * silently reusing the last session — essential for multi-account setups.
 */
function openSignInWindow(url, profile = `signin-${Date.now().toString(36)}`, size = '1000,760', { debugPort = 0 } = {}) {
  if (!/^https?:\/\//i.test(String(url || ''))) throw new Error('A sign-in window needs an http(s) address.');
  const browser = findBrowser();
  const userDataDir = path.join(paths.browserProfile, profile);
  try {
    fs.mkdirSync(userDataDir, { recursive: true });
  } catch { /* ignore */ }
  if (!browser) {
    // No Chromium: fall back to the default browser.
    return launchDetached('cmd.exe', ['/c', 'start', '', url]);
  }
  const args = [
    `--app=${url}`,
    `--window-size=${size}`,
    `--user-data-dir=${userDataDir}`,
    '--no-first-run',
    '--no-default-browser-check',
  ];
  if (debugPort) {
    args.push(`--remote-debugging-port=${debugPort}`, '--remote-allow-origins=*');
  }
  launchDetached(browser, args);
  return profile;
}

/** Delete throw-away sign-in profiles once they are no longer needed. */
function clearSignInProfiles(keep = []) {
  const base = paths.browserProfile;
  try {
    for (const entry of fs.readdirSync(base)) {
      if (!entry.startsWith('signin-')) continue;
      if (keep.includes(entry)) continue;
      fs.rmSync(path.join(base, entry), { recursive: true, force: true });
    }
  } catch { /* ignore */ }
}

/* --------------------------------------------------------------- drive letters */

let lettersCache = { at: 0, value: null };
let winfspCache = { at: 0, value: null };

async function usedDriveLetters({ fresh = false } = {}) {
  if (!paths.isWindows) return ['C'];
  if (!fresh && lettersCache.value && Date.now() - lettersCache.at < 12_000) return lettersCache.value;
  const res = await powershell("(Get-PSDrive -PSProvider FileSystem | Select-Object -ExpandProperty Name) -join ','", { timeout: 15000 });
  const letters = res.stdout
    .trim()
    .split(',')
    .map((l) => l.trim().toUpperCase())
    .filter((l) => /^[A-Z]$/.test(l));
  lettersCache = { at: Date.now(), value: letters };
  return letters;
}

async function mountPointInUse(mountPoint) {
  if (!mountPoint) return false;
  if (/^[A-Za-z]:$/.test(mountPoint)) {
    const used = await usedDriveLetters();
    return used.includes(mountPoint[0].toUpperCase());
  }
  try {
    return fs.existsSync(mountPoint) && fs.readdirSync(mountPoint).length > 0;
  } catch {
    return false;
  }
}

/** Preferred letters, in the order most people want them. */
async function suggestLetters(count = 6) {
  const used = new Set(await usedDriveLetters());
  const preferred = ['F', 'G', 'H', 'I', 'J', 'K', 'L', 'M', 'N', 'O', 'P', 'Q', 'R', 'S', 'T', 'U', 'V', 'W', 'X', 'Y', 'Z'];
  const free = preferred.filter((l) => !used.has(l));
  const out = [];
  for (let i = 0; i < count; i += 1) out.push(free[i] || '');
  return { free, suggestions: out };
}

/* -------------------------------------------------------------------- WinFsp */

async function winfspStatus({ fresh = false } = {}) {
  if (!paths.isWindows) return { installed: false, version: null, source: 'unsupported' };
  if (!fresh && winfspCache.value && Date.now() - winfspCache.at < 20_000) return winfspCache.value;
  const res = await powershell(
    [
      "$paths = @('HKLM:\\SOFTWARE\\WOW6432Node\\WinFsp','HKLM:\\SOFTWARE\\WinFsp')",
      '$found = $null',
      'foreach ($p in $paths) { if (Test-Path $p) { $found = Get-ItemProperty $p; break } }',
      'if ($found) { "REG|" + $found.InstallDir + "|" + $found.SxsVersion } else { "NONE" }',
    ].join('; '),
    { timeout: 20000 },
  );
  const text = res.stdout.trim();
  if (text.startsWith('REG|')) {
    const [, dir, version] = text.split('|');
    winfspCache = { at: Date.now(), value: { installed: true, version: version || null, installDir: dir, source: 'registry' } };
    return winfspCache.value;
  }
  for (const base of [process.env['ProgramFiles(x86)'], process.env.ProgramFiles]) {
    if (!base) continue;
    const dll = path.join(base, 'WinFsp', 'bin', 'winfsp-x64.dll');
    if (fs.existsSync(dll)) {
      winfspCache = { at: Date.now(), value: { installed: true, version: null, installDir: path.dirname(dll), source: 'filesystem' } };
      return winfspCache.value;
    }
  }
  winfspCache = { at: Date.now(), value: { installed: false, version: null, source: 'missing' } };
  return winfspCache.value;
}

/** Download the official, signed WinFsp installer and let the user approve UAC. */
/** Open the official WinFsp page — the manual escape hatch when elevation is refused. */
async function openWinFspDownload() {
  try {
    launchDetached('cmd.exe', ['/c', 'start', '', WINFSP_DOWNLOAD_URL]);
    return true;
  } catch {
    return false;
  }
}

function describeMsiCode(code) {
  const known = {
    0: 'installed',
    1602: 'the installer was cancelled',
    1603: 'a fatal error occurred during installation',
    1618: 'another installation is already running — close it and retry',
    1625: 'Windows blocked the installation (policy)',
    1633: 'this platform is not supported by the WinFsp package',
    1641: 'installed (a restart is pending)',
    3010: 'installed (a restart is required)',
  };
  return known[code] || null;
}

/**
 * Install WinFsp. Three strategies, in the order most likely to succeed on a normal Windows 11 box:
 *   1. winget (App Installer ships with Windows 11, handles its own elevation prompt)
 *   2. the official signed MSI through msiexec -Verb RunAs (UAC prompt)
 *   3. the same MSI without RunAs, for the case where FreeDrive is already elevated
 */
async function installWinFsp(onProgress = () => {}) {
  if (!paths.isWindows) throw new Error('WinFsp can only be installed on Windows.');
  const current = await winfspStatus({ fresh: true });
  if (current.installed) return current;

  const failures = [];

  // 1 — winget
  const winget = lookupOnPath('winget.exe') || lookupOnPath('winget');
  if (winget) {
    onProgress({ phase: 'install', percent: 5, label: 'Installing WinFsp with winget' });
    const result = await run(winget, [
      'install', '--id', WINFSP_WINGET_ID, '--exact', '--silent',
      '--accept-package-agreements', '--accept-source-agreements', '--disable-interactivity',
    ], { timeout: 600000 });
    const afterWinget = await winfspStatus({ fresh: true });
    if (afterWinget.installed) {
      log('winfsp', 'WinFsp installed through winget');
      return afterWinget;
    }
    failures.push(`winget exited ${result.code}${result.stderr ? `: ${result.stderr.trim().split('\n').slice(-1)[0]}` : ''}`);
    log('winfsp', `winget could not install WinFsp (${result.code})`);
  }

  // 2/3 — official MSI
  onProgress({ phase: 'download', percent: 0, label: 'Downloading WinFsp' });
  const res = await fetch(WINFSP_URL, { headers: { 'user-agent': 'FreeDrive' } });
  if (!res.ok || !res.body) {
    throw new Error(
      `Could not download the WinFsp installer (HTTP ${res.status}). ` +
      `Install it manually from ${WINFSP_DOWNLOAD_URL} and press Install driver again.`,
    );
  }
  const total = Number(res.headers.get('content-length') || 0);
  const chunks = [];
  let received = 0;
  for await (const chunk of res.body) {
    chunks.push(chunk);
    received += chunk.length;
    if (total) onProgress({ phase: 'download', percent: Math.round((received / total) * 100), label: 'Downloading WinFsp' });
  }
  const msi = path.join(paths.tempDir, `winfsp-${WINFSP_VERSION}.msi`);
  fs.mkdirSync(path.dirname(msi), { recursive: true });
  fs.writeFileSync(msi, Buffer.concat(chunks));

  onProgress({ phase: 'verify', percent: 100, label: 'Verifying the signature' });
  const check = await powershell(
    `$s = Get-AuthenticodeSignature -LiteralPath ${psQuote(msi)}; "$($s.Status)|$($s.SignerCertificate.Subject)"`,
    { timeout: 60000 },
  );
  const [status, subject] = String(check.stdout).trim().split('|');
  if (status !== 'Valid' || !String(subject).includes(WINFSP_PUBLISHER)) {
    log('winfsp', `Signature check: status=${status} subject=${subject}`);
    throw new Error(
      `The downloaded WinFsp installer failed its signature check (${status || 'unknown'}). ` +
      `Download it yourself from ${WINFSP_DOWNLOAD_URL}, then press Install driver again.`,
    );
  }

  onProgress({ phase: 'install', percent: 100, label: 'Approve the Windows administrator prompt' });
  const attempt = await powershell(
    [
      `$p = Start-Process -FilePath msiexec.exe -ArgumentList '/i', ${psQuote(msi)}, '/qn', '/norestart' -Verb RunAs -Wait -PassThru -ErrorAction Stop`,
      'if ($p) { "code=$($p.ExitCode)" } else { "code=-1" }',
    ].join('; '),
    { timeout: 600000 },
  );
  let code = Number((String(attempt.stdout).match(/code=(-?\d+)/) || [])[1] ?? -1);
  if (attempt.code !== 0 && !Number.isFinite(code)) code = -1;

  if (![0, 1641, 3010].includes(code)) {
    // 3 — no RunAs: works when FreeDrive itself was started elevated.
    const direct = await run('msiexec.exe', ['/i', msi, '/qn', '/norestart'], { timeout: 600000 });
    if ([0, 1641, 3010].includes(direct.code)) code = direct.code;
    else {
      failures.push(`msiexec ${describeMsiCode(code) || `code ${code}`}`);
    }
  }

  const after = await winfspStatus({ fresh: true });
  if (after.installed) {
    try { fs.rmSync(msi, { force: true }); } catch { /* ignore */ }
    log('winfsp', 'WinFsp installed');
    return after;
  }

  throw new Error(
    `WinFsp could not be installed (${failures.join('; ') || 'the installer did not finish'}). ` +
    `Approve the administrator prompt when Windows shows it, or install WinFsp once by hand from ` +
    `${WINFSP_DOWNLOAD_URL} and then press Install driver again.`,
  );
}

/* ---------------------------------------------------------- shell integration */

async function openInExplorer(target) {
  if (!target) return false;
  return launchDetached('explorer.exe', [target]);
}

function vbsString(value) {
  return `"${String(value).replace(/"/g, '""')}"`;
}

/** Build a .vbs that creates one shortcut. WSH is present on every Windows and ignores PowerShell policy. */
function shortcutVbs(shortcutPath, target, args = '', icon = '', workdir = '') {
  return [
    'On Error Resume Next',
    'Set ws = CreateObject("WScript.Shell")',
    `Set sc = ws.CreateShortcut(${vbsString(shortcutPath)})`,
    `sc.TargetPath = ${vbsString(target)}`,
    `sc.Arguments = ${vbsString(args)}`,
    `sc.WorkingDirectory = ${vbsString(workdir || path.dirname(target))}`,
    `sc.IconLocation = ${vbsString(icon || target)}`,
    'sc.Description = "FreeDrive — unlimited cloud drives"',
    'sc.Save',
    'If Err.Number <> 0 Then',
    '  WScript.StdErr.Write "shortcut failed: " & Err.Description',
    '  WScript.Quit 1',
    'End If',
  ].join('\r\n');
}

function shortcutScript(shortcutPath, target, args = '', icon = '', workdir = '') {
  return [
    '$ws = New-Object -ComObject WScript.Shell',
    `$sc = $ws.CreateShortcut(${psQuote(shortcutPath)})`,
    `$sc.TargetPath = ${psQuote(target)}`,
    `$sc.Arguments = ${psQuote(args)}`,
    `$sc.WorkingDirectory = ${psQuote(workdir || path.dirname(target))}`,
    `$sc.IconLocation = ${psQuote(icon || target)}`,
    "$sc.Description = 'FreeDrive — unlimited cloud drives'",
    '$sc.Save()',
  ].join('; ');
}

/** Create a shortcut with wscript; fall back to PowerShell only if WSH is unavailable. */
async function writeShortcut(shortcutPath, target, args = '', icon = '', workdir = '') {
  try {
    fs.mkdirSync(path.dirname(shortcutPath), { recursive: true });
  } catch { /* the .vbs reports the real failure */ }
  const script = path.join(paths.logDir, 'shortcut.vbs');
  try {
    fs.mkdirSync(paths.logDir, { recursive: true });
    fs.writeFileSync(script, shortcutVbs(shortcutPath, target, args, icon, workdir), 'latin1');
    await run('wscript.exe', ['//nologo', script], { timeout: 20000 });
    if (fs.existsSync(shortcutPath)) return true;
  } catch (error) {
    log('win', `wscript shortcut failed: ${error.message}`);
  }
  try {
    await powershell(shortcutScript(shortcutPath, target, args, icon, workdir), { timeout: 20000 });
    return fs.existsSync(shortcutPath);
  } catch (error) {
    log('win', `powershell shortcut failed: ${error.message}`);
    return false;
  }
}

function desktopCandidates() {
  const home = process.env.USERPROFILE || '';
  const oneDrive = process.env.OneDrive || process.env.OneDriveConsumer || process.env.OneDriveCommercial || '';
  const list = [];
  if (oneDrive) list.push(path.join(oneDrive, 'Desktop'));
  list.push(path.join(home, 'Desktop'));
  list.push(path.join(home, 'OneDrive', 'Desktop'));
  const unique = [...new Set(list.filter(Boolean))];
  return unique.filter((candidate) => {
    try { return fs.statSync(candidate).isDirectory(); } catch { return false; }
  });
}

async function desktopPath() {
  const candidates = desktopCandidates();
  if (candidates.length) return candidates[0];
  const home = process.env.USERPROFILE || '';
  try {
    const res = await powershell("[Environment]::GetFolderPath('Desktop')", { timeout: 15000 });
    const value = res.stdout.trim();
    if (value && fs.existsSync(value)) return value;
  } catch { /* fall through */ }
  return path.join(home, 'Desktop');
}

/** A redirected Desktop and the classic one can both exist — put the shortcut where the user looks. */
async function desktopPaths() {
  const candidates = desktopCandidates();
  if (candidates.length) return candidates;
  const single = await desktopPath();
  return single ? [single] : [];
}

async function startMenuPath() {
  const programs = process.env.APPDATA
    ? path.join(process.env.APPDATA, 'Microsoft', 'Windows', 'Start Menu', 'Programs')
    : '';
  if (programs && fs.existsSync(programs)) return path.join(programs, 'FreeDrive');
  try {
    const res = await powershell(
      "Join-Path ([Environment]::GetFolderPath('Programs')) 'FreeDrive'",
      { timeout: 15000 },
    );
    return res.stdout.trim() || (programs ? path.join(programs, 'FreeDrive') : '');
  } catch {
    return programs ? path.join(programs, 'FreeDrive') : '';
  }
}

async function startupPath() {
  const startup = process.env.APPDATA
    ? path.join(process.env.APPDATA, 'Microsoft', 'Windows', 'Start Menu', 'Programs', 'Startup')
    : '';
  if (startup && fs.existsSync(startup)) return startup;
  try {
    const res = await powershell("[Environment]::GetFolderPath('Startup')", { timeout: 15000 });
    return res.stdout.trim() || startup;
  } catch {
    return startup;
  }
}

/**
 * Best-effort .lnk target reader. The target path sits in the LinkInfo/relative-path structures as
 * plain ASCII/UTF-16; scanning for a "X:\...\*.exe" run is enough to decide whether a shortcut is dead.
 */
function readShortcutTarget(link) {
  try {
    const raw = fs.readFileSync(link);
    const ascii = raw.toString('latin1');
    const unicode = raw.toString('utf16le');
    const pattern = /[A-Za-z]:\\[^\u0000-\u001f"<>|*?]{2,240}?\.exe/;
    const match = unicode.match(pattern) || ascii.match(pattern);
    return match ? match[0] : '';
  } catch {
    return '';
  }
}

function removeIfBroken(link) {
  try {
    if (!fs.existsSync(link)) return false;
    const target = readShortcutTarget(link);
    if (target && !fs.existsSync(target)) {
      fs.rmSync(link, { force: true });
      log('win', `Removed a shortcut that pointed at a missing file: ${link} -> ${target}`);
      return true;
    }
  } catch { /* ignore */ }
  return false;
}

async function createShortcuts(exePath, iconPath = '') {
  if (!paths.isWindows) return { ok: false, failures: [] };
  const failures = [];
  const made = [];
  for (const desktop of await desktopPaths()) {
    const link = path.join(desktop, 'FreeDrive.lnk');
    removeIfBroken(link);
    if (await writeShortcut(link, exePath, '', iconPath)) made.push(link);
    else failures.push(desktop);
  }
  const startMenu = await startMenuPath();
  if (startMenu) {
    const link = path.join(startMenu, 'FreeDrive.lnk');
    removeIfBroken(link);
    if (await writeShortcut(link, exePath, '', iconPath)) made.push(link);
    else failures.push(startMenu);
  }
  log('win', `Shortcuts written: ${made.length ? made.join(', ') : 'none'}`);
  return { ok: failures.length === 0, failures, made };
}

async function removeShortcuts() {
  if (!paths.isWindows) return;
  const targets = (await desktopPaths()).map((desktop) => path.join(desktop, 'FreeDrive.lnk'));
  const startMenu = await startMenuPath();
  if (startMenu) targets.push(startMenu);
  for (const target of targets) {
    try {
      fs.rmSync(target, { recursive: true, force: true });
    } catch { /* ignore */ }
    if (fs.existsSync(target)) {
      try {
        await powershell(`Remove-Item -LiteralPath ${psQuote(target)} -Recurse -Force -ErrorAction SilentlyContinue`, { timeout: 15000 });
      } catch { /* ignore */ }
    }
  }
}

async function setStartWithWindows(enabled, exePath) {
  if (!paths.isWindows) return false;
  const startup = await startupPath();
  if (!startup) return false;
  const link = path.join(startup, 'FreeDrive.lnk');
  if (enabled) {
    await writeShortcut(link, exePath, '--background');
  } else {
    await powershell(`Remove-Item -LiteralPath ${psQuote(link)} -Force -ErrorAction SilentlyContinue`, { timeout: 15000 });
  }
  return true;
}

async function writeUninstallEntry(exePath, version) {
  if (!paths.isWindows) return;
  const key = 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\FreeDrive';
  const values = [
    ['DisplayName', 'FreeDrive'],
    ['DisplayVersion', version],
    ['Publisher', 'Analoggeek'],
    ['InstallLocation', paths.installDir],
    ['DisplayIcon', `${exePath},0`],
    ['UninstallString', `"${exePath}" --uninstall`],
    ['NoModify', '1', 'REG_DWORD'],
    ['NoRepair', '1', 'REG_DWORD'],
    ['EstimatedSize', '260000', 'REG_DWORD'],
  ];
  try {
    // reg.exe ships with Windows and is not affected by PowerShell execution policy.
    for (const [name, value, type = 'REG_SZ'] of values) {
      await run('reg.exe', ['add', key, '/v', name, '/t', type, '/d', String(value), '/f'], { timeout: 15000 });
    }
    return;
  } catch (error) {
    log('win', `reg.exe could not write the uninstall entry: ${error.message}`);
  }
  await powershell(
    [
      `$k = ${psQuote(key)}`,
      'New-Item -Path $k -Force | Out-Null',
      ...values.map(([name, value, type = 'REG_SZ']) =>
        `New-ItemProperty -Path $k -Name ${name} -Value ${psQuote(String(value))} -PropertyType ${type === 'REG_DWORD' ? 'DWord' : 'String'} -Force | Out-Null`),
    ].join('; '),
    { timeout: 25000 },
  );
}

async function removeUninstallEntry() {
  if (!paths.isWindows) return;
  try {
    await run('reg.exe', ['delete', 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\FreeDrive', '/f'], { timeout: 15000 });
    return;
  } catch { /* fall through */ }
  await powershell(
    "Remove-Item -Path 'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\FreeDrive' -Recurse -Force -ErrorAction SilentlyContinue",
    { timeout: 15000 },
  );
}

/** Creates the per-user ACLs that keep the rclone config readable only by this user. */
async function lockDownFile(file) {
  if (!paths.isWindows || !fs.existsSync(file)) return;
  const user = process.env.USERNAME;
  if (!user) return;
  await run('icacls.exe', [file, '/inheritance:r', '/grant:r', `${user}:F`], { timeout: 15000 });
}

module.exports = {
  showFatalError,
  findBrowser,
  openAppWindow,
  openAuthWindow,
  openSignInWindow,
  clearSignInProfiles,
  usedDriveLetters,
  mountPointInUse,
  suggestLetters,
  winfspStatus,
  installWinFsp,
  openInExplorer,
  createShortcuts,
  removeShortcuts,
  setStartWithWindows,
  writeUninstallEntry,
  removeUninstallEntry,
  lockDownFile,
  desktopPath,
  desktopPaths,
  readShortcutTarget,
  startMenuPath,
  WINFSP_URL,
  WINFSP_DOWNLOAD_URL,
  openWinFspDownload,
};

'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { paths } = require('./paths');
const store = require('./store');
const installer = require('./installer');

/**
 * Notification-area (system tray) icon.
 *
 * FreeDrive's UI lives in a browser window, so the tray is provided by a tiny
 * WinForms host in PowerShell: one hidden process, a native icon with a real
 * context menu, and no extra dependency. It talks to the local API with the
 * session token and exits by itself when the app is gone.
 */

const TRAY_SCRIPT = String.raw`
param(
  [int]$Port,
  [string]$Token,
  [string]$IconPath,
  [string]$Url
)
$ErrorActionPreference = 'SilentlyContinue'
Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing
[System.Windows.Forms.Application]::EnableVisualStyles()

$headers = @{ 'x-fd-token' = $Token }
$base = "http://127.0.0.1:$Port"

function Call-Api([string]$route) {
  try {
    Invoke-RestMethod -Uri "$base$route" -Method Post -Headers $headers -ContentType 'application/json' -Body '{}' -TimeoutSec 20 | Out-Null
  } catch {}
}

function Get-State {
  try { return Invoke-RestMethod -Uri "$base/api/state" -Headers $headers -TimeoutSec 10 } catch { return $null }
}

$icon = New-Object System.Drawing.Icon($IconPath)
$notify = New-Object System.Windows.Forms.NotifyIcon
$notify.Icon = $icon
$notify.Text = 'FreeDrive'
$notify.Visible = $true

$menu = New-Object System.Windows.Forms.ContextMenuStrip
$menu.ShowImageMargin = $false

$openItem = $menu.Items.Add('Open FreeDrive dashboard')
$openItem.Font = New-Object System.Drawing.Font($openItem.Font, [System.Drawing.FontStyle]::Bold)
$openItem.add_Click({ Start-Process $Url })

$mountItem = $menu.Items.Add('Mount all drives')
$mountItem.add_Click({ Call-Api '/api/mount-all' })

$unmountItem = $menu.Items.Add('Unmount all drives')
$unmountItem.add_Click({ Call-Api '/api/unmount-all' })

[void]$menu.Items.Add((New-Object System.Windows.Forms.ToolStripSeparator))
$statusItem = $menu.Items.Add('Checking status…')
$statusItem.Enabled = $false
[void]$menu.Items.Add((New-Object System.Windows.Forms.ToolStripSeparator))

$quitItem = $menu.Items.Add('Quit FreeDrive')
$quitItem.add_Click({
  Call-Api '/api/quit'
  $notify.Visible = $false
  [System.Windows.Forms.Application]::Exit()
})

$notify.ContextMenuStrip = $menu
$notify.add_DoubleClick({ Start-Process $Url })

$refresh = {
  $state = Get-State
  if ($null -eq $state) {
    $statusItem.Text = 'FreeDrive is not responding'
    return
  }
  $mounted = 0
  $total = 0
  foreach ($drive in $state.data.drives) {
    $total += 1
    if ($drive.runtime.state -eq 'mounted') { $mounted += 1 }
  }
  $statusItem.Text = "$mounted of $total drives mounted"
  $notify.Text = "FreeDrive — $mounted/$total mounted"
}

& $refresh
$timer = New-Object System.Windows.Forms.Timer
$timer.Interval = 15000
$timer.add_Tick($refresh)
$timer.Start()

# Exit when the app disappears.
$watch = New-Object System.Windows.Forms.Timer
$watch.Interval = 30000
$watch.add_Tick({
  try { Invoke-RestMethod -Uri "$base/api/health" -Headers $headers -TimeoutSec 6 | Out-Null }
  catch {
    $notify.Visible = $false
    [System.Windows.Forms.Application]::Exit()
  }
})
$watch.Start()

[System.Windows.Forms.Application]::Run()
$notify.Visible = $false
$notify.Dispose()
`;

let trayProcess = null;
let scriptPath = null;

function trayIconFile() {
  const target = path.join(paths.dataDir, 'tray.ico');
  try {
    if (!fs.existsSync(target)) fs.writeFileSync(target, installer.readAsset('ui/favicon.ico'));
  } catch { /* ignore */ }
  return target;
}

function startTray({ port, token, url }) {
  if (!paths.isWindows) return null;
  if (!store.settings().showTray) return null;
  if (trayProcess) return trayProcess;
  try {
    scriptPath = path.join(paths.dataDir, 'tray.ps1');
    fs.writeFileSync(scriptPath, TRAY_SCRIPT, 'utf8');
    const icon = trayIconFile();
    trayProcess = spawn(
      'powershell.exe',
      ['-NoProfile', '-WindowStyle', 'Hidden', '-ExecutionPolicy', 'Bypass', '-File', scriptPath, '-Port', String(port), '-Token', token, '-IconPath', icon, '-Url', url],
      { windowsHide: true, stdio: 'ignore', detached: false },
    );
    // A missing powershell.exe arrives as an async 'error' event; swallow it so a
    // failed tray never takes the whole app down.
    trayProcess.on('error', (error) => {
      store.log('tray', `Tray host failed: ${error.message}`);
      trayProcess = null;
    });
    trayProcess.on('exit', () => {
      trayProcess = null;
    });
    store.log('tray', 'System tray icon started');
    return trayProcess;
  } catch (error) {
    store.log('tray', `Could not start the tray icon: ${error.message}`);
    return null;
  }
}

function stopTray() {
  if (!trayProcess) return;
  try {
    trayProcess.kill();
  } catch { /* ignore */ }
  trayProcess = null;
}

module.exports = { startTray, stopTray };

<div align="center">

<img src="app/src/renderer/logo.png" width="112" alt="FreeDrive by Analoggeek — mount Google Drive, OneDrive, Dropbox, S3, WebDAV, FTP and SFTP as Windows drive letters" />

# FreeDrive

**Every cloud account, a real drive letter on Windows.**

### by [Analoggeek](https://github.com/Analoggeek)

One `Setup.exe`. No account, no subscription, no drive limit.

<!--
  SEO: FreeDrive by Analoggeek — mount cloud storage as a Windows drive letter.
  Keywords: FreeDrive, FreeDrive by Analoggeek, mount Google Drive as a drive letter Windows,
  map OneDrive as a network drive, Dropbox drive letter Windows 11, WebDAV mount Windows,
  S3 bucket as a drive, SFTP mount as drive letter, rclone GUI Windows, WinFsp drive,
  unlimited cloud drives Windows, free Google Drive mount app, virtual drive Windows 10/11 x64.
  Canonical site: https://analoggeek.github.io/FreeDrive/
-->
<p align="center">
  <sub><b>FreeDrive</b> mounts Google Drive, OneDrive, Dropbox, Box, pCloud, MEGA, S3-compatible
  buckets, WebDAV, FTP/SFTP and rclone remotes as real drive letters on Windows 10 and 11 (x64) —
  as many as you want, with one installer and no account.</sub>
</p>

[![Release](https://img.shields.io/github/v/release/Analoggeek/FreeDrive?color=6366f1&label=release)](https://github.com/Analoggeek/FreeDrive/releases/latest)
[![Platform](https://img.shields.io/badge/platform-Windows%2010%20%7C%2011%20x64-22d3ee)](#install)
[![License](https://img.shields.io/badge/license-proprietary-fbbf24)](LICENSE)
[![Author](https://img.shields.io/badge/by-Analoggeek-8b5cf6)](https://github.com/Analoggeek)
[![Providers](https://img.shields.io/badge/providers-33%20one--click%20%C2%B7%2074%20with%20extra%20pack-34d399)](#supported-providers)
[![Runtime](https://img.shields.io/badge/runtime-Node%2022%20SEA-f472b6)](#how-it-works)

[Download](#install) · [Features](#features) · [Providers](#supported-providers) · [Architecture](#how-it-works) · [Build](#build-from-source) · [FAQ](#faq)

<!-- ─── SEO ─────────────────────────────────────────────────────────────── -->
<p>
  <b>FreeDrive</b> by <b>Analoggeek</b> — mount Google Drive, OneDrive, Dropbox, Box, TeraBox, Amazon S3,
  Backblaze B2, Cloudflare R2, WebDAV, SFTP, SMB, pCloud, MEGA, Yandex Disk, Nextcloud, SharePoint,
  Azure Blob, MinIO and 33 providers as real Windows drive letters. Unlimited mounts, live transfer
  stats, WinFsp-backed, Windows 10 &amp; 11 x64, single 117 MB installer.
</p>

<p>
  <img alt="keywords" src="https://img.shields.io/badge/keywords-cloud%20drive%20as%20drive%20letter%20%C2%B7%20rclone%20GUI%20%C2%B7%20WinFsp-0ea5e9" />
  <img alt="windows" src="https://img.shields.io/badge/OS-Windows%2010%20%7C%2011%20x64-22d3ee" />
  <img alt="status" src="https://img.shields.io/badge/status-active-34d399" />
  <img alt="author" src="https://img.shields.io/badge/maintainer-Analoggeek-8b5cf6" />
</p>
</div>

---

FreeDrive turns cloud accounts into genuine Windows drive letters — `G:`, `T:`, `M:` — that any program
can open, save into, drag files onto and `robocopy`. Everything runs locally: a single self-contained
executable contains the dashboard, a tuned [rclone](https://rclone.org) engine and the Windows glue.

```
┌──────────────── FreeDrive ──────────────────────────────────────┐
│  Work Drive        G:  ● mounted   132 GB of 200 GB   ▲ 4.2 MB/s │  Google Drive
│  OneDrive Family   H:  ● mounted    62 GB of 1 TB     ▲ 1.8 MB/s │  Microsoft OneDrive
│  TeraBox 1 TB      T:  ○ offline   340 GB of 1 TB                │  TeraBox (extra pack)
│  Media Vault       M:  ● mounted   480 GB of 5 TB     ▲ 6.4 MB/s │  Amazon S3
│  Home NAS          N:  ▲ needs driver                            │  SMB share
└──────────────────────────────────────────────────────────────────┘
```

## Contents

- [Why FreeDrive](#why-freedrive)
- [Install](#install)
- [Connect your first drive](#connect-your-first-drive)
- [Features](#features)
- [Supported providers](#supported-providers)
- [Settings reference](#settings-reference)
- [How it works](#how-it-works)
- [Security model](#security-model)
- [Build from source](#build-from-source)
- [Repository layout](#repository-layout)
- [Troubleshooting](#troubleshooting)
- [FAQ](#faq)
- [Roadmap](#roadmap)
- [Credits and licence](#credits-and-licence)

## Why FreeDrive

FreeDrive is a from-scratch rebuild of the idea behind
[LocalDrive](https://github.com/RaveroCreates/LocalDrive) — a single TeraBox mount — keeping what
worked (a real drive letter, WinFsp, a one-file installer) and removing the ceiling.

| | LocalDrive | **FreeDrive** |
|---|---|---|
| Providers | 1 (TeraBox) | **33 one-click · 74 with the extra pack** |
| Drives at once | 1 | **unlimited** |
| Sign-in | embedded browser | **OAuth in your browser · cookie capture · credential forms** |
| Multi-account sign-in | shared session | **fresh browser profile per sign-in** |
| Account identity | — | **who is signed in, shown per drive** |
| Live transfers | — | **per drive, twice per second** |
| Session analytics | — | **totals, average/peak speed, sparklines, idle time** |
| Quota & cache | — | **both, with per-drive limits** |
| Cache expiry · idle unmount · bandwidth caps | partial | **all three, configurable** |
| Tray operation | ✓ | **✓ with a health watchdog** |
| Engine | fixed build | **bundled rclone + optional extra engines** |
| Auto-mount at login | — | **per drive** |
| License | closed source | **proprietary · free to run, no forks** |

### The short version

- **Truly unlimited.** Each drive is its own supervised engine process with its own letter, cache
  folder, remote-control port and log. One failing drive never disturbs another.
- **A real desktop app.** One `Setup.exe` installs into `%LOCALAPPDATA%\Programs\FreeDrive`, adds
  shortcuts, registers an uninstaller and opens the dashboard in an Edge app window. No console
  windows, no scripts, no `PATH` edits.
- **Built for Explorer, not benchmarks.** Full VFS cache, 32 MB read chunks up to 2 GB, 64 MB
  read-ahead, 5-second write-back, a six-transfer write pipeline, and a readiness check that waits for
  the engine **and** the mount point before reporting success.
- **Honest telemetry.** Throughput, in-flight transfers, cache bytes and quota come from rclone's own
  remote-control API over loopback — the same numbers the engine is acting on.
- **Private by construction.** The dashboard binds `127.0.0.1`, every request carries a per-launch
  token, the config file is ACL-locked to your Windows user, and there is no FreeDrive server to
  phone home to.

## Install

### Portable build (recommended if the .exe will not start)

`FreeDrive-<version>-Portable-win-x64.zip` — 62 MB, no installer, no PE rewriting:

1. Unzip the folder somewhere permanent, e.g. `C:\FreeDrive`.
2. Double-click **`FreeDrive.cmd`**.
3. Nothing is written outside that folder except your data in `%LOCALAPPDATA%\FreeDrive`.

The launcher sets `FREEDRIVE_HOME` so the app reads its UI, engine and metadata straight from the
folder, and it starts the **official, unmodified `node.exe`** — which is why the Windows loader has
nothing to reject. `FreeDrive (debug).cmd` runs the same app with a visible console, so any error is
printed instead of swallowed.

### Installer .exe

1. Download **`FreeDrive-Setup-win-x64.exe`** (~112 MB, self-contained) from
   [Releases](https://github.com/Analoggeek/FreeDrive/releases/latest).
2. Run it. Windows may warn that the publisher is unknown — the build is not code-signed. Compare the
   SHA-256 published with the release against your download, or
   [build it yourself](#build-from-source).
3. The dashboard opens. If WinFsp is missing, a banner offers the official signed driver — approve the
   UAC prompt once.
4. Click **Add drive**, choose a provider, sign in, pick a letter, press **Connect**.

| | |
|---|---|
| Installs to | `%LOCALAPPDATA%\Programs\FreeDrive` (per user, no admin needed) |
| Data, settings, cache, logs | `%LOCALAPPDATA%\FreeDrive` |
| Dashboard | `http://127.0.0.1:<random port>`, window opened in Edge/Chrome app mode |
| Uninstall | Windows *Apps & features*, or *Settings → Uninstall* inside the app |

Upgrading means running the newer setup file over the old install — drives, settings and `rclone.conf`
are preserved. Mounted drives are disconnected during the upgrade; remount from the dashboard or tray.

## Connect your first drive

1. **Pick a provider.** Search the catalog or scan categories: cloud storage, photos, object storage,
   servers & NAS, self-hosted, extras.
2. **Sign in where the provider expects.**
   - *OAuth* providers (Google, Microsoft, Dropbox, Box…) open the real consent page in a throw-away
     browser profile, so the account picker always appears and the profile is deleted once the token
     is captured.
   - *Cookie* providers (TeraBox) open a separate sign-in window; the session cookie is read over the
     DevTools protocol. Your password never enters FreeDrive.
   - *Form* providers (S3, B2, WebDAV, SFTP, SMB…) take the endpoint and keys directly.
3. **Choose a letter.** FreeDrive suggests free letters and refuses duplicates.
4. **Connect.** The drive appears in Explorer within a second or two.

Hindi/Hinglish walkthrough: [`docs/quickstart-hinglish.md`](docs/quickstart-hinglish.md).

## Features

### Drives and mounting

- **Unlimited simultaneous mounts**, each with its own letter, cache folder, RC port and log file.
- **Per-drive lifecycle:** mount, unmount, remount, test connection, open in Explorer.
- **Mount all / unmount all**, from the dashboard or the tray.
- **Auto-mount per drive at login**, plus optional *Start with Windows*.
- **Drag to reorder** cards; the order drives mount-all, the table and the tray menu.
- **Read-only** mode and **extra engine flags** per drive for edge cases.

### Accounts and identity

- **Account shown per drive** — the address (and plan, where the provider exposes it) is read with
  `rclone config userinfo` and stored, so three Google accounts never get mixed up.
- **Refresh account info** for one drive or all of them at once.
- **Multi-account sign-in by design:** every OAuth/cookie sign-in uses a fresh browser profile.
- **Sign-in that tells you why it failed** — busy local port, rejected client ID, blocked workspace
  account, dead network or a firewall on the callback port each get their own message, plus a
  **paste-a-token** fallback that needs no browser at all (`rclone authorize` anywhere → paste → done).
- **A badge for all 33 providers** — inline-SVG marks shown in the provider picker, on the sign-in
  step and on every drive card (Google Drive, OneDrive, Dropbox, Box, MEGA, TeraBox, Proton, PikPak,
  S3, WebDAV, SMB, SFTP…). Shipped inside the app and the website: no CDN, crisp offline, and a test
  asserts all 33 marks are distinct.

### Dashboard and analytics

- Live throughput, quota, cache size and in-flight transfers, twice a second.
- **Storage re-read as soon as a transfer finishes** (and at least once a minute), so free space is
  never a five-minute-old number.
- **Speed profiles** — *Turbo* (24 h directory cache, 128 MB read-ahead, 64 MB buffers, 8 parallel
  transfers and multi-thread streams, unlimited TPS), *Balanced*, *Data saver* for metered links.
- **Session analytics**: bytes moved, average and peak speed, idle time, and a per-drive sparkline.
- **Event log** with redacted secrets, one click to copy diagnostics.
- Light and dark themes, four accent colours (Aurora, Emerald, Sunset, Mono).

### Automation and housekeeping

- **Tray icon**: open dashboard, mount all, unmount all, quit — with a status line and a watchdog that
  closes the icon if the backend disappears.
- **Idle auto-unmount** after 15/30/60 minutes; folder browsing counts as activity, so a drive is never
  pulled out from under Explorer.
- **Cache expiry** (`--vfs-cache-max-age`): 1 hour, 24 hours, 3 days, 7 days or never.
- **Low-bandwidth mode**: caps every mount at 3 MB/s for metered links and gaming.
- **Apply to running drives** restarts every mount so new flags take effect immediately.
- **Clear cached data** per drive, reporting the bytes freed.

### Safety

- **Readiness = two signals.** A mount is reported ready only when the RC endpoint answers *and* the
  mount point resolves — the double check that kills the "mounted but empty" bug.
- **Graceful unmount.** Pending uploads are flushed before the drive disappears.
- **Redacted logs.** Tokens, cookies and signed URLs never reach the log or the API.
- **Signed driver only.** WinFsp is downloaded from its official release page, its Authenticode
  signature verified, and only then installed with elevation.

## Supported providers

**Built in — 33 one-click providers (bundled engine):**

| Category | Providers |
|---|---|
| Cloud storage | Google Drive · Microsoft OneDrive · Dropbox · Box · pCloud · MEGA · Proton Drive · Yandex Disk · Jottacloud · Koofr |
| Photos | Google Photos |
| Object storage | Amazon S3 · Backblaze B2 · Azure Blob Storage · Google Cloud Storage · Storj · OpenStack Swift |
| Servers & NAS | WebDAV (Nextcloud, ownCloud, Synology…) · SFTP · FTP/FTPS · WebDAV/HTTP listing |
| Self-hosted & local | Seafile · Local / network folder (including `\\NAS\share`) |

**Extra Engines pack** (one click in *Settings → Engine*): TeraBox, PikPak, iCloud Drive,
SMB/Windows shares, Internxt, 1fichier, Filen, Zoho WorkDrive, OpenDrive, Ulož.to — **74 backends in
total**. Anything else rclone supports can be configured through *Advanced* flags.

## Settings reference

| Setting | Default | What it does |
|---|---|---|
| Start with Windows | off | Adds an `HKCU\…\Run` entry for the installed app |
| Mount drives at launch | on | Mounts drives marked *Mount at startup* when the app starts |
| System tray icon | on | Mount/unmount/quit from the notification area |
| Cache limit per drive | 20 GB | `--vfs-cache-max-size` |
| Cache expiry | 3 days | `--vfs-cache-max-age` (1 h / 24 h / 3 d / 7 d / never) |
| Unmount idle drives | never | Auto-unmount after 15/30/60 minutes of inactivity |
| Bandwidth limit | — | Explicit `--bwlimit` value |
| Low-bandwidth mode | off | Caps mounts at 3 MB/s when no explicit limit is set |
| Confirm before unmount | off | Ask before a drive disappears from Explorer |
| Close to tray | on | Closing the window keeps mounts alive |
| Extra engine flags | — | Appended to every mount command |
| Theme / accent | dark / aurora | Appearance only |

## How it works

```
FreeDrive.exe  (Node.js 22 single-executable application, GUI subsystem)
 ├─ HTTP server on 127.0.0.1:<random> ── dashboard UI (Edge app window) + JSON API + SSE
 ├─ mount supervisor ─┬─ rclone.exe mount fd_a1: G:  --rc 127.0.0.1:47901
 │                    ├─ rclone.exe mount fd_b2: H:  --rc 127.0.0.1:47902
 │                    └─ …            unlimited …
 ├─ engine wrapper    ─ config create/delete, userinfo, about, lsjson probes, obscure
 ├─ Windows glue      ─ WinFsp detection/install, drive letters, shortcuts, autostart, ACLs
 ├─ tray host         ─ PowerShell WinForms icon using the same token-guarded API
 └─ %LOCALAPPDATA%\FreeDrive ─ settings.json · rclone.conf · cache/<drive> · logs/
```

The installer is built without a Windows toolchain: esbuild bundles the main process, the rclone
engine and the UI are compressed into a payload, the icon and version resources are patched with
`resedit`, the SEA sentinel fuse is flipped, and the blob is injected as an
`RT_RCDATA/NODE_SEA_BLOB` resource by a purpose-built PE writer (`scripts/pe-sea.mjs`) — because
postject and LIEF corrupt this Node build's relocations.

**Mount profile:** `--vfs-cache-mode full`, 32 MB read chunks (2 GB ceiling), 64 MB read-ahead,
32 MB buffer, `--vfs-write-back 5s`, `--dir-cache-time 20s`, `--poll-interval 15s`, `--attr-timeout 2s`,
`--transfers 6`, `--checkers 12`, `--tpslimit 12`, `--umask 000`, a per-drive cache directory, and an
unauthenticated RC endpoint bound to loopback only.

## Security model

- Dashboard and API bind **`127.0.0.1`**; every request needs a random per-launch token injected into
  the page. Unauthenticated calls get `401`, foreign `Host` headers get `403`.
- Secrets never enter `settings.json`. Credentials live in `rclone.conf` (passwords rclone-obscured),
  locked to the current Windows user with `icacls`.
- Sign-in happens where the provider expects it — your browser (OAuth loopback flow) or a disposable
  profile for cookie capture — never through a proxy that sees your password.
- Logs and API errors are redacted before they surface (tokens, cookies, signed URLs).
- No telemetry, no analytics, no update pings.

Found a vulnerability? Please open a private report through GitHub Security Advisories, or an issue
with sanitised log lines.

## Build from source

**Requirements:** Node.js 22.x on Linux, macOS or Windows. No C toolchain, no Wine, no Windows SDK.

```bash
npm install        # esbuild, resedit/pe-library, sharp, jsdom (tests)
npm run vendor     # fetch vendor/win/node.exe + vendor/engine/rclone.exe from the npm registry
npm run icons      # render app/build/logo.svg → PNGs, .ico, site assets, social card
SOURCE_DATE_EPOCH=1764806400 npm run build            # → dist/FreeDrive-Setup-win-x64.exe (+ .sha256)
SOURCE_DATE_EPOCH=1764806400 node scripts/build-portable.mjs   # → dist/FreeDrive-Portable-win-x64.zip
# SOURCE_DATE_EPOCH pins the build stamp, so the same sources reproduce the same hash.
# The build refuses to finish unless verifyPeLayout() passes: section table sorted by
# RVA, no raw-data overlap, correct SizeOfImage, entry point inside a section.
```

| Command | Purpose |
|---|---|
| `npm run build` | Full Windows installer with embedded engine and UI |
| `npm run icons` | Regenerate every icon, favicon and the Open Graph card from one master SVG |
| `npm run site` | Serve the marketing site (root `index.html`) on `localhost:8080` |
| `node scripts/demo.mjs --port 8090` | Serve the real dashboard against a simulated backend |
| `node scripts/test-ui.mjs` | Headless jsdom smoke test of the dashboard — renders, navigates, opens the wizard |
| `node scripts/test-site.mjs` | Headless checks for the marketing site — links, ids, drawer, breakpoints |
| `node app/src/main/index.js --dev --background` | Run the backend locally with a dev data directory |

The browser dashboard is plain HTML, CSS and JavaScript — no framework, no build step, so UI changes
are visible in the preview server immediately.

## Repository layout

```
app/src/main/         application core: server, mounts, engine, providers, installer, Windows glue, tray
app/src/renderer/     dashboard UI — vanilla HTML/CSS/JS
app/build/            master logo + generated icons
scripts/              vendor fetch, icon/social render, PE/SEA builder, preview backend, UI test
index.html            marketing site — static, no build step
styles.css · site.js  site styling and interactions
assets/               site icons, logo, social card (generated by `npm run icons`)
docs/                 release notes, Hindi quick start
.github/workflows/    Windows CI that builds and publishes a release
```

## The website

A dependency-free static page at the repository root: a real 3D hero (a small perspective renderer on a
canvas — three orbit rings, depth-sorted nodes, pre-rendered glow sprites), scroll-linked depth, and a
cursor aura. It respects `prefers-reduced-motion`, pauses when off-screen or hidden, and degrades to a
complete CSS-only hero without canvas.

`node scripts/serve-site.mjs` → <http://localhost:8080>. Architecture and performance rules:
[docs/website-3d.md](docs/website-3d.md).

## Troubleshooting

### Updating over an old install, or removing without a restart

The Setup executable **updates in place**: it asks the running copy to quit (so drives unmount), waits
for the file locks, retries every write, and parks a still-locked `FreeDrive.exe` instead of silently
leaving the old build behind. Your drives, tokens and cache in `%LOCALAPPDATA%\FreeDrive` are kept.

Uninstalling no longer needs a PC restart: the app closes itself and any leftover engine, then a
self-deleting script retries the folder deletion once a second for up to 40 seconds.
Details: [docs/upgrade-and-uninstall.md](docs/upgrade-and-uninstall.md).

### Sign-in says “access is blocked” / “you do not have access”

The provider is refusing rclone's **shared** app ID, not you. Google retired it during 2026, and
Microsoft tenants often require admin consent. FreeDrive now checks for your own OAuth app first-class:

1. Sign-in step → **“Sign-in says access is blocked? Use your own app ID”**.
2. Follow the 4–5 steps for that provider, paste the **client ID** + **secret**, press
   **Save & sign in again**. Redirect URI is always `http://127.0.0.1:53682/`.
3. No console access at all? Use **“Use a token instead”**: run `rclone authorize "drive"` anywhere,
   paste the block between `--->` and `<---`.

Full walkthrough per provider: [docs/signin-access-blocked.md](docs/signin-access-blocked.md).

### "This app can't run on your PC" when the installer starts

This dialog appears **before** any FreeDrive code runs, so it is never an app bug — it is Windows
refusing the image. Check these in order:

1. **Are you on 1.2.2 or newer?** Builds 1.0.0–1.2.1 wrote an out-of-order PE section table
   (`.rsrc` before `.reloc`), which the Windows loader rejects outright. That was the bug; 1.2.2
   rebuilds the table sorted by RVA and the build now fails if the layout is ever wrong again.
   Delete the old file and download 1.2.2+.
2. **Is the download complete?** 117 MB truncates easily.
   ```powershell
   (Get-Item .\FreeDrive-Setup-win-x64.exe).Length
   certutil -hashfile .\FreeDrive-Setup-win-x64.exe SHA256
   ```
   Expected size **117,498,880 bytes** (a workspace download may be `117,609,984` — the delivery
   layer appends a constant 111,104-byte trailer that Windows ignores; see
   [docs/troubleshooting-install.md](docs/troubleshooting-install.md)), SHA-256
   `aadc1f2054291186be2ad323b308cd5ce84d7eefc65c28d8a6f57230690af64a`.
3. **Is Windows 64-bit?** FreeDrive is x64 only — Node.js 22 has no 32-bit Windows build.
   ```powershell
   systeminfo | findstr /C:"System Type"
   ```
   It must say `x64-based PC` (ARM64 runs it under emulation).
4. **Is it SmartScreen rather than this error?** "Windows protected your PC" is expected for an
   unsigned build — *More info → Run anyway*.

| Symptom | Likely cause and fix |
|---|---|
| SmartScreen: "Unknown publisher" | Expected — the build is not code-signed. Verify the SHA-256, then *More info → Run anyway* |
| "This app can't run on your PC" | Old build, truncated download, or 32-bit Windows — see above |
| Banner: "WinFsp is not installed" | Click **Install driver** and approve the UAC prompt once |
| "Drive G: is already used" | Pick another letter in the drive's settings, or unmount whatever holds `G:` |
| Drive mounts but Explorer shows it empty | Check the drive's log in *Activity → Log*; usually an expired sign-in |
| TeraBox: "No session cookie appeared" | Sign in again from the drive's settings; the cookie expires periodically |
| 401 from the dashboard | The window lost its session token — reopen from the tray or Start menu |
| Port already in use | FreeDrive picks a random loopback port; another instance is probably running |
| Unmount hangs | Pending uploads are being flushed — wait, or check *Activity* for the transfer |

Diagnostics live in *Settings → Logs* (one click to copy) and
`%LOCALAPPDATA%\FreeDrive\logs\`.

## FAQ

**Is it really unlimited?** Yes — no licence, account or drive limit. Each mount is an independent
process; the practical limits are free drive letters and available RAM.

**Do I need WinFsp?** On Windows, yes. FreeDrive installs the official signed driver once, with your
approval.

**Where do credentials go?** `%LOCALAPPDATA%\FreeDrive\rclone.conf`, ACL-locked to your Windows user.
Nothing is uploaded anywhere.

**Can I mount a folder instead of a cloud account?** Yes — the *Local / network folder* provider gives
any folder, including a UNC path such as `\\NAS\share`, its own drive letter.

**Does it work offline?** The app and mounted caches work without internet; new data needs the
provider. A mount whose sign-in expired shows an error rather than a silently empty drive.

**Which Windows versions?** Windows 10 (1809+) and Windows 11, x64. ARM64 is not built yet.

**Can I run it on macOS or Linux?** The dashboard runs anywhere Node.js runs (`npm run preview`), but
mounts are Windows-only (WinFsp).

**Is TeraBox supported officially?** No. TeraBox comes from the community-maintained rclone-extra
backend and the service can change at any time.

## Roadmap

- ARM64 build.
- Optional code signing so SmartScreen stays quiet.
- Per-drive speed graphs beyond the session window.
- Provider-specific quick actions (share link, recycle bin) where the API allows.

## Credits and licence

**FreeDrive is proprietary software © 2026 Analoggeek — all rights reserved.**

You may download and run the official installer for personal, non-commercial use. You may **not**
copy, modify, redistribute, fork, rebrand or build a replica of the app, its interface, its stylesheets
or its logo. Full terms: [LICENSE](LICENSE). Commercial or internal company use needs written
permission first.

Earlier versions (≤ 1.1.5) were published under the MIT licence; from 1.2.0 onward that grant is
withdrawn and this repository is proprietary.

Third-party components keep their own licences. Built on [rclone](https://rclone.org) (MIT),
[WinFsp](https://winfsp.dev) (GPLv3 with a FLOSS exception, installed separately),
[Node.js](https://nodejs.org) (MIT) and [rclone-extra](https://github.com/gulp79/rclone-extra) (MIT).
Full details in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).

FreeDrive is an independent project and is not affiliated with Google, Microsoft, Dropbox, TeraBox or
any other provider. Provider names are trademarks of their respective owners.

<div align="center">
<sub><a href="#freedrive">Back to top</a> · <a href="CHANGELOG.md">Changelog</a> · <a href="https://github.com/Analoggeek/FreeDrive/releases">Releases</a> · <a href="index.html">Website</a></sub>
</div>

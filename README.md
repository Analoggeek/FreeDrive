<div align="center">

<img src="app/build/logo.svg" width="96" alt="FreeDrive" />

# FreeDrive

**Unlimited cloud drives on Windows. Every account, a real drive letter.**

[![Release](https://img.shields.io/github/v/release/Analoggeek/FreeDrive?color=6366f1)](https://github.com/Analoggeek/FreeDrive/releases/latest)
[![Platform](https://img.shields.io/badge/platform-Windows%2010%2F11%20x64-22d3ee)](https://github.com/Analoggeek/FreeDrive/releases/latest)
[![License](https://img.shields.io/badge/license-MIT-8b5cf6)](LICENSE)
[![Providers](https://img.shields.io/badge/providers-33%20built--in%20%C2%B7%2074%20with%20extra%20pack-34d399)](#-supported-providers)

[Download](#-install) · [Website](website/index.html) · [Providers](#-supported-providers) · [Build from source](#-build-from-source) · [FAQ](#-faq)

</div>

---

FreeDrive turns cloud accounts into genuine Windows drive letters — `G:`, `T:`, `M:` — that any
program can open, save into, drag files onto, and `robocopy`. It is a Windows desktop app with a
modern dashboard, no account and no subscription: **one Setup.exe, unlimited drives.**

It is a from-scratch rebuild of the idea behind
[LocalDrive](https://github.com/RaveroCreates/LocalDrive) (one TeraBox mount), keeping what worked
(WinFsp, a real drive letter, a one-file installer) and removing the ceiling.

> **New in 1.1** — a new **F:** app icon, every drive shows the account signed in, sign-ins use a
> disposable browser profile (pick any of your accounts), plus session analytics with sparklines,
> drag-to-reorder, a tray icon, idle auto-unmount, cache expiry, low-bandwidth mode and four accents.
> [Changelog](CHANGELOG.md) · [Release notes](docs/release-notes/v1.1.1.md)

```
┌──────────────── FreeDrive ────────────────┐
│  Work Drive      G:  ● mounted             │   Google Drive
│  OneDrive 1 TB   H:  ● mounted             │   Microsoft OneDrive
│  TeraBox 1 TB    T:  ○ ready               │   TeraBox (extra pack)
│  Media Vault     M:  ● mounted             │   Amazon S3
│  Home NAS        N:  ▲ needs driver        │   SMB
└────────────────────────────────────────────┘
```

## ✨ What makes it different

| | LocalDrive | **FreeDrive** |
|---|---|---|
| Providers | 1 (TeraBox) | **33 one-click · 74 with the extra pack** |
| Drives at once | 1 | **unlimited** |
| Sign-in | embedded browser | **OAuth in your real browser · cookie capture · credential forms** |
| Live transfers | — | **per drive, twice per second** |
| Transfer analytics | — | **session totals, sparklines, idle time** |
| Account identity | — | **who is signed in, per drive** |
| Multi-account sign-in | embedded session | **fresh browser profile per sign-in** |
| Quota & cache | — | **both, with per-drive limits** |
| Tray · idle unmount · bandwidth caps | partial | **all three, configurable** |
| Engine | fixed build | **bundled rclone + optional extra engines** |
| Auto-mount at login | — | **per drive** |
| Source | closed | **MIT** |

- **Truly unlimited.** Every drive is its own supervised engine process with its own drive letter,
  cache folder, RC port and log. One drive failing never disturbs another.
- **A real desktop app.** A single `Setup.exe` (Node.js single-executable application) that installs
  itself into `%LOCALAPPDATA%\Programs\FreeDrive`, adds Start-Menu/Desktop shortcuts, registers an
  uninstaller, and opens a native-feeling dashboard in an Edge app window.
- **No console windows, no scripts to run, no PATH editing.**
- **Speed-first mount profile.** Full VFS cache, 32 MB read chunks, 2 GB chunk ceiling, 64 MB
  read-ahead, `--fast-list`, a 6-transfer write pipeline — tuned for Explorer, not for benchmarks.
- **Tidy by default.** Clear a drive's stuffed cache folder from its settings, or restart every mount
  after changing flags — no stale 20 GB cache folder hiding in AppData.
- **Honest telemetry.** Throughput, in-flight transfers, cache bytes and provider quota come from the
  engine's own remote-control API over loopback.
- **Knows whose drive it is.** Every card shows the account that is actually signed in (address, plan
  where the provider exposes it). Sign-ins run in a throw-away browser profile so the provider always
  offers its account picker — add a second Google or Microsoft account without signing the first one
  out — and the profile is wiped as soon as the token is captured.
- **Runs itself.** A tray icon mounts everything, unmounts everything, opens the dashboard or quits;
  a watchdog restarts the icon if it dies. Idle drives unmount themselves after a window you choose,
  cached copies expire on a schedule, and low-bandwidth mode caps mounts at 3 MB/s for metered links.
- **Analytics you can read.** Session bytes moved, average and peak throughput, and a sparkline per
  drive. Drag the cards to order drives the way you think about them — the order is stored and used
  by mount-all and by the tray.
- **Private by construction.** The dashboard binds `127.0.0.1`, every request needs a per-session
  token, the config is ACL-locked to your Windows user, and there is no FreeDrive server to phone home.

## 🚀 Install

1. Download **`FreeDrive-1.1.1-Setup-win-x64.exe`** from [Releases](https://github.com/Analoggeek/FreeDrive/releases/latest)
   (≈117 MB, self-contained).
2. Run it. Windows may show *"unknown publisher"* — the build is not code-signed; the SHA-256 of the
   release asset is published next to it and every line of source is in this repository.
3. The dashboard opens. If WinFsp is missing, a banner offers the official signed driver — approve the
   UAC prompt once.
4. **Add drive** → pick a provider → sign in → choose a letter → **Connect**.

FreeDrive lives in `%LOCALAPPDATA%\Programs\FreeDrive`; your settings, `rclone.conf`, cache and logs
live in `%LOCALAPPDATA%\FreeDrive`. Nothing is installed system-wide.

### Hindi / Hinglish quick start

1. Release page se `FreeDrive-Setup-win-x64.exe` download karo.
2. Install karo → dashboard khulega. Agar WinFsp missing ho to banner me **Install driver** dabao (ek
   UAC prompt aayega).
3. **Add drive** → provider choose karo (Google Drive / OneDrive / TeraBox / S3 / WebDAV…) →
   browser me sign-in karo → letter chuno (jaise `G:`) → **Connect**.
4. Ab File Explorer me `G:` par apna cloud dikhega. Jitne chahe utne drives add karo — koi limit nahi.

## 🔌 Supported providers

Built into the bundled engine (no extra download):

`Google Drive` · `OneDrive` · `SharePoint` · `Dropbox` · `Box` · `pCloud` · `MEGA` ·
`Proton Drive` · `Yandex Disk` · `Jottacloud` · `Koofr` · `Google Photos` · `Amazon S3` ·
`Cloudflare R2` · `MinIO` · `Backblaze B2` · `Azure Blob` · `Google Cloud Storage` · `Storj` ·
`OpenStack Swift` · `WebDAV` (Nextcloud, ownCloud, Synology…) · `SFTP` · `FTP/FTPS` · `HTTP` ·
`Local / network folder` · **and every other backend of rclone** through *Advanced* flags.

**Extra Engines pack** (Settings → Engine, one click) adds TeraBox, SMB, PikPak, iCloud Drive, Filen,
1fichier, Internxt, Ulož.to, Zoho WorkDrive, OpenDrive and more — 74 backends in total.

## 🔐 Security model

- Dashboard + API on `127.0.0.1` only, guarded by a random 192-bit token created per launch and
  injected into the page; unauthenticated requests get `401`, foreign `Host` headers get `403`.
- Secrets never enter `settings.json`. Credentials are written to `rclone.conf` (passwords
  rclone-obscured) which is ACL-restricted to the current Windows user with `icacls`.
- Provider sign-in happens where the provider expects it: OAuth in your default browser through
  rclone's loopback flow; TeraBox in a throw-away browser profile read over the DevTools protocol.
- Mount logs and API errors are redacted (tokens, cookies, signed URLs) before they surface.
- WinFsp is downloaded from `github.com/winfsp/winfsp/releases`, its Authenticode signature is
  verified, and only then is `msiexec` started with elevation.

Found a problem? Please open an issue with the *sanitised* log lines from Settings → Logs.

## 🧱 How it works

```
FreeDrive.exe  (Node.js 22 SEA, GUI subsystem)
 ├─ HTTP server on 127.0.0.1:<random> ── dashboard UI (Edge app window) + JSON API + SSE
 ├─ mount supervisor ─┬─ rclone.exe mount fd_a1: G:  --rc 127.0.0.1:47901
 │                    ├─ rclone.exe mount fd_b2: H:  --rc 127.0.0.1:47902
 │                    └─ …            unlimited …
 ├─ engine wrapper    ─ config create/delete, about, lsjson probes, obscure
 ├─ Windows glue      ─ WinFsp detection/install, drive letters, shortcuts, autostart, ACLs
 └─ %LOCALAPPDATA%\FreeDrive ─ settings.json · rclone.conf · cache/<drive> · logs/
```

An rclone mount is "ready" only when its RC endpoint answers **and** the mount point resolves — that
double check is what stops the "mounted but empty" bug that single-signal waiters hit.

## 🛠 Build from source

Requirements: Node.js 22.x (Linux, macOS or Windows). No C toolchain, no Wine, no SDKs.

```bash
npm install          # esbuild, pe-library(through resedit), sharp, jsdom for tests
npm run vendor       # downloads vendor/win/node.exe + vendor/engine/rclone.exe from the npm registry
npm run icons        # renders app/build/logo.svg → PNG + multi-resolution .ico
npm run build        # → dist/FreeDrive-1.1.1-Setup-win-x64.exe  (+ .sha256)
```

`npm run build` bundles the main process with esbuild, compresses the rclone engine, emits a Node.js
single-executable blob, patches the icon and version resources with `resedit`, flips the SEA sentinel
fuse, and injects the payload as an `RT_RCDATA / NODE_SEA_BLOB` resource with a small purpose-built PE
writer (`scripts/pe-sea.mjs`) — because postject/LIEF corrupts this Node build's relocations.

Useful commands:

```bash
npm run preview      # serve the real dashboard against a simulated backend (any browser)
node scripts/test-ui.mjs   # headless jsdom smoke test of the whole UI
```

## 📁 Repository layout

```
app/src/main/        application core (server, mounts, engine, installer, Windows glue)
app/src/renderer/    dashboard UI — plain HTML/CSS/JS, no framework
app/build/           logo + generated icons
scripts/             vendor fetch, icon render, PE/SEA builder, preview server, UI test
website/             marketing site (static, no build step)
.github/workflows/   Windows CI that builds and publishes releases
```

## ❓ FAQ

**Is it really unlimited?** Yes — no licence, account or drive limit. Each mount is an independent
process; the practical limit is free drive letters and RAM.

**Does it need WinFsp?** Yes, on Windows. FreeDrive installs the official signed driver for you,
once, with your approval.

**Where do credentials go?** `%LOCALAPPDATA%\FreeDrive\rclone.conf`, ACL-locked to your user.
Nothing is sent to us — there is no "us".

**Can I mount a folder instead of a cloud account?** Yes — the *Local / network folder* provider gives
any folder (even a `\\NAS\share` UNC path) its own drive letter.

**Why does SmartScreen complain?** The binary is not code-signed with a paid certificate. Verify the
SHA-256 from the release page and build it yourself if you prefer.

**TeraBox stopped working.** TeraBox support is community-maintained and unofficial; the service can
change at any time. Try *Sign in again* in the drive's settings, then update the Extra Engines pack.

## 📜 Credits & licence

MIT licensed (see [LICENSE](LICENSE)). Powered by [rclone](https://rclone.org) (MIT) and
[WinFsp](https://winfsp.dev) (GPLv3 + FLOSS exception, installed separately), running on
[Node.js](https://nodejs.org) (MIT). TeraBox and other extra backends come from
[rclone-extra](https://github.com/gulp79/rclone-extra) (MIT). Full details in
[THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).

FreeDrive is an independent project and is not affiliated with Google, Microsoft, Dropbox, TeraBox or
any other provider. Provider names are trademarks of their respective owners.

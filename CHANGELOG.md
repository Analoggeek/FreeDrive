# Changelog

## 1.1.2 — one tree, no `website/` folder

### Changed

- The marketing site moved from `website/` to the repository root: `index.html`, `styles.css`,
  `site.js` and `assets/`. GitHub Pages can now publish it straight from `main` with no folder
  configuration, and every path inside the site stays relative.
- `npm run site` (`scripts/serve-site.mjs`) previews the site exactly like a static host — it serves
  only the four site paths, never the application source or `.git`.
- `npm run icons` writes the site logo, icon and Open Graph card to `assets/` at the root.
- README and repository-layout docs updated for the new tree; a stray build scratch image was removed
  from the root.

## 1.1.1 — the F: icon

A brand pass: FreeDrive has a logo that says what it does.

### Changed

- **New app icon.** The generic purple squircle with an infinity mark is replaced by the **F:** drive
  letter — the thing FreeDrive actually gives you — on a deep indigo tile with an aurora edge light,
  cyan status dots and a soft drop shadow. It stays legible down to 16 px (Explorer, taskbar, tray).
- The Windows executable's icon, the dashboard favicon and sidebar mark, the website logo, the
  Open Graph share image and the README header now all come from one master file
  (`app/build/logo.svg`) through `npm run icons`, so they can never drift apart again.
- `scripts/make-icons.mjs` also renders the 1200×630 social card and copies the website assets, so a
  single command refreshes every surface.
- Nav and sidebar marks got a violet separation glow so the darker tile reads on dark backgrounds.

## 1.1.0 — accounts, analytics and an app that looks after itself

A feature release that ports the best ideas from
[NS Cloud Drive](https://github.com/naborajs/CloudDrive) into FreeDrive's engine, and turns the
dashboard from a control panel into a report you can read at a glance.

### Added

- **Account identity per drive.** The engine asks each provider who is signed in
  (`rclone config userinfo`, JSON or plain text) and the answer is stored with the drive. Cards show
  the address, the dashboard table gets an *Account* column, and *Refresh account info* re-queries
  every drive on demand.
- **True multi-account sign-in.** OAuth and cookie flows now open a **throw-away Chromium profile**
  (`--user-data-dir` under `%LOCALAPPDATA%\FreeDrive\browser-profiles`), so the provider always shows
  its account picker instead of silently reusing the last session. Profiles are deleted the moment a
  token or cookie is captured, and the sign-in window can be reopened or its link copied from the
  wizard.
- **Session analytics.** Every mount keeps a 90-sample history of speed and bytes; the Activity view
  adds session totals, peak and average throughput, idle time per drive and a sparkline. Mounted
  cards also carry a mini sparkline and their session total.
- **Drag-to-reorder drives.** Drag any card; the order is persisted and used by *Mount all*, the tray
  menu and the table.
- **Tray icon** (`app/src/main/tray.js`): mount all, unmount all, open the dashboard, quit — with a
  status line refreshed every 15 s, a 30 s health watchdog against a dead backend, and a
  `showTray` setting to turn it off.
- **Cache and power rules.** `--vfs-cache-max-age` is now configurable (1 h → 7 days → never), idle
  drives unmount themselves after 15/30/60 minutes, and **low-bandwidth mode** adds `--bwlimit 3M`
  to every mount for metered links.
- **Maintenance actions.** *Clear cached data* per drive (with the bytes freed reported), and
  *Apply to running drives* which restarts every mount so new flags take effect immediately.
- **Four accent colours** (Aurora, Emerald, Sunset, Mono) alongside the light/dark themes.

### Changed

- New API surface: `POST /api/drives/:id/userinfo`, `POST /api/userinfo/refresh`,
  `POST /api/drives/:id/cache/clear`, `POST /api/drives/reorder`, `POST /api/mounts/restart`,
  `POST /api/signin/open`.
- Settings gained `cacheMaxAge`, `idleUnmountMinutes`, `lowBandwidth`, `showTray` and `accent`.
- The UI test suite grew from 14 to 26 assertions (account badges, sparklines, drag wiring,
  analytics rows, new settings controls) and the preview backend now simulates accounts and history.

### Fixed

- A missing browser (`spawn cmd.exe ENOENT`, e.g. on a machine without Edge/Chrome) raised an
  uncaught `'error'` event and killed the backend; detached launches now swallow spawn errors.
- OAuth sign-in opened no window at all when the app asked rclone not to open one.

## 1.0.0 — first release

The first public build of FreeDrive: unlimited cloud drives on Windows as real drive letters.

### Added

- **Unlimited simultaneous mounts.** Every drive is its own supervised engine process with a unique
  drive letter, cache folder, remote-control port and log file.
- **33 one-click providers** (Google Drive, OneDrive, SharePoint, Dropbox, Box, pCloud, MEGA,
  Proton Drive, Yandex, Jottacloud, Koofr, Google Photos, S3, R2, MinIO, B2, Azure Blob, GCS,
  Storj, Swift, WebDAV/Nextcloud, SFTP, FTP/FTPS, HTTP, local folders) plus every other rclone
  backend through advanced flags.
- **Extra Engines pack** — one-click download that adds TeraBox, SMB, PikPak, iCloud Drive, Filen,
  1fichier, Internxt, Ulož.to, Zoho and OpenDrive (74 backends total).
- **Three sign-in flows:** OAuth in the real browser, cookie capture from a throw-away browser profile
  (TeraBox), and plain credential forms — all wrapped in a guided wizard.
- **Modern dashboard:** live throughput, per-drive quota and cache, in-flight transfer list, event log,
  mount/unmount, mount-all, per-drive settings, light/dark themes.
- **Performance-first mount profile:** full VFS cache, 32 MB read chunks up to 2 GB, 64 MB read-ahead,
  fast-list, six-way write pipeline, per-drive cache ceiling.
- **Self-contained Setup.exe:** Node.js single-executable application with the rclone engine embedded,
  icon + version resources patched, GUI subsystem (no console window), per-user install with
  shortcuts, autostart option and an uninstall entry.
- **WinFsp bootstrap:** detection through the registry, official signed MSI download with
  Authenticode verification, elevation only for the driver.
- **Local-only, token-guarded dashboard:** loopback binding, per-launch 192-bit token, host check,
  ACL-locked config, redacted logs.
- **Website** (static, now at the repository root) and a headless UI test suite (`scripts/test-ui.mjs`).

### Notes

- TeraBox support is community-maintained; the provider can change without notice.
- The binary is not code-signed, so SmartScreen may warn on first run.

# Changelog

## 1.7.1 — hero white-out fixed

### Fixed
- **The 3D hero washed out to white.** Node and dust sizes are world units but were used as pixels
  (`×1.5` → ~171 px dots, `×9` → ~1500 px glow boxes); ~50 additive glows summed to solid white. Sizes
  are now converted (`×0.03` / `×0.012`), hard-capped (7 px dot, 49 px glow, 2 px dust), and the sprite
  alpha, field opacity and scene glow were calmed.
- `test-site` renders the field with a realistic 1200×540 canvas and asserts the radius/sprite budget —
  the 1.7.0 maths fails it with 321 px dots and 2894 px glow boxes.

## 1.7.0 — 3D website

### Added
- **Hero orbit field**: a dependency-free perspective renderer (3 rings, ~50 nodes, depth sorting,
  cross-links, pre-rendered glow sprites) steered by the pointer and pushed in by scroll.
- **Scroll depth**: `--sp` variables drive the hero stage; `[data-depth]` parallax on section heads,
  cards and steps using standalone `translate`/`rotate` so entrance animations and card tilt still work.
- Eased cursor aura, legibility scrim, perspective grid floor, 3D section entrances.

### Changed
- `test-site` runs the field against a recording canvas and asserts the drawing (arcs, strokes, sprites,
  one clear per frame, three gradients only).
- `docs/website-3d.md` documents the architecture, performance budget and motion rules.

## 1.6.0 — upgrade in place, uninstall without a restart

### Fixed
- **Installing a new version over the old one failed** because the running `FreeDrive.exe` was locked:
  the copy step only logged a warning, `install.json` moved to the new version and the old build kept
  running. Updates now ask the running copy to quit (`POST /api/quit`), close the rest, retry every write
  on `EBUSY/EPERM/EACCES`, park a still-locked executable (Windows allows renaming a running `.exe`) and
  fail loudly instead of silently staying on the old build.
- **Uninstalling demanded a PC restart.** The removal now stops other copies *and* stray `rclone.exe`
  processes from our install folder, deletes what it can, and hands the rest to a self-deleting `%TEMP%`
  script that retries `rmdir` once a second for up to 40 seconds.

### Added
- `winsetup.requestGracefulQuit()`, `stopRunningApp()`, `stopStrayEngines()`, `uninstallScript()`,
  `scheduleSelfRemoval()`; `installer.withRetry()` for lock-safe file operations.
- `docs/upgrade-and-uninstall.md`, README + site FAQ entries.

## 1.5.0 — “access blocked” fixed, official brand marks

### Fixed
- **Custom OAuth app IDs never reached rclone.** `rclone authorize` takes the client ID and secret as
  *positional* arguments; FreeDrive was passing `--client-id`/`--client-secret` flags, which rclone
  ignores — so “use your own app ID” silently did nothing. Now passed correctly, and a half-filled pair
  is rejected.
- **“Access blocked” explained.** Google retired rclone's shared Google Drive client in 2026; the UI now
  names that, offers an own-app panel (console link, redirect URI, ID/secret fields) and the token
  fallback. `AADSTS50011`/`redirect_uri_mismatch` and admin-consent failures get their own messages.

### Added
- **Official provider marks** (`brand-logos.js`, Simple Icons CC0): Google Drive/Photos, Dropbox, Box,
  MEGA, Proton Drive, Yandex Cloud, iCloud, Backblaze, Google Cloud Storage, OpenStack Swift, Seafile,
  Filen, Zoho, Microsoft OneDrive, Microsoft Azure, Amazon S3 — 17 of 33. The other 16 (consumer clouds
  without an official catalogue entry, plus protocols) keep FreeDrive drawings.
- `docs/signin-access-blocked.md` — per-provider walkthrough.

## 1.4.0 — complete badge coverage

### Added
- **A badge for every one of the 33 providers**, in the provider picker, a new provider ribbon on the
  sign-in step and on every dashboard drive card. Tests assert 33 distinct marks and no generic fallback.
- Website integration strip rebuilt as 33 logo chips using the same artwork; copy updated.

## 1.3.0 — sign-in that works, logos everywhere, turbo speed

### Fixed
- **OAuth sign-in failures are explained.** `rclone authorize` now has stall detection (3 min), a
  10-minute cap, a single in-flight job (the fixed loopback port is released before a retry), and
  translated errors for a busy port, a rejected client ID, a blocked workspace account, a dead
  network and a firewall blocking the local callback. The engine's own output tail is kept.
- **Accounts that could not sign in at all** can now connect with a pasted token
  (`POST /api/oauth/token`, “Use a token instead”), which needs no browser and no local port.

### Added
- **Brand badges for all 33 providers** — inline SVG in `app.js`, no CDN, shown in the provider
  picker, the wizard and every drive card.
- **Speed profiles** (`turbo` default, `balanced`, `data-saver`) in Settings → Performance, with
  `--dir-cache-time 24h`, `--vfs-read-ahead 128M`, `--buffer-size 64M`, 8 transfers, 8 multi-thread
  streams and unlimited TPS on turbo. `--low-level-retries 20`, `--timeout 5m` keep it resilient.

### Changed
- Storage quota is re-read when a transfer finishes and at least once a minute (was every 5 minutes).

## 1.2.14 — WinFsp install explains itself

### Changed
- `installWinFsp()` tries **winget** (Windows 11) → official signed MSI through `msiexec -Verb RunAs` →
  the same MSI without elevation (when FreeDrive is already elevated), and re-checks the driver after
  each attempt. MSI exit codes are translated (1602/1603/1618/1625/1633/1641/3010).
- Failure messages name the reason, the MSI code and the manual route (`https://winfsp.dev/rel/`).

### Added
- **Download manually** button in the missing-driver banner (`POST /api/winfsp/download` opens the
  official page), so a blocked elevation is no longer a dead end.
- Driver errors stay on the banner instead of a toast that disappears.

## 1.2.13 — shortcuts land on the desktop you look at

### Fixed
- **OneDrive-redirected Desktops were missed.** Only the first existing desktop folder was used, so the
  shortcut could be created in `%USERPROFILE%\Desktop` while the visible desktop is `%OneDrive%\Desktop`.
  `desktopPaths()` now writes to every existing desktop.
- **Dead shortcuts are removed.** `readShortcutTarget()` parses the `.lnk` target; a `FreeDrive.lnk`
  pointing at a deleted executable is deleted and re-created during install — that shortcut is what
  produces “Windows cannot find …\FreeDrive.exe”.

## 1.2.12 — name the OS, and write the report for me

### Added
- **Windows version gate.** `os.release()` is checked before anything else: below Windows 10 the app shows
  “FreeDrive — unsupported Windows version” naming the detected release, because Node.js 22 has no
  Windows 7/8.1 runtime and the executable cannot start there at all. The same text goes to
  `last-error.txt`.
- **`freedrive-report.txt`.** `Diagnose.cmd` writes one file with the OS, build, architecture, PowerShell
  version, `last-error.txt` and the tail of the newest log.

## 1.2.11 — permanent download links, self-healing shortcuts

### Changed
- Release assets now use **stable names** — `FreeDrive-Setup-win-x64.exe`,
  `FreeDrive-Portable-win-x64.zip` (+ `.sha256`) — and the site links to
  `releases/latest/download/…`, which never points at a deleted or replaced release. The version lives
  inside the file, the portable folder name and the release title.

### Fixed
- After a manual uninstall the leftover `FreeDrive.lnk` pointed at a deleted executable (“Windows cannot
  find …”). Installing rewrites both shortcuts, and a start with no shortcut present re-creates them
  once; `Diagnose.cmd` now reports `shortcuts : ok|BROKEN|none` with the target path.

## 1.2.10 — setup survives what used to stop it

### Fixed
- **`EADDRINUSE` killed the app.** `startServer()` attached `reject` to `error` *and* retried on a free
  port, so the rejection always won. The retry now takes ownership of the listener; a busy 47821 moves
  to a free port with a log line.
- **Shell integration can no longer fail the install.** Shortcut and uninstall-entry failures are
  recorded as warnings; the install completes.
- **PowerShell removed from the critical path.** Shortcuts use a generated `.vbs` via `wscript.exe`,
  the uninstall entry uses `reg.exe`, and Desktop/Start-menu/Startup paths come from the environment.
- **Relaunch after install no longer crashes** when the installed copy is missing or removed by
  antivirus.

### Added
- `%LOCALAPPDATA%\FreeDrive\logs\last-error.txt` — build, time, executable path and stack for the last
  fatal path; `Diagnose.cmd` prints it together with the tail of the newest log.
- `--debug` / `FREEDRIVE_DEBUG=1` prints the fatal reason to stderr.

## 1.2.9 — say which build you are, and clean out the old one

### Added
- **`Remove old install.cmd`** in the portable package: deletes `%LOCALAPPDATA%\Programs\FreeDrive`, the
  desktop/Start-menu shortcuts and the uninstall entry, leaving accounts, settings and logs alone.
- **`Diagnose.cmd` reports the installed build** (`installed : 1.2.7 (…)`), including the
  “present but never completed a setup” state left by a build that died mid-install.
- Build guard: publishing fails unless every asset the installer reads (`ui/*`, `engine/rclone.exe.gz`,
  `meta/version.json`, `icon/FreeDrive.ico`, notices) is present inside the image.

### Changed
- Dialog titles and the first log line carry the version and the executable path, so an old installed
  copy can no longer be mistaken for the new download.

## 1.2.8 — setup finishes, and a static check that proves it

### Fixed
- **“Setup could not finish — log2 is not a function”.** `installer.js` (and `cookies.js`, `oauth.js`)
  destructured `log` from `./util`, which exports no `log`, so it was `undefined` and the first progress
  log threw `TypeError: log is not a function` (esbuild renames it `log2`). It only ever ran on Windows,
  so no sandbox test could see it. All three now take `log` from `./store`.
- A failed install no longer exits: the app reports the error, stays open and runs from the executable,
  with assets read out of itself.

### Added
- `scripts/test-modules.mjs` — resolves every destructured `require('./…')` and every
  `namespace.method(` call in `app/src/main`; fails if a name is missing. Wired into CI.

## 1.2.7 — the application actually opens

### Fixed
- **1.2.6 started and exited immediately, showing nothing.** The SEA blob was generated from
  `app/src/main/index.js` instead of an esbuild bundle, so the first `require('./paths')` failed — and a
  GUI-subsystem process gives no console, hence no visible error. The clean builder now bundles the main
  process into one CommonJS file before writing the blob.
- **No more silent failures.** `main().catch()` and a failed first-run install now raise a Windows
  message box (“FreeDrive could not start” / “FreeDrive setup failed”) containing the error and the log
  folder. `winsetup.showFatalError()` falls back to `mshta` if PowerShell is unavailable.

### Added
- `scripts/test-sea.mjs` — builds a real single-file executable for the host platform with the same
  bundle, assets and postject injection as the release, boots it headless and asserts `/`, `/logo.png`
  and `/styles.css`. Runs in CI on Windows.
- `--headless` (do not open a window) and `--no-install` (skip the first-run install step) flags, also
  available as `FREEDRIVE_HEADLESS=1` / `FREEDRIVE_SKIP_SETUP=1`.

## 1.2.6 — a loader-clean installer

### Fixed
- **“This app can't run on your PC”.** Cause: our own post-processing of `node.exe`. The SEA injector
  appended the 30 MB payload into `.rsrc`, over the region the Authenticode directory still pointed
  at, and the header checksum no longer matched the file (stored `0x0704e773` vs actual `0x0704e873`).
  `scripts/build-clean-setup.mjs` now copies the official `node.exe`, injects with **postject**
  (Node's documented tool), sets subsystem → GUI and checksum → 0, and clears the stale signature
  directory. Nothing else is written.
- The build refuses to publish unless the image passes structural checks: PE32+ x64, GUI subsystem,
  zero checksum, empty security directory, aligned and ordered non-overlapping sections, raw data
  inside EOF, `SizeOfImage` covering the last section, entry point inside the image.

### Changed
- `npm run build` is the clean builder; the old resource-patching pipeline stays available as
  `npm run build:patched` for reference only.
- The executable no longer carries the icon/version resource (that is what broke it). `installer.js`
  unpacks `icon/FreeDrive.ico` and the desktop/Start-menu shortcuts use it, so the logo is on what
  you click.

## 1.2.5 — detect the failure instead of explaining it

### Added
- **`Diagnose.cmd`** in the portable package: Windows caption/build, PROCESSOR_ARCHITECTURE and whether
  the OS is 64-bit, PowerShell version, `node.exe --version` and size, `main.cjs` SHA-256, WinFsp state.
  It also reports which expected files are missing, which means the unzip did not finish.
- `FreeDrive.cmd` refuses to start on 32-bit Windows with an explicit message (Node 22 has no 32-bit
  runtime on Windows), instead of launching a 64-bit image that dies silently.
- `FreeDrive.vbs` shows a message box when `node.exe` or `main.cjs` is absent.

### Changed
- Site: the primary button is a direct link to the portable ZIP of the current release, the secondary
  button opens the release page for the `.exe` and the checksums. The troubleshooting card explains that
  “check with the software publisher” is stock dialog text and lists the version-info fields the binary
  actually carries.

## 1.2.4 — portable build + a logo that renders

### Added
- **Portable build.** `scripts/build-portable.mjs` produces `FreeDrive-<v>-Portable-win-x64.zip`
  (60 MB): official `node.exe`, the bundled backend as `main.cjs`, `ui/`, `engine/rclone.exe.gz`,
  and launchers (`FreeDrive.cmd`, a hidden-start `FreeDrive.vbs`, and `FreeDrive (debug).cmd` that
  keeps a console open so errors are visible). No PE rewriting at all, so the Windows loader has
  nothing to reject.
- `scripts/test-portable.mjs` (8 checks): portable flag, install dir, `isInstalled()`, `needsSetup()`
  returning false, launcher name, and assets read from disk.
- App support for it: `readAsset()` reads from `FREEDRIVE_HOME` when set, `paths.installDir` honours
  the folder, `isInstalled()` treats a portable copy as installed, `installedExe()` returns the
  launcher. Verified by booting the packaged tree: `/` 200, `/logo.png` 200, `/styles.css` 200.

### Fixed
- **Portable copy tried to install itself on Windows.** `isInstalled()` alone was not enough: the
  version check compared against a missing `install.json`, so a folder launch ran the installer into
  Program Files. Setup is now decided by `installer.needsSetup(info)`, which is false for portable.
- **Blank logo in Explorer / Start menu / shortcuts.** `make-icons.mjs` wrote PNG-compressed ICO
  entries for every size; Windows only renders PNG at 256 px. Sizes 128→16 are now 32-bit DIBs
  (BGRA + AND mask), 256 stays PNG.
- **Blank logo in the dashboard.** The renderer used the SVG wrapper (base64 PNG inside SVG), which
  some WebViews refuse to paint. The setup screen, brand mark and favicon now use a real `logo.png`,
  shipped in `UI_FILES`, the SEA assets and the portable package.

### Changed
- Site download block offers the portable ZIP first, with a hash card for both artifacts and a note
  that the ZIP is the answer when an `.exe` won't start.

## 1.2.3 — reproducible release

- **Reproducible builds.** `build-windows.mjs` honours `SOURCE_DATE_EPOCH` for the version stamp;
  two builds of the same source now hash identically (previously the stamp changed every run, so a
  published hash could never match a rebuild).
- **Clean-room rebuild** of the 1.2.2 tree: dependencies refetched, icons regenerated from
  `app/build/logo-source.png`, installer rebuilt and re-verified (`✓ PE section table is loadable`).
- **Documented the delivery trailer.** A workspace download is exactly 111,104 bytes larger than the
  build (117,609,984 vs 117,498,880); a padded copy re-parses cleanly, so it is harmless. Anything
  *smaller* than 117,498,880 is a truncated download.
- Site, README and `docs/troubleshooting-install.md` bumped to 1.2.3 with the new SHA-256, plus a
  PowerShell snippet that hashes just the 117,498,880-byte payload.

## 1.2.2 — the installer actually loads on Windows

**This release fixes a bug that made every installer from 1.0.0 to 1.2.1 unlaunchable on Windows**
("This app can't run on your PC").

### Root cause
`scripts/pe-sea.mjs` moved the rebuilt `.rsrc` section to the end of the image but left its header
record in its original table slot, so the section table was **not sorted by VirtualAddress**
(`.rsrc` at `0x55b2000` listed before `.reloc` at `0x5588000`). The PE specification requires the
table sorted by RVA and the Windows loader rejects the image before any code runs. LIEF flagged the
same layout as *"Overlap detected in padding area"*.

### Fixed
- Section records are now sorted by RVA after injection, `SizeOfImage` is recomputed from the final
  table, and a real PE checksum is written (it used to be `0`).
- New `verifyPeLayout()` runs inside `npm run build` and fails the build on: unsorted section table,
  raw-data overlap, wrong `SizeOfImage`, or an entry point outside every section.
- Version resource now says **Analoggeek / FreeDrive by Analoggeek / proprietary**, not "MIT licensed".

### Docs and site
- Site: an install-help block that names the four real causes, with the exact PowerShell checks.
- `docs/troubleshooting-install.md` and a README section explaining the PE bug, expected size and hash.
- Version bumps to 1.2.2 everywhere.

## 1.2.1 — supplied artwork as the real mark, smaller download button

### Logo
- The supplied cloud + Windows artwork is now the single source of truth: background removed to
  alpha (luminance cut + soft edge band), seated on a 1024×1024 navy glass tile with a 22 % rounded
  mask, then rendered into every size.
- `app/build/logo-source.png` → 8 PNG sizes, `icon.ico` (256→16), `app-icon.png`, dashboard favicon,
  `assets/logo.png`, `assets/icon.png`, `assets/icon-512.png`, and a rebuilt social card.
- `logo.svg` is kept as a self-contained wrapper (embedded 256 px PNG) so the renderer, installer and
  README need no changes.
- Site palette moved from violet to the artwork's azure (`#2f86ff` → `#0ea5e9`); blue brand glow.

### Fixed
- Download button no longer stretches to 320 px and no longer contains the 36-character filename:
  label is “Download for Windows”, `flex: 0 1 auto`, normal padding. The file name lives in a
  monospace caption underneath (`FreeDrive-1.2.1-Setup-win-x64.exe · 117 MB · Windows x64`).

## 1.2.0 — FreeDrive by Analoggeek

### Logo
- New mark drawn from scratch: glass tile, forward-leaning **F** with drive-plate points, violet→cyan
  flow rail into a cyan node. Regenerated every icon size, the `.ico`, the dashboard favicon and the
  social card.

### Website
- Full redesign: glass nav with the *FreeDrive · by Analoggeek* lockup, oversized gradient hero with an
  app-window mock, bento feature grid, container-query comparison table, engine-room section, FAQ
  accordion, download block with licence card, and a branded footer.
- New design system (aurora meshes, grid, grain, vignette; 31 clamps; intrinsic `auto-fit` layout).

### SEO
- Title, description, keywords, author/publisher, robots, canonical, Open Graph, Twitter cards,
  `manifest.webmanifest`, sitemap image entry.
- JSON-LD `@graph`: Organization, WebSite, SoftwareApplication and **FAQPage**.
- README: `by Analoggeek` lockup, keyword paragraph, alt-texted shields.

### Licence — breaking change
- **MIT is withdrawn.** `LICENSE` is now proprietary © 2026 Analoggeek: personal non-commercial running
  of the official installer is allowed; copying, forking, rebranding, redistributing, reverse
  engineering or publishing a replica is not. Name and logo are reserved.
- `package.json` → `"license": "SEE LICENSE IN LICENSE"`, `"private": true`; app manifest `UNLICENSED`;
  `THIRD_PARTY_NOTICES.md` and the dashboard About line updated.

## 1.1.5 — layouts that stack no matter what wraps them

Report: *the layout never stacks*. Root cause: the stacking rules relied on viewport media queries,
which do nothing when a page is rendered inside a fixed, wide frame and scaled down — and several
fixed-width tracks could also push the content wider than the screen.

### Changed

- **Intrinsic layout everywhere on the site.** Hero, compare, performance, FAQ, steps, stat band,
  download meta and footer are now `repeat(auto-fit, minmax(min(100%, Npx), 1fr))` tracks. They stack
  because there is not enough room — not because a breakpoint happened to fire. 10 auto-fit tracks.
- **Container queries for the comparison table** (`@container (max-width: 560px)`), so it reflows on
  its own column width even when the page is wide.
- **Dashboard stacks earlier** (≤ 820 px instead of 760 px) so a narrow window behaves like a phone.
- New **`/responsive.html`** — a check page that renders the real site inside exact 390 / 430 / 768 px
  frames (and any other page via `?add=<url>&w=390&label=…`). If a layout stacks there, the CSS is
  correct and the outer container is the problem.

### Fixed

- Buttons could not wrap (`white-space: nowrap`) and the 304 px setup filename overflowed narrow
  screens; they now wrap, cap at `max-width: 100%` and stack under 560 px.
- The hero's 3D scene flattens to a plain stack on phones so it cannot bleed past the viewport.
- `min-width: 0` on layout children, global `overflow-wrap: break-word`, `overflow-x: clip` backstop.

## 1.1.4 — actually responsive on a phone

Two surfaces, one report: "it isn't responsive on mobile". Both were fixed, and the real culprits
were overflow bugs rather than missing breakpoints.

### Fixed — dashboard (the app UI)

- The sidebar, drive grid, settings grid, provider grid and wizard form no longer force fixed
  minimum widths (`248px` rail, `310px` cards, `330px` panels) that pushed the layout wider than a
  phone screen. Every auto-fill track now uses `minmax(min(100%, Npx), 1fr)`.
- **New phone layout below 760 px:** the sidebar becomes a scrollable top bar with labels, the main
  column scrolls on its own, the top bar actions become full-width rows, drive cards go single
  column, and the drives table scrolls horizontally instead of squashing.
- Modals become full-height sheets (`100dvh` with a `100vh` fallback), the wizard form collapses to
  one column, and toasts span the width with safe-area padding.
- Touch devices lose hover-only affordances (card lift, drag handle ghosting).

### Fixed — website

- **Long content could push the layout:** `white-space: nowrap` on every button meant the
  `FreeDrive-…-Setup-win-x64.exe` label (~304 px of text) could not wrap. Buttons now wrap, are capped
  at `max-width: 100%`, and the download actions stack vertically under 560 px.
- **The hero 3D scene is flattened on phones** (≤ 560 px): panels become a plain stacked list with no
  perspective, rings/chips/hidden cards are removed, so nothing can bleed past the viewport edge.
- New 380 px breakpoint (smaller padding, brand wordmark hidden, tighter type), `min-width: 0` for
  grid/flex children, `overflow-wrap: break-word` globally, `overflow-x: clip` backstop kept.
- Verified by measurement: at 380 px the widest single-line strings (setup filename, hero headline,
  status badge, brand) all fit inside the content box.

### Tooling

- `scripts/test-site.mjs` grew to **36 checks**, now including the 560 px and 380 px breakpoints, the
  flatten-on-phone rule, button wrapping and the stacked download actions.

## 1.1.3 — a cinematic 3D site, built for every screen

The marketing site was rebuilt from scratch: same words, completely new stage.

### Added

- **Cinematic stage layer:** drifting aurora blobs, a perspective grid floor that scrolls toward the
  horizon, film grain, vignette and a top scroll-progress beam — all pure CSS, no images, no libraries.
- **Real 3D hero:** a perspective scene with three drive cards floating at different depths, dashed
  orbital rings, an elliptical light floor and two floating stat chips. The scene tilts with the
  pointer (parallax on X/Y) and settles back when you leave it.
- **3D tilt cards** for the nine feature tiles: pointer-following rotateX/rotateY plus a radial
  spotlight that tracks the cursor. The engine-room code card tilts with them.
- **Depth-aware motion:** staggered scroll reveals, count-up statistics, active-section nav
  highlighting, marquee that pauses on hover.

### Responsive & device-friendly

- Fluid type and spacing everywhere (`clamp()`), breakpoints at 1080 / 900 / 760 / 720 / 520 px.
- **Mobile drawer navigation** with an animated burger, `aria-expanded`/`aria-controls`, Escape to
  close, scroll lock and auto-close on resize — and no exposed CTA row that could overflow a 380 px
  screen.
- The hero scene is re-staged per breakpoint (one card on phones, chips hidden, rings rescaled) so it
  never pushes the page sideways; `overflow-x: clip` is a hard backstop.
- The comparison table **reflows into stacked cards** under 760 px, using `data-label` so each value
  still says whether it belongs to LocalDrive or FreeDrive.
- 44 px minimum touch targets, `viewport-fit=cover` for notched phones, `100svh`-safe hero with a
  `vh` fallback, and stacked layouts for stats, download metadata and footer.

### Accessibility & performance

- Full `prefers-reduced-motion` escape hatch: animations, reveals, tilt and parallax all switch off.
- `@media (hover: none)` disables hover lift on touch screens; `@media print` renders a clean document.
- Keyboard support: skip link, visible focus rings, Escape handling, native `<details>` FAQs.
- No external fonts, no CDN, no JS framework — the whole page is three local files plus one SVG logo.
- `<noscript>` fallback so content is never hidden when JavaScript is unavailable.
- SEO/social: JSON-LD `SoftwareApplication`, Twitter card, OG image, `robots.txt` and `sitemap.xml`.

### Tooling

- New `scripts/test-site.mjs` — 30 headless checks (jsdom) covering structure, ids, links, alt text,
  drawer behaviour, reveal/counter fallbacks and the presence of every responsive breakpoint.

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

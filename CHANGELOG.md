# Changelog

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
- **Website** (`website/`) and a headless UI test suite (`scripts/test-ui.mjs`).

### Notes

- TeraBox support is community-maintained; the provider can change without notice.
- The binary is not code-signed, so SmartScreen may warn on first run.

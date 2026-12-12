# Third-party notices

FreeDrive is **proprietary software** (see [LICENSE](LICENSE)) by **Analoggeek**. It bundles or downloads
the following third-party open-source components, which remain under their own licenses.

## rclone

- **Bundled with the app** (`engine/rclone.exe`), unpacked on first run.
- License: MIT — https://github.com/rclone/rclone/blob/master/COPYING
- Version: see Settings → Engine inside the app.
- Source: distributed through the `rclone-static-win32` npm package, built from upstream rclone.

## Extra Engines pack (rclone-extra)

- **Optional, downloaded on request** into `%LOCALAPPDATA%\Programs\FreeDrive\engine\rclone-extra.exe`.
- Adds TeraBox, SMB, PikPak, iCloud Drive, Filen, 1fichier, Internxt, Ulož.to, Zoho and other community backends.
- License: MIT — https://github.com/gulp79/rclone-extra
- The download is fetched from that repository's latest GitHub release.

## Node.js runtime

- **Bundled** — `FreeDrive.exe` is a Node.js single-executable application.
- License: MIT — https://github.com/nodejs/node/blob/main/LICENSE
- Node.js is a trademark of the OpenJS Foundation; FreeDrive is not affiliated with it.

## WinFsp

- **Not bundled.** FreeDrive downloads the official, Authenticode-signed MSI from
  `github.com/winfsp/winfsp/releases` and verifies the signature before asking Windows to install it.
- License: GPLv3 with a FLOSS exception — https://github.com/winfsp/winfsp/blob/master/License.txt
- WinFsp is what allows a cloud remote to appear as a real drive letter. FreeDrive runs it as an
  unmodified system driver; no WinFsp code is linked into FreeDrive.

## Microsoft Edge WebView / Chromium

- FreeDrive's interface is rendered by the Edge (Chromium) installation that ships with Windows 10 and 11,
  in application mode. No Microsoft code is redistributed.

## Provider marks

The official provider marks in `app/src/renderer/brand-logos.js` come from **Simple Icons**
(<https://simpleicons.org>), released under the **CC0 1.0 Universal** public-domain dedication — no
attribution is required, and it is given here anyway. Microsoft OneDrive, Microsoft Azure and Amazon S3
are taken from the `simple-icons@9` catalogue because those marks were withdrawn from later releases.
Providers without an official Simple Icons mark (pCloud, TeraBox, PikPak, Jottacloud, Koofr, Storj,
Internxt, 1fichier, OpenDrive, Ulož.to) and the generic protocol icons (WebDAV, SFTP, FTP, SMB, HTTP,
local folder) are FreeDrive's own drawings, not vendor artwork.

## Provider names

Google Drive, OneDrive, Dropbox, MEGA, TeraBox, pCloud, Box, Proton Drive, PikPak, Amazon S3, Backblaze B2,
Azure, Google Cloud Storage, Storj, Yandex, Jottacloud, Koofr, Seafile, Nextcloud, 1fichier, Filen, Internxt,
Ulož.to, Zoho, OpenDrive and other names are trademarks of their respective owners. FreeDrive is an
independent client that talks to these services through rclone; it is not affiliated with or endorsed by them.

## TeraBox note

The TeraBox connector is community-maintained and unofficial. TeraBox can change or restrict its web
service at any time, so sign-in or mounting can stop working without a FreeDrive update.

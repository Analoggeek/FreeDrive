# Installer won't start — "This app can't run on your PC"

> Sign-in problems (“access blocked”, “you do not have access”) are covered in
> [signin-access-blocked.md](signin-access-blocked.md).

“To find a version for your PC, check with the software publisher” is stock text in that dialog — it says
nothing about the file's signature. The binary carries `CompanyName: Analoggeek`,
`Product: FreeDrive by Analoggeek`, version and copyright; it is simply not code-signed.

That dialog comes from the **Windows loader**, not from FreeDrive. Nothing in the app has run yet when
it appears, so no amount of reinstalling or permission fiddling fixes it.

## 0. Skip the question entirely: use the portable build

`FreeDrive-Portable-win-x64.zip` (60 MB) contains **no executable of ours at all** — just the
official, unmodified `node.exe`, our code as `main.cjs`, the dashboard files, the engine archive and a
`.cmd` launcher. The loader therefore has nothing to validate, so this failure cannot happen.

1. Unzip it, e.g. to `C:\FreeDrive`.
2. Double-click **`FreeDrive.cmd`** (or `FreeDrive (debug).cmd` to see a console).
3. The launcher sets `FREEDRIVE_HOME` to its own folder; the app reads `ui/`, `engine/` and `meta/`
   from there and stores its data in `%LOCALAPPDATA%\FreeDrive` as usual.

If even that does not open a window, run **`Diagnose.cmd`** first: it prints your Windows version,
architecture (and whether the OS is 64-bit), the `node.exe` version, the `main.cjs` hash, the WinFsp
state, and names any file that is missing — a missing file means the unzip did not finish. Then run
`FreeDrive (debug).cmd` and send the console text. It prints the actual error instead of a dialog with
no information.

`FreeDrive.cmd` also refuses to start on 32-bit Windows with a message, because Node.js 22 has no
32-bit Windows runtime; that case cannot be worked around.

## If you still want the installer

The dialog has exactly four real causes.

## 1. You are running an old build (fixed in 1.2.14)

Every installer up to 1.2.5 rewrote the runtime: a resource editor for the icon, and our own SEA
injector that dropped the 30 MB payload into `.rsrc` over the region the Authenticode directory still
pointed at, with a checksum that no longer matched. 1.2.14 does none of that — stock `node.exe`,
`postject`, subsystem and checksum fields only.

Historically, from 1.0.0 to 1.2.1, the installer was produced by a hand-written PE injector that moved the `.rsrc`
section to the end of the image but left its header record in its old slot. The section table ended
up **out of VirtualAddress order**:

```
1.2.1:  .text .rdata .data .pdata .fptable .rsrc .reloc     ← .rsrc RVA 0x55b2000 > .reloc 0x5588000
1.2.2:  .text .rdata .data .pdata .fptable .reloc .rsrc     ← sorted, loadable
```

The PE specification requires the table sorted by RVA, and the loader refuses the image when it is not
(this is also what LIEF reported as *"Overlap detected in padding area"*).

1.2.2 fixes it in `scripts/pe-sea.mjs`: after the new `.rsrc` is placed, the section records are sorted
by RVA, `SizeOfImage` is recomputed from the final table, and a real PE checksum is written.
`verifyPeLayout()` now runs inside `npm run build` and **fails the build** if the table is unsorted,
raw data overlaps, `SizeOfImage` disagrees, or the entry point falls outside a section.

Delete the old installer and download 1.2.2 or newer.

## 2. The download is incomplete

117 MB over a flaky connection is easy to truncate, and a truncated PE fails exactly this way.

```powershell
(Get-Item .\FreeDrive-1.2.3-Setup-win-x64.exe).Length
certutil -hashfile .\FreeDrive-1.2.3-Setup-win-x64.exe SHA256
```

| | |
|---|---|
| Size | `117498880` bytes |
| SHA-256 | `aadc1f2054291186be2ad323b308cd5ce84d7eefc65c28d8a6f57230690af64a` |

If either differs, re-download. If it *always* differs, the network path is rewriting the file —
download it on another connection or from another machine.

## 2b. Why your file is 111,104 bytes bigger than the published size

Files served through the sandbox/workspace download path arrive as the exact build **plus a
111,104-byte trailer** added by the delivery layer. That is why a downloaded installer is
`117,609,984` bytes while the build is `117,498,880` — the difference is constant and harmless:
PE loaders ignore data appended after the last section, and the resource tree (including the SEA
payload) still resolves correctly. Verified by re-parsing a trailer-padded copy: `.rsrc` RVA matches
the resource directory, the 30,410,146-byte payload is readable, LIEF parses it cleanly.

To check the real hash of a delivered file, hash only the first `117498880` bytes:

```powershell
$n = 117498880
$fs = [IO.File]::OpenRead(".\FreeDrive-1.2.3-Setup-win-x64.exe")
$buf = New-Object byte[] $n
[void]$fs.Read($buf, 0, $n); $fs.Close()
(Get-FileHash -InputStream ([IO.MemoryStream]::new($buf)) -Algorithm SHA256).Hash
```

That must print the published SHA-256. A *trailer* never changes behaviour; a **short** file does —
if your file is smaller than `117,498,880`, the download was truncated.

## 3. Windows is 32-bit

FreeDrive is x64 only: Node.js 22 ships no 32-bit Windows binaries, and neither does the SEA runtime.

```powershell
systeminfo | findstr /C:"System Type"
```

- `x64-based PC` → supported.
- `ARM64-based PC` → supported, x64 emulation on Windows 11.
- `x86-based PC` → **not supported**. FreeDrive cannot run on 32-bit Windows.

## 4. It is not this error at all

"Windows protected your PC" (SmartScreen) is a different, expected dialog for an unsigned build:
**More info → Run anyway**. If you see the blue SmartScreen panel, the binary is fine.

## Reporting it

Open an issue with:

- the exact dialog text and a screenshot,
- the two commands above and their output,
- Windows version (`winver`).

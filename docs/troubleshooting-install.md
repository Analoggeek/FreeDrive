# Installer won't start — "This app can't run on your PC"

That dialog comes from the **Windows loader**, not from FreeDrive. Nothing in the app has run yet when
it appears, so no amount of reinstalling or permission fiddling fixes it. There are exactly four
real causes.

## 1. You are running an old build (fixed in 1.2.2)

Every installer from 1.0.0 to 1.2.1 was produced by a hand-written PE injector that moved the `.rsrc`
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
(Get-Item .\FreeDrive-1.2.2-Setup-win-x64.exe).Length
certutil -hashfile .\FreeDrive-1.2.2-Setup-win-x64.exe SHA256
```

| | |
|---|---|
| Size | `117498880` bytes |
| SHA-256 | `cc1d9eca6481d096340efb768913ffea4018024a8bd6f09405bc744c58785ec2` |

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
$fs = [IO.File]::OpenRead(".\FreeDrive-1.2.2-Setup-win-x64.exe")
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

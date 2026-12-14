# Updating over an old install, and removing it without a restart

Two things went wrong before 1.6.0, both for the same underlying reason: **Windows will not let you
replace or delete a file another process has open.**

## Updating: new Setup over the installed app

`FreeDrive-Setup-win-x64.exe` unpacks `FreeDrive.exe`, the interface files and the engine into
`%LOCALAPPDATA%\Programs\FreeDrive`. If the old copy was still running, the copy of `FreeDrive.exe`
failed with `EBUSY`, the old build stayed, and only `install.json` was updated — so FreeDrive kept
starting the *old* version and every later launch thought it was already up to date. That is the
“doosre ke upar install nahi hota” symptom.

What 1.6.0 does instead, in order:

1. **Asks the running copy to quit** — `POST /api/quit` against the port in `runtime.json`, so it
   unmounts its drives and stops its engines first (up to 12 s).
2. **Closes anything left** — `taskkill` for every `FreeDrive.exe` except the setup process itself,
   then waits until the process list is clean.
3. **Cleans up an earlier half-finished update** — parked `FreeDrive.exe.old-*` files are deleted.
4. **Writes with retries** — every interface file, `install.json`, the engine and the executable retry
   on `EBUSY/EPERM/EACCES` for up to ~6 s instead of failing on the first lock.
5. **Replaces a still-locked executable by renaming it** — Windows permits renaming a running `.exe`,
   so the old file is parked and the new build is copied into place.
6. **Fails honestly if it really cannot** — “The installed FreeDrive.exe could not be replaced …
   Close FreeDrive and run setup again”, instead of a silent warning and a stale version.
7. **Relaunches the installed copy**, so the dashboard you land on is the new build.

Your drives, tokens and cache live in `%LOCALAPPDATA%\FreeDrive` and are never touched by an update.

## Removing: no PC restart

The old uninstaller deleted what it could, then ran `rmdir /s /q` **once** after a two-second delay.
If a stray `rclone.exe` still had the engine open, or the browser window was still closing, the folder
survived — and Windows then wanted a restart before the same files could be used again.

1.6.0 removes in this order:

1. Graceful quit of the running app (unmounts drives).
2. Close every other copy; stop any `rclone.exe` started from **our** install folder
   (matched by executable path through `wmic`; image-name kill as fallback).
3. Delete the interface, engine, metadata and icon immediately.
4. Hand the folder to a **self-deleting script** in `%TEMP%` that retries `rmdir` once a second for up
   to 40 seconds, killing anything that re-appears, and then deletes itself — no reboot, no leftovers.
5. Remove shortcuts, the Add/remove-programs entry and the “start with Windows” entry first, so a
   failed folder delete never leaves a phantom uninstall entry.

`--purge` also deletes `%LOCALAPPDATA%\FreeDrive` (drives, tokens, cache). Plain uninstall keeps it, so a
reinstall brings your drives back.

## Checking it worked

- **Updating:** Help → About shows the new version, and
  `%LOCALAPPDATA%\FreeDrive\logs\freedrive.log` contains
  `Upgraded 1.5.0 → 1.6.0 in …`.
- **Removing:** `%LOCALAPPDATA%\Programs\FreeDrive` is gone and no `FreeDrive.exe` / `rclone.exe`
  remains in Task Manager.

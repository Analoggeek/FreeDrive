# FreeDrive — Hindi / Hinglish quick start

Yeh chhota guide un logon ke liye hai jo seedha install karke drive mount karna chahte hain.

## 1. Download aur install

1. [Releases](https://github.com/Analoggeek/FreeDrive/releases/latest) page se
   `FreeDrive-1.1.1-Setup-win-x64.exe` download karo (~117 MB).
2. File par double-click → Windows "unknown publisher" bolega (binary code-signed nahi hai). Release
   page par diya SHA-256 match karo, phir **More info → Run anyway**.
3. Dashboard khul jayega. Agar neeche banner aaye "WinFsp is not installed" to **Install driver**
   dabao — ek baar Windows ka permission (UAC) maangega, allow kar dena.

> FreeDrive aapke user folder me install hota hai — `%LOCALAPPDATA%\Programs\FreeDrive`.
> Koi admin rights permanently nahi chahiye (sirf WinFsp driver ke liye ek baar).

## 2. Pehla drive jodo

1. **Add drive** par click karo.
2. Provider chuno — Google Drive, OneDrive, Dropbox, TeraBox, Amazon S3, WebDAV, SFTP, ya
   *Local / network folder* (koi bhi folder ya `\\NAS\share`).
3. Sign-in:
   - **Google / Microsoft / Dropbox** — browser window khulti hai, wahan login karo. Har baar naya
     browser profile khulta hai, isliye aap kaunsa account add karna chahte ho woh chun sakte ho.
   - **TeraBox** — alag window khulti hai, usme login karo; app sirf session cookie leta hai, password
     nahi.
   - **S3 / B2 / WebDAV / SFTP / SMB** — endpoint aur keys form me bhar do.
4. Letter chuno (jaise `G:`) → **Connect**. Bas — ab Explorer me `G:` par cloud dikhega.

## 3. Rozana kaam ki cheezein

- **Tray icon** (system tray me FreeDrive): *mount all*, *unmount all*, dashboard kholo, ya quit.
- **Drag & drop** se drive cards ka order badal sakte ho — order save ho jata hai.
- **Settings → Cache & power**:
  - *Unmount idle drives* — 15/30/60 minute inactive rahe to drive khud unmount ho jayegi.
  - *Cache expiry* — cache kitne din rakhna hai.
  - *Low-bandwidth mode* — metered connection par speed 3 MB/s tak limit.
- **Apply to running drives** — naye flags turant lagane ke liye sab mounts restart ho jate hain.
- Drive settings me **Clear cached data** — cache folder khaali, aur kitna space free hua woh batata hai.
- **Refresh account info** — drive ke card par dikhta hai konsa account signed-in hai.

## 4. Common problems

| Problem | Solution |
|---|---|
| SmartScreen warning | Normal hai (code-signed nahi). SHA-256 verify karke *Run anyway* |
| "WinFsp is not installed" | Banner me **Install driver** dabao, UAC allow karo |
| Drive letter already used | Drive settings me doosra letter chuno |
| Drive mount hui par khaali dikhti hai | *Activity → Log* dekho — aksar sign-in expire hua hota hai |
| TeraBox cookie error | Drive settings se **Sign in again** |
| Dashboard 401 | Tray ya Start menu se dashboard dobara kholo |

Logs: `%LOCALAPPDATA%\FreeDrive\logs\` (ya *Settings → Logs*, ek click me copy).

## 5. Uninstall

Windows *Apps & features* se **FreeDrive** uninstall karo, ya app ke *Settings → Uninstall* se.
Aapki cloud files ko kuch nahi hota — sirf app aur uska cache hatta hai.

---

Poore technical details English README me hain: [`README.md`](../README.md).

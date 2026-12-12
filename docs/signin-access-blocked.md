# “Access blocked” / sign-in says you do not have access

Short version: **the provider is not refusing *you*, it is refusing the shared app ID.** Sign in with
your own free OAuth app ID (2 minutes, once per provider) or paste a token.

## Why it happens

FreeDrive signs in through rclone, and rclone ships with one shared OAuth client for every user in the
world. Providers have been closing that door:

| Provider | What changed | What you see |
|---|---|---|
| Google Drive / Photos | Google retired rclone's shared Google Drive client during **2026**; its docs now say an own client is *required* | “Access blocked: This app's request is invalid”, “This app is blocked”, “Google hasn't verified this app” |
| Microsoft (OneDrive, Azure) | App registrations must whitelist a redirect URI; tenant policy can require admin consent | `AADSTS50011` (redirect mismatch), “Need admin approval”, `AADSTS65001` |
| Dropbox, Box, pCloud | Rate-limited shared app; a redirect URI must be registered | “App is not allowed”, `redirect_uri_mismatch` |

None of this can be fixed inside FreeDrive — the app ID is not ours. Your own app ID is free, takes one
visit to the provider's console, and removes the limit permanently.

## Fix: bring your own app ID

In the sign-in step open **“Sign-in says access is blocked? Use your own app ID”**, follow the 4–5 steps
it lists, paste the **client ID** and **client secret**, then press **Save & sign in again**.

The redirect URI is always:

```
http://127.0.0.1:53682/
```

(Microsoft also accepts `http://localhost:53682/`.)

### Google Drive / Google Photos

1. <https://console.cloud.google.com/apis/credentials> → create or pick a project.
2. **APIs & Services → Library** → enable **Google Drive API** (and **Photos Library API** for Photos).
3. **OAuth consent screen** → *External* → add your own Gmail under **Test users**.
   (While the app is in “Testing”, Google shows a warning page — press *Advanced → Go to … (unsafe)*;
   it is your own app, nobody else can use it.)
4. **Credentials → Create credentials → OAuth client ID → Desktop app**.
5. Paste the client ID + secret into FreeDrive → **Save & sign in again**.

### OneDrive / Azure Blob

1. <https://portal.azure.com/#view/Microsoft_AAD_RegisteredApps/ApplicationsListBlade> → **New registration**.
2. Supported account types: *Accounts in any organizational directory and personal Microsoft accounts*.
3. **Authentication → Add a platform → Mobile and desktop applications** → redirect URI
   `http://localhost:53682/`.
4. **Certificates & secrets → New client secret** → copy the **value** (not the ID).
5. Paste the **Application (client) ID** + secret into FreeDrive.

A work/school tenant may still need an administrator to grant consent once — that is a tenant policy,
not something an app can bypass.

### Dropbox / Box / pCloud

Open the console from the panel, create an app, add the redirect URI, copy the key/secret pair. For
Dropbox also enable the `files.metadata.*`, `files.content.*` and `sharing.*` scopes.

## Plan B: paste a token (no browser, no app ID)

1. On any Windows PC with rclone installed: `rclone authorize "drive"` (or `"onedrive"`, `"dropbox"`, …).
2. A browser opens, you approve, the console prints a block between `--->` and `<---`.
3. FreeDrive → sign-in step → **“Sign-in not working? Use a token instead”** → paste → **Use this token**.

FreeDrive validates `access_token` / `refresh_token` before storing it, so a broken paste is rejected
with a clear message instead of a failed mount later.

## What FreeDrive now tells you

| Situation | Message |
|---|---|
| Shared app blocked by the provider | names the 2026 Google retirement and points at *Create my own app ID* |
| Redirect URI wrong | “Add exactly `http://127.0.0.1:53682/` …” |
| Work/school consent missing | “needs an administrator to approve the app” |
| Busy local port | “The sign-in port (53682) is already in use…” |
| Firewall blocked the callback | “a firewall or antivirus is blocking the local port…” |

Every message keeps the engine's own output lines, so a support report has the raw text.

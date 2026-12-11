# Shogo AI — Android

A streaming AI chat client for Android: a mobile-first web app plus a native
shell that packages it into an installable **APK**, built automatically by
GitHub Actions.

## Get the APK

**Fastest:** download [`shogo-ai.apk`](https://github.com/Erawat4l/shogo-ai/releases/latest/download/shogo-ai.apk)
from the latest release — no build needed. It is signed with the project's
stable release key, so it installs as an update over earlier builds.

Or build one yourself:

1. Open this repo's **Actions** tab → **Android APK** → **Run workflow**.
2. When the green run finishes, open it and download the **`shogo-ai-apk`** artifact.
3. On the phone, tap the downloaded `.apk` → allow install from that app once →
   *Install anyway* if Play Protect warns (the app is self-signed, not Play-signed).

Every run also attaches the APK to a Release when you push a tag (`git tag v1.1.0 && git push --tags`).

## Run it locally

```bash
bun install
bun run dev          # web app on http://localhost:3000
bun run dev:full     # + the chat backend on :3001
```

## Build the APK on your machine

```bash
bun run build                                     # web client → dist/
ANDROID_HOME=~/android-sdk ./scripts/build-apk.sh https://your-backend-url
```

Needs JDK 17+, Android `build-tools;34.0.0` and `platforms;android-34`.
The result lands in `dist-apk/shogo-ai.apk`.

## How it fits together

| Part | Where |
|---|---|
| Chat UI (React, mobile-first) | `src/` |
| Streaming chat API (`/api/chat`, `/api/models`) | `custom-routes.ts` |
| Native Android shell (WebView + bundled assets) | `android/src/ai/shogo/app/MainActivity.java` |
| APK packaging & signing | `scripts/build-apk.sh` |
| CI build | `.github/workflows/android.yml` |
| One-command publish + build | `scripts/publish-apk-repo.sh` |

The web UI is compiled into `assets/` inside the APK and served to the WebView
from a virtual `https://app.local` origin, which is what lets the page use
`fetch()` with a streamed response body against the chat backend.

Chat history is stored on the device; the backend keeps no conversation data.

## Changing the backend URL

The address is baked in at build time (the `api_base` workflow input), and can
also be changed by the user at runtime under **Settings → Server URL** — so a
moved backend never requires a reinstall.

## Signing

Builds are signed with the key in the `ANDROID_KEYSTORE_BASE64` repository
secret. Without that secret each run generates a throwaway key, and a later
build cannot install over an earlier one (uninstall first). Keep one key for the
life of the app.

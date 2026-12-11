# Shogo AI — Android APK

The Android app is a native shell around the same chat client the browser runs.
The UI is compiled by Vite and bundled **inside** the APK (`assets/`), so the app
opens instantly and works offline for everything except the reply itself.

## Install

1. Copy `dist-apk/shogo-ai.apk` to the phone (or tap the download link you were sent).
2. Open it. Android will ask to allow installs from that app — allow it once.
3. "Install anyway" if Play Protect warns: the app is self-signed, not Play-signed.

Requires Android 6.0 (API 23) or newer.

## Where the AI comes from

The app calls `/api/chat` on the backend URL baked into the APK (see
`assets/config.js` inside the APK). That URL is picked when you build:

```bash
./scripts/build-apk.sh https://your-app-host
```

If the host ever changes, the user does **not** need a new APK — the address is
editable in the app under **Settings → Server URL**, and stored on the device.

Chat history lives on the phone (`localStorage`), never on the server.

## How it works

| Piece | File |
|---|---|
| Native shell (WebView + asset server) | `android/src/ai/shogo/app/MainActivity.java` |
| Manifest, theme, icons | `android/{AndroidManifest.xml,res/}` |
| Build script | `scripts/build-apk.sh` |
| Icon renderer | `scripts/make-icons.mjs` |

`MainActivity` serves the bundled files through `shouldInterceptRequest` on the
virtual origin `https://app.local`. Serving over https (instead of `file://`) is
what allows `fetch()` with a streaming body and normal CORS behaviour against the
AI backend. Any other host opens in the system browser.

## Rebuild

```bash
# one-time, if the SDK is not installed yet
sdkmanager "platforms;android-34" "build-tools;34.0.0"

./scripts/build-apk.sh https://9b559382-a09a-4f4c-a522-a18b311414ad.preview.shogo.ai
```

The script packages the current `dist/` build, drops stale hashed bundles, and
signs with `android/shogo-release.keystore`.

**Keep `shogo-release.keystore`.** Android only installs an update whose
signature matches the installed app, so losing the key means every user must
uninstall before reinstalling. Local password: `shogo-ai-local`
(alias `shogo`).

## Prefer no APK?

The same app is installable straight from the browser: open the preview URL in
Chrome → menu → **Add to Home screen**. It runs full-screen from the same
manifest (`public/manifest.webmanifest`) with the same icon.

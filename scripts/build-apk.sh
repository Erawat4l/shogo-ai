#!/usr/bin/env bash
# Builds a signed, installable Shogo AI APK from the current web build.
#
#   ./scripts/build-apk.sh [API_BASE_URL]
#
# API_BASE_URL is baked into the APK as the default AI backend (the app's own
# Settings screen can change it later). Requires the Android build-tools and a
# JDK on PATH; both are installed by scripts/setup-android.sh.
set -euo pipefail

PROJECT_ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$PROJECT_ROOT"

ANDROID_HOME="${ANDROID_HOME:-/opt/android-sdk}"
BUILD_TOOLS="$ANDROID_HOME/build-tools/34.0.0"
PLATFORM="$ANDROID_HOME/platforms/android-34/android.jar"
ANDROID_JAR="$PLATFORM"

for tool in aapt2 d8 zipalign apksigner; do
  [ -x "$BUILD_TOOLS/$tool" ] || { echo "missing $BUILD_TOOLS/$tool — run scripts/setup-android.sh" >&2; exit 1; }
done
[ -f "$ANDROID_JAR" ] || { echo "missing $ANDROID_JAR" >&2; exit 1; }

API_BASE="${1:-${SHOGO_API_BASE:-}}"
WORK="$PROJECT_ROOT/android/build"
OUT="$PROJECT_ROOT/android/out"
rm -rf "$WORK" "$OUT"
mkdir -p "$WORK/assets" "$OUT/classes" "$OUT/dex" "$PROJECT_ROOT/dist-apk"

echo "==> staging web assets"
if [ ! -f dist/index.html ]; then
  echo "dist/ is missing — run \`bun run build\` first (CI does this for you)." >&2
  exit 1
fi
cp -R dist/. "$WORK/assets/"

# Bundler output may reference assets either relatively (./assets/x.js, what
# `vite build` with base './' emits) or absolutely (/assets/x.js, and with the
# runtime's own /p/<project-id>/ proxy prefix). Inside the APK everything is
# served from the virtual root, so normalize all three forms to './'.
# Watch-mode builds also leave older hashed bundles in dist/assets, so drop
# anything the current index.html does not reference.
python3 - "$WORK/assets" <<'PY'
import os, re, sys

root = sys.argv[1]
html_path = os.path.join(root, "index.html")
html = open(html_path, encoding="utf-8").read()
html, n_proxy = re.subn(r'"/p/[0-9a-f-]{36}/', '"./', html)
html, n_root = re.subn(r'(src|href)="/', r'\1="./', html)
open(html_path, "w", encoding="utf-8").write(html)

referenced = set(re.findall(r'\./(assets/[^"\'\s>]+)', html))
assets_dir = os.path.join(root, "assets")
pruned = 0
if os.path.isdir(assets_dir):
    for name in os.listdir(assets_dir):
        if os.path.isdir(os.path.join(assets_dir, name)):
            continue
        if f"assets/{name}" not in referenced:
            os.remove(os.path.join(assets_dir, name))
            pruned += 1
print(f"    paths: {n_proxy} proxy-prefixed + {n_root} root-absolute normalized; pruned {pruned} stale bundle(s)")
PY

if [ -n "$API_BASE" ]; then
  printf "window.__SHOGO_API_BASE__ = '%s';\n" "$API_BASE" > "$WORK/assets/config.js"
  # The native shell loads the page from this same host and serves the bundled
  # assets for it, so /api/* calls are same-origin and never need a preflight.
  printf "%s\n" "$API_BASE" | sed -E 's#^https?://##; s#/.*$##' > "$WORK/assets/backend.txt"
  echo "    backend baked in: $API_BASE"
else
  echo "    WARNING: no API base given — the APK will call its own virtual origin."
fi

echo "==> compiling resources"
"$BUILD_TOOLS/aapt2" compile --dir android/res -o "$WORK/res.zip"
"$BUILD_TOOLS/aapt2" link \
  -o "$WORK/base.apk" \
  -I "$ANDROID_JAR" \
  --manifest android/AndroidManifest.xml \
  -A "$WORK/assets" \
  --min-sdk-version 23 \
  --target-sdk-version 34 \
  --version-code "${VERSION_CODE:-10}" \
  --version-name "${VERSION_NAME:-1.3.0}" \
  --auto-add-overlay \
  "$WORK/res.zip"

echo "==> compiling java"
javac -source 8 -target 8 \
  -bootclasspath "$ANDROID_JAR" -classpath "$ANDROID_JAR" \
  -d "$OUT/classes" $(find android/src -name '*.java') 2>&1 | grep -vE 'bootstrap class path|system modules path|source value 8|target value 8|deprecat' || true
if [ -z "$(find "$OUT/classes" -name '*.class' -print -quit)" ]; then
  echo "javac produced no classes — see errors above" >&2
  exit 1
fi

echo "==> dexing"
"$BUILD_TOOLS/d8" --release --min-api 23 --lib "$ANDROID_JAR" --output "$OUT/dex" \
  $(find "$OUT/classes" -name '*.class')

echo "==> packaging"
cp "$WORK/base.apk" "$OUT/unsigned.apk"
( cd "$OUT/dex" && "$BUILD_TOOLS/aapt" add -f "$OUT/unsigned.apk" classes.dex >/dev/null )

echo "==> aligning + signing"
"$BUILD_TOOLS/zipalign" -f -p 4 "$OUT/unsigned.apk" "$OUT/aligned.apk"

KEYSTORE="${ANDROID_KEYSTORE:-$PROJECT_ROOT/android/shogo-release.keystore}"
KEY_ALIAS="${ANDROID_KEY_ALIAS:-shogo}"
STORE_PASS="${ANDROID_KEYSTORE_PASSWORD:-shogo-ai-local}"
KEY_PASS="${ANDROID_KEY_PASSWORD:-$STORE_PASS}"

if [ ! -f "$KEYSTORE" ]; then
  echo "    creating signing key at $KEYSTORE"
  echo "    (keep it, or set ANDROID_KEYSTORE_BASE64 in CI — builds signed with a"
  echo "     different key cannot install over an existing install)"
  keytool -genkeypair -v -keystore "$KEYSTORE" -alias "$KEY_ALIAS" -keyalg RSA -keysize 2048 \
    -validity 10950 -storepass "$STORE_PASS" -keypass "$KEY_PASS" \
    -dname "CN=Shogo AI, OU=Android, O=Shogo, L=Internet, C=US" >/dev/null 2>&1
fi

"$BUILD_TOOLS/apksigner" sign \
  --ks "$KEYSTORE" --ks-key-alias "$KEY_ALIAS" \
  --ks-pass "pass:$STORE_PASS" --key-pass "pass:$KEY_PASS" \
  --min-sdk-version 23 \
  --out "$PROJECT_ROOT/dist-apk/shogo-ai.apk" "$OUT/aligned.apk"

"$BUILD_TOOLS/apksigner" verify --print-certs "$PROJECT_ROOT/dist-apk/shogo-ai.apk" | head -4

echo
echo "APK ready: $PROJECT_ROOT/dist-apk/shogo-ai.apk ($(du -h "$PROJECT_ROOT/dist-apk/shogo-ai.apk" | cut -f1))"

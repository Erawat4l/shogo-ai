#!/usr/bin/env bash
# Publishes this project to a public GitHub repo and builds the APK in CI.
#
#   ./scripts/publish-apk-repo.sh [repo-name] [backend-url]
#
# Defaults: repo "shogo-ai", backend = the current preview URL.
# Requires: git, gh (authenticated: `gh auth login`).
#
# SKIP_WORKFLOW=1 publishes the source only. Use it when the gh token lacks the
# `workflow` scope (a plain `repo` token cannot push .github/workflows/).
#
# Why it stages a copy instead of pushing this directory: the sandbox's git root
# is the whole workspace (MEMORY.md, other projects, agent state), so publishing
# "the repo" from here would ship all of that. The stage is a standalone repo
# containing only this project.
set -euo pipefail

REPO_NAME="${1:-shogo-ai}"
API_BASE="${2:-https://9b559382-a09a-4f4c-a522-a18b311414ad.preview.shogo.ai}"
BRANCH="main"
KEYSTORE="android/shogo-release.keystore"
KEYSTORE_PASS="${ANDROID_KEYSTORE_PASSWORD:-shogo-ai-local}"
STAGE_REL=".tmp/publish-repo"
SKIP_WORKFLOW="${SKIP_WORKFLOW:-0}"
EXTRA_EXCLUDES=()
[ "$SKIP_WORKFLOW" = "1" ] && EXTRA_EXCLUDES=(--exclude=./.github)

say() { printf '\n\033[1;35m==> %s\033[0m\n' "$*"; }
die() { printf '\033[1;31merror:\033[0m %s\n' "$*" >&2; exit 1; }

cd "$(dirname "$0")/.."
PROJECT="$PWD"
STAGE="$PROJECT/$STAGE_REL"

command -v git >/dev/null 2>&1 || die "git is not installed"
command -v gh  >/dev/null 2>&1 || die "install the GitHub CLI: https://cli.github.com"
command -v tar >/dev/null 2>&1 || die "tar is not installed"
gh auth status >/dev/null 2>&1 || die "not logged in — run: gh auth login"
[ -f .github/workflows/android.yml ] || die "missing .github/workflows/android.yml"

OWNER="$(gh api user -q .login)"
SLUG="$OWNER/$REPO_NAME"

# ---------------------------------------------------------------------------
# 1. Stage a standalone copy: the source of the public repo.
# ---------------------------------------------------------------------------
say "Staging the project for publication"
rm -rf "$STAGE"
mkdir -p "$STAGE"

tar -cf - \
  "${EXTRA_EXCLUDES[@]+"${EXTRA_EXCLUDES[@]}"}" \
  --exclude='./node_modules' \
  --exclude='./dist' \
  --exclude='./dist-apk' \
  --exclude='./.shogo' \
  --exclude='./.tmp' \
  --exclude='./.git' \
  --exclude='./.cursor' \
  --exclude='./.tech-stack' \
  --exclude='./project' \
  --exclude='./android/build' \
  --exclude='./android/out' \
  --exclude='*.keystore' \
  --exclude='./AGENTS.md' \
  --exclude='./prisma/dev.db' \
  --exclude='./prisma/dev.db-shm' \
  --exclude='./prisma/dev.db-wal' \
  --exclude='.DS_Store' \
  --exclude='./.env' \
  --exclude='./.env.*' \
  . | ( cd "$STAGE" && tar -xf - )

FILE_COUNT="$(cd "$STAGE" && find . -type f | wc -l | tr -d ' ')"
echo "    $FILE_COUNT files staged (no keys, no node_modules, no runtime state)"

# ---------------------------------------------------------------------------
# 2. Create the repository if it does not exist yet.
# ---------------------------------------------------------------------------
say "Repository github.com/$SLUG (public)"
if gh repo view "$SLUG" >/dev/null 2>&1; then
  echo "    already exists — updating it"
else
  gh repo create "$REPO_NAME" --public \
    --description "Shogo AI — Android chat app (streaming AI assistant) built to an installable APK with GitHub Actions"
fi

# ---------------------------------------------------------------------------
# 3. Commit the tree as one clean commit and push.
# ---------------------------------------------------------------------------
say "Pushing"
gh auth setup-git >/dev/null 2>&1 || true
cd "$STAGE"
git init -q -b "$BRANCH"
git -c user.name="Shogo AI" -c user.email="shogo@users.noreply.github.com" add -A
git -c user.name="Shogo AI" -c user.email="shogo@users.noreply.github.com" \
  commit -q -m "Shogo AI: Android app, chat backend and APK workflow"
git remote add origin "https://github.com/$SLUG.git"

if ! git push -q -u origin "$BRANCH" 2>/dev/null; then
  echo "    the remote has different history — replacing it with this tree"
  git push -q -u origin "$BRANCH" --force
fi

# ---------------------------------------------------------------------------
# 4. Give CI the same signing key, so a new APK installs over the old one.
# ---------------------------------------------------------------------------
cd "$PROJECT"
if [ -f "$KEYSTORE" ]; then
  say "Uploading the signing key as a repo secret (never committed)"
  gh secret set ANDROID_KEYSTORE_BASE64 --repo "$SLUG" \
    --body "$(base64 < "$KEYSTORE" | tr -d '\n')"
  gh secret set ANDROID_KEYSTORE_PASSWORD --repo "$SLUG" --body "$KEYSTORE_PASS"
else
  echo "No local keystore — CI will generate a throwaway key for this build."
fi

# ---------------------------------------------------------------------------
# 5. Build the APK in Actions and download it.
# ---------------------------------------------------------------------------
if [ "$SKIP_WORKFLOW" = "1" ]; then
  say "Source published; the APK workflow was not pushed (SKIP_WORKFLOW=1)"
  echo "Repo: https://github.com/$SLUG"
  exit 0
fi

say "Starting the Android APK workflow"
gh workflow run android.yml --repo "$SLUG" --ref "$BRANCH" -f api_base="$API_BASE"

sleep 12
RUN_ID="$(gh run list --repo "$SLUG" --workflow=android.yml --branch "$BRANCH" \
  --limit 1 --json databaseId -q '.[0].databaseId')"
[ -n "$RUN_ID" ] || die "the workflow did not start — open https://github.com/$SLUG/actions"

echo "    run: https://github.com/$SLUG/actions/runs/$RUN_ID"
if ! gh run watch "$RUN_ID" --repo "$SLUG" --interval 15 --exit-status; then
  gh run view "$RUN_ID" --repo "$SLUG" --log-failed | tail -40
  die "the build failed — see the log above"
fi

rm -rf dist-apk-ci
gh run download "$RUN_ID" --repo "$SLUG" --name shogo-ai-apk --dir dist-apk-ci

APK="$(find dist-apk-ci -name '*.apk' | head -1)"
[ -n "$APK" ] || die "the run succeeded but produced no APK"

say "APK ready: $APK ($(du -h "$APK" | cut -f1))"
echo "Repo:      https://github.com/$SLUG"
echo "Artifacts: https://github.com/$SLUG/actions/runs/$RUN_ID"

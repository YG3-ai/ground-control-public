#!/usr/bin/env bash
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
APP_SRC="$ROOT/apps/menu-bar"
DIST="$ROOT/apps/menu-bar/dist"
APP="$DIST/Ground Control.app"
BIN_DIR="$APP/Contents/MacOS"
RES_DIR="$APP/Contents/Resources"
RUNTIME_DIR="$RES_DIR/runtime"

rm -rf "$DIST"
mkdir -p "$BIN_DIR" "$RES_DIR"

# Checked-in app icons keep ordinary packaging reproducible. Regeneration uses
# the host's iconutil and is intentionally opt-in for icon-artwork changes.
if [[ "${GROUND_CONTROL_REGENERATE_ICONS:-0}" == "1" ]]; then
  python3 "$APP_SRC/scripts/generate-icons.py"
fi

cd "$APP_SRC"
swift build -c release --product GroundControlMenu
BIN="$(swift build -c release --show-bin-path)/GroundControlMenu"
cp "$BIN" "$BIN_DIR/GroundControlMenu"
cp "$APP_SRC/Info.plist" "$APP/Contents/Info.plist"
cp "$APP_SRC/Resources/AppIcon.icns" "$RES_DIR/"
cp "$APP_SRC/Resources/MenuBarIcon.png" "$RES_DIR/"
cp "$APP_SRC/Resources/MenuBarIcon@2x.png" "$RES_DIR/"
chmod +x "$BIN_DIR/GroundControlMenu"

# The downloadable app must not assume a private source checkout or a system
# Node installation.  Bundle only the generic, built runtime; first-run state
# (.env, account metadata, databases, logs) is created later under the user's
# Application Support directory by runtime/bootstrap.mjs.
RUNTIME_NODE="${GROUND_CONTROL_BUNDLED_NODE:-$(command -v node || true)}"
if [[ -z "$RUNTIME_NODE" || ! -x "$RUNTIME_NODE" ]]; then
  echo "A Node executable is required to bundle the local runtime" >&2
  exit 1
fi
if [[ ! -d "$ROOT/node_modules" ]]; then
  echo "node_modules is required to bundle the local runtime; run npm ci first" >&2
  exit 1
fi
npm run build >/dev/null
mkdir -p "$RUNTIME_DIR/packages" "$RUNTIME_DIR/scripts"
cp "$RUNTIME_NODE" "$RUNTIME_DIR/node"
chmod +x "$RUNTIME_DIR/node"
for pkg in shared relay worker; do
  mkdir -p "$RUNTIME_DIR/packages/$pkg"
  cp "$ROOT/packages/$pkg/package.json" "$RUNTIME_DIR/packages/$pkg/"
  cp -R "$ROOT/packages/$pkg/dist" "$RUNTIME_DIR/packages/$pkg/"
done
cp -R "$ROOT/node_modules" "$RUNTIME_DIR/node_modules"
cp "$ROOT/scripts/worker-instance-lock.mjs" "$RUNTIME_DIR/scripts/"
cp "$APP_SRC/runtime/bootstrap.mjs" "$APP_SRC/runtime/runtime-service.mjs" \
  "$APP_SRC/runtime/config.template.yaml" "$RUNTIME_DIR/"
chmod +x "$RUNTIME_DIR/bootstrap.mjs" "$RUNTIME_DIR/runtime-service.mjs"

add_release_url() {
  local key="$1"
  local value="$2"
  if [[ ! "$value" =~ ^https:// ]]; then
    echo "$key must be an HTTPS URL" >&2
    exit 1
  fi
  /usr/libexec/PlistBuddy -c "Add :$key string $value" "$APP/Contents/Info.plist"
}

# Public distribution metadata. These defaults point only at the public
# release repository; release operators may override them for a signed channel.
add_release_url "GCReleaseAPIURL" "${GROUND_CONTROL_RELEASE_API_URL:-https://api.github.com/repos/YG3-ai/ground-control-public/releases/latest}"
add_release_url "GCReleasePageURL" "${GROUND_CONTROL_RELEASE_PAGE_URL:-https://github.com/YG3-ai/ground-control-public/releases}"

# Ad-hoc sign so Gatekeeper is less annoying for local use
codesign --force --deep --sign - "$APP" 2>/dev/null || true

echo "Built: $APP"

#!/usr/bin/env bash
set -euo pipefail

REPO_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
APP_HOME="${HERDR_APP_HOME:-$HOME/.config/herdr-app}"
SKIP_CHECK=0

for arg in "$@"; do
  case "$arg" in
    --skip-check) SKIP_CHECK=1 ;;
    *)
      echo "Unknown option: $arg" >&2
      echo "Usage: $0 [--skip-check]" >&2
      exit 1
      ;;
  esac
done

mkdir -p "$APP_HOME/layouts" "$APP_HOME/mods" "$APP_HOME/themes" "$APP_HOME/.backups"

STAMP="$(date +%Y%m%d-%H%M%S)"
BACKUP_DIR="$APP_HOME/.backups/herdr-chat-layout-$STAMP"
mkdir -p "$BACKUP_DIR"

python3 - "$APP_HOME" "$BACKUP_DIR" <<'PY'
import json, os, shutil, sys

app_home, backup_dir = sys.argv[1], sys.argv[2]
targets = [
    ("layouts/chat.json", "file"),
    ("mods/chat-layout", "dir"),
    ("themes/tokyo-night.json", "file"),
    ("keys.json", "file"),
]
manifest = {}
for rel, kind in targets:
    src = os.path.join(app_home, rel)
    dst = os.path.join(backup_dir, rel)
    exists = os.path.exists(src)
    manifest[rel] = {"exists": exists, "kind": kind}
    if exists:
        os.makedirs(os.path.dirname(dst), exist_ok=True)
        if kind == "dir":
            shutil.copytree(src, dst)
        else:
            shutil.copy2(src, dst)

with open(os.path.join(backup_dir, "manifest.json"), "w", encoding="utf-8") as f:
    json.dump(manifest, f, indent=2)
PY

printf '%s\n' "$BACKUP_DIR" > "$APP_HOME/.backups/herdr-chat-layout-latest"

cp "$REPO_DIR/layouts/chat.json" "$APP_HOME/layouts/chat.json"
rm -rf "$APP_HOME/mods/chat-layout"
mkdir -p "$APP_HOME/mods/chat-layout"
cp "$REPO_DIR/mods/chat-layout/mod.json" "$APP_HOME/mods/chat-layout/mod.json"
cp "$REPO_DIR/mods/chat-layout/main.js" "$APP_HOME/mods/chat-layout/main.js"

if [ ! -f "$APP_HOME/themes/tokyo-night.json" ]; then
  cp "$REPO_DIR/themes/tokyo-night.json" "$APP_HOME/themes/tokyo-night.json"
fi

python3 - "$APP_HOME/keys.json" "$REPO_DIR/keys.chat.json" <<'PY'
import json, os, sys

keys_path, patch_path = sys.argv[1], sys.argv[2]
with open(patch_path, "r", encoding="utf-8") as f:
    patch = json.load(f)

if os.path.exists(keys_path):
    with open(keys_path, "r", encoding="utf-8") as f:
        data = json.load(f)
else:
    data = {}

if not isinstance(data, dict):
    raise SystemExit(f"Expected JSON object in {keys_path}")

data["layout:chat"] = patch["layout:chat"]

with open(keys_path, "w", encoding="utf-8") as f:
    json.dump(data, f, indent=2)
    f.write("\n")
PY

if [ "$SKIP_CHECK" -eq 0 ] && command -v herdr-app >/dev/null 2>&1; then
  if ! HERDR_APP_HOME="$APP_HOME" herdr-app check "$APP_HOME/mods/chat-layout"; then
    echo "herdr-app check failed; rolling back..." >&2
    HERDR_APP_HOME="$APP_HOME" "$REPO_DIR/rollback.sh" "$BACKUP_DIR"
    exit 1
  fi
fi

echo "Installed herdr-chat-layout into $APP_HOME"
echo "Backup saved to: $BACKUP_DIR"
echo "Rollback anytime with: $REPO_DIR/rollback.sh"

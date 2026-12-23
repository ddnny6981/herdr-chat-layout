#!/usr/bin/env bash
set -euo pipefail

APP_HOME="${HERDR_APP_HOME:-$HOME/.config/herdr-app}"
LATEST_FILE="$APP_HOME/.backups/herdr-chat-layout-latest"

if [ $# -ge 1 ]; then
  BACKUP_DIR="$1"
elif [ -f "$LATEST_FILE" ]; then
  BACKUP_DIR="$(cat "$LATEST_FILE")"
else
  echo "No backup found at $LATEST_FILE" >&2
  exit 1
fi

MANIFEST="$BACKUP_DIR/manifest.json"
if [ ! -f "$MANIFEST" ]; then
  echo "Missing manifest: $MANIFEST" >&2
  exit 1
fi

python3 - "$APP_HOME" "$BACKUP_DIR" "$MANIFEST" <<'PY'
import json, os, shutil, sys

app_home, backup_dir, manifest_path = sys.argv[1], sys.argv[2], sys.argv[3]
with open(manifest_path, "r", encoding="utf-8") as f:
    manifest = json.load(f)

for rel, info in manifest.items():
    target = os.path.join(app_home, rel)
    saved = os.path.join(backup_dir, rel)
    kind = info.get("kind", "file")
    if info.get("exists"):
        os.makedirs(os.path.dirname(target), exist_ok=True)
        if kind == "dir":
            if os.path.exists(target):
                shutil.rmtree(target)
            shutil.copytree(saved, target)
        else:
            shutil.copy2(saved, target)
    else:
        if kind == "dir" and os.path.exists(target):
            shutil.rmtree(target)
        elif os.path.exists(target):
            os.remove(target)
PY

if command -v herdr-app >/dev/null 2>&1 && [ -S "$APP_HOME/herdr-app.sock" ]; then
  if HERDR_APP_HOME="$APP_HOME" herdr-app status 2>/dev/null | grep -q '"layout": "chat"'; then
    HERDR_APP_HOME="$APP_HOME" herdr-app do layout.switch '{"name":"main"}' >/dev/null 2>&1 || true
  fi
fi

echo "Rolled back herdr-chat-layout in $APP_HOME using $BACKUP_DIR"

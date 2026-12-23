import json
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from agy_transcript import IMG_EXTS, reduce_transcript

MD_EXTS = (".md", ".txt", ".json")


def collect_worker_artifacts(brain_dir, art_paths):
    artifacts, seen = [], set()

    def add_art(fp, src):
        if fp and fp not in seen and os.path.isfile(fp) and not os.path.basename(fp).startswith("."):
            low = os.path.basename(fp).lower()
            kind = "image" if low.endswith(IMG_EXTS) else ("markdown" if low.endswith(MD_EXTS) else "file")
            seen.add(fp)
            try:
                st = os.stat(fp)
                artifacts.append({
                    "name": os.path.basename(fp),
                    "path": fp,
                    "kind": kind,
                    "size": int(st.st_size),
                    "mtime": float(st.st_mtime),
                    "source": src,
                })
            except OSError:
                return

    if brain_dir and os.path.isdir(brain_dir):
        try:
            for fn in os.listdir(brain_dir):
                add_art(os.path.join(brain_dir, fn), "artifact")
            sc = os.path.join(brain_dir, "scratch")
            if os.path.isdir(sc):
                for fn in os.listdir(sc):
                    if fn.lower().endswith(IMG_EXTS + (".md",)):
                        add_art(os.path.join(sc, fn), "scratch")
        except OSError:
            pass
    for ap in reversed((art_paths or [])[-12:]):
        add_art(ap, "artifact")
    artifacts.sort(key=lambda x: x["mtime"], reverse=True)
    return artifacts[:40]


def main():
    conv_id = sys.argv[1].strip() if len(sys.argv) > 1 else ""
    if not conv_id or "/" in conv_id or "\\" in conv_id or ".." in conv_id:
        print("null")
        return
    home = os.path.expanduser("~")
    brain_dir = os.path.join(home, ".gemini", "antigravity-cli", "brain", conv_id)
    if not os.path.isdir(brain_dir):
        print(json.dumps({"convId": conv_id, "missing": True, "turns": [], "todos": [], "artifacts": []}))
        return
    turns, todos, _subs, art_paths, _pending = reduce_transcript(brain_dir, "")
    print(json.dumps({
        "convId": conv_id,
        "missing": False,
        "turns": turns or [],
        "todos": todos or [],
        "artifacts": collect_worker_artifacts(brain_dir, art_paths),
    }))


if __name__ == "__main__":
    main()

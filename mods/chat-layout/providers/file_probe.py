import json
import os
import subprocess
import sys

SKIP_DIRS = {
    ".git",
    "node_modules",
    ".next",
    "dist",
    "build",
    "target",
    "__pycache__",
    ".venv",
    "venv",
    ".cache",
    ".omo",
    ".idea",
    ".vscode",
    ".backups",
}


def resolve_cwd(raw):
    s = os.path.expanduser(str(raw or "").strip())
    if s and os.path.isdir(s):
        return s
    cur = os.getcwd()
    return cur if os.path.isdir(cur) else os.path.expanduser("~")


def list_via_git(cwd, limit=2500):
    try:
        proc = subprocess.run(
            ["git", "-c", "core.quotepath=false", "-C", cwd, "ls-files", "--cached", "--others", "--exclude-standard"],
            capture_output=True,
            text=True,
            encoding="utf-8",
            errors="replace",
            timeout=3,
            check=False,
        )
        if proc.returncode != 0:
            return None
        out = []
        seen = set()
        for line in proc.stdout.splitlines():
            p = line.strip().replace("\\", "/")
            if p and p not in seen:
                seen.add(p)
                out.append(p)
                if len(out) >= limit:
                    break
        return out
    except (OSError, subprocess.SubprocessError):
        return None


def list_via_walk(cwd, max_depth=5, limit=2000):
    out = []
    base = os.path.abspath(cwd)
    for root, dirs, files in os.walk(base):
        rel_root = os.path.relpath(root, base)
        depth = 0 if rel_root == "." else rel_root.count(os.sep) + 1
        dirs[:] = sorted(d for d in dirs if d not in SKIP_DIRS and not d.startswith(".")) if depth < max_depth else []
        for fn in sorted(files):
            if fn.startswith("."):
                continue
            rel = fn if rel_root == "." else os.path.join(rel_root, fn)
            out.append(rel.replace("\\", "/"))
            if len(out) >= limit:
                return out
    return out


def is_broad_dir(cwd):
    norm = os.path.normcase(os.path.realpath(cwd)).replace("\\", "/").rstrip("/")
    home_norm = os.path.normcase(os.path.realpath(os.path.expanduser("~"))).replace("\\", "/").rstrip("/")
    return norm == home_norm or norm.endswith("/windows/system32")


def main():
    cwd = resolve_cwd(sys.argv[1] if len(sys.argv) > 1 else "")
    files = list_via_git(cwd)
    if files is None:
        files = list_via_walk(cwd, max_depth=2, limit=250) if is_broad_dir(cwd) else list_via_walk(cwd)
    sys.stdout.write(json.dumps({"cwd": cwd, "files": files}, ensure_ascii=False))


if __name__ == "__main__":
    main()

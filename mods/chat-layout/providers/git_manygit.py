from __future__ import annotations

from concurrent.futures import ThreadPoolExecutor
import os
import subprocess

SKIP_DIRS = {".git", ".omo", "node_modules", "build", "target", "dist", ".venv", "__pycache__"}


def _git_out(argv: list[str], cwd: str) -> tuple[int, str]:
    try:
        p = subprocess.run(
            ["git", "--no-optional-locks", "-c", "core.quotepath=false", *argv],
            cwd=cwd, capture_output=True, text=True, encoding="utf-8", errors="replace", timeout=3.5, check=False,
        )
        return p.returncode, p.stdout or ""
    except (OSError, subprocess.SubprocessError):
        return 1, ""


def _inspect_subrepo(item: tuple[str, str], show_tags: bool) -> dict:
    rel_name, repo_path = item
    rc_b, br_out = _git_out(["symbolic-ref", "--short", "HEAD"], repo_path)
    branch = br_out.strip() if rc_b == 0 else ""
    if not branch:
        _, h_out = _git_out(["rev-parse", "--short", "HEAD"], repo_path)
        branch = f"HEAD@{h_out.strip()}" if h_out.strip() else "HEAD"
    rc_d, st_out = _git_out(["status", "--porcelain=v1", "-unormal"], repo_path)
    dirty = sum(1 for ln in st_out.splitlines() if ln.strip()) if rc_d == 0 else 0
    tag = ""
    if show_tags:
        rc_t, t_out = _git_out(["describe", "--tags", "--abbrev=0"], repo_path)
        if rc_t == 0 and t_out.strip():
            tag = t_out.strip()
        else:
            rc_tl, tl_out = _git_out(["tag", "--sort=-creatordate"], repo_path)
            if rc_tl == 0 and tl_out.strip():
                tag = tl_out.strip().splitlines()[0].strip()
    return {"name": rel_name, "path": repo_path, "branch": branch, "dirty": dirty, "tag": tag}


def scan_manygit(root_dir: str, max_depth: int = 3, show_tags: bool = True) -> list[dict]:
    root = os.path.abspath(os.path.expanduser(root_dir)) if root_dir else ""
    if not root or not os.path.isdir(root):
        return []
    rc_top, top_out = _git_out(["rev-parse", "--show-toplevel"], root)
    if rc_top == 0 and top_out.strip():
        return []
    limit = max(1, min(5, int(max_depth) if str(max_depth).lstrip("-").isdigit() else 3))
    found: list[tuple[str, str]] = []
    for cur, dirs, _ in os.walk(root, topdown=True):
        rel = os.path.relpath(cur, root)
        depth = 0 if rel == "." else rel.replace("\\", "/").count("/") + 1
        if depth > 0 and os.path.exists(os.path.join(cur, ".git")):
            found.append((rel.replace("\\", "/"), cur))
            dirs[:] = []
            continue
        if depth >= limit:
            dirs[:] = []
        else:
            dirs[:] = [d for d in sorted(dirs) if not d.startswith(".") and d not in SKIP_DIRS]
    picked = sorted(found, key=lambda x: x[0])[:30]
    if not picked:
        return []
    with ThreadPoolExecutor(max_workers=min(6, len(picked))) as pool:
        return list(pool.map(lambda it: _inspect_subrepo(it, bool(show_tags)), picked))

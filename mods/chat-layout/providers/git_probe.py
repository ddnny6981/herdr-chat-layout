#!/usr/bin/env python3
from __future__ import annotations

from concurrent.futures import ThreadPoolExecutor
import json
import os
import re
import shutil
import subprocess
import sys
import urllib.request

SLUG_RE = re.compile(r"github\.com[:/]([^/\s]+/[^/\s]+?)(?:\.git)?/?$", re.I)


def run_cmd(argv: list[str], cwd: str | None = None, timeout: float = 5.0) -> tuple[int, str]:
    try:
        p = subprocess.run(argv, cwd=cwd, capture_output=True, text=True, encoding="utf-8", errors="replace", timeout=timeout, check=False)
        return p.returncode, p.stdout or ""
    except (OSError, subprocess.SubprocessError):
        return 1, ""


def parse_repo_slug(remote_url: str) -> str:
    m = SLUG_RE.search((remote_url or "").strip())
    return m.group(1) if m else ""


def prettify_graph(raw: str) -> str:
    return raw.replace("*", "●").replace("|", "│").replace("/", "╱").replace("\\", "╲")


def parse_refs(raw_decor: str) -> list[str]:
    s = (raw_decor or "").strip().strip("()")
    return [p.strip().replace("->", "→") for p in s.split(",") if p.strip()][:4] if s else []


def collect_commits(top: str) -> list[dict]:
    fmt = "%x1f%h%x1f%H%x1f%d%x1f%an%x1f%ad%x1f%s"
    rc, out = run_cmd(["git", "-c", "core.quotepath=false", "log", "--graph", "--all", "--decorate=short", "--date=short", "-n", "45", f"--pretty=format:{fmt}"], cwd=top, timeout=5.0)
    if rc != 0 or not out.strip():
        return []
    rows: list[dict] = []
    for line in out.splitlines()[:60]:
        if "\x1f" not in line:
            g = prettify_graph(line.rstrip())
            if g.strip():
                rows.append({"graphOnly": True, "graph": g})
            continue
        parts = line.split("\x1f")
        if len(parts) >= 7:
            rows.append({
                "graphOnly": False, "graph": prettify_graph(parts[0]), "hash": parts[1].strip(),
                "fullHash": parts[2].strip(), "refs": parse_refs(parts[3]),
                "author": parts[4].strip(), "date": parts[5].strip(), "subject": parts[6].strip(),
            })
    return rows


def collect_worktrees(top: str) -> list[dict]:
    rc, out = run_cmd(["git", "worktree", "list", "--porcelain"], cwd=top, timeout=4.0)
    if rc != 0 or not out.strip():
        return []
    real_top = os.path.normcase(os.path.realpath(top))
    items, cur = [], {}
    for raw in out.splitlines() + [""]:
        line = raw.strip()
        if not line:
            if cur.get("path"):
                wp = cur["path"]
                items.append({
                    "path": wp, "name": os.path.basename(wp.rstrip("/\\")) or wp,
                    "head": cur.get("head", "")[:7], "branch": cur.get("branch", ""),
                    "bare": bool(cur.get("bare")), "detached": bool(cur.get("detached")),
                    "locked": bool(cur.get("locked")), "prunable": bool(cur.get("prunable")),
                    "isCurrent": os.path.normcase(os.path.realpath(wp)) == real_top,
                })
            cur = {}
        elif line.startswith("worktree "):
            cur["path"] = line[9:].strip()
        elif line.startswith("HEAD "):
            cur["head"] = line[5:].strip()
        elif line.startswith("branch "):
            b = line[7:].strip()
            cur["branch"] = b[11:] if b.startswith("refs/heads/") else b
        elif line in ("bare", "detached"):
            cur[line] = True
        elif line.startswith(("locked", "prunable")):
            cur[line.split()[0]] = True
    return items


def find_gh_bin() -> str | None:
    gh = shutil.which("gh")
    if gh:
        return gh
    for cand in ("/opt/homebrew/bin/gh", "/usr/local/bin/gh", os.path.expanduser("~/.local/bin/gh")):
        if os.path.isfile(cand) and os.access(cand, os.X_OK):
            return cand
    return None


def fetch_github_via_gh(slug: str, cwd: str | None) -> tuple[list[dict], list[dict], bool]:
    gh = find_gh_bin()
    if not gh:
        return [], [], False
    ra = ["-R", slug] if slug else []
    rc_p, out_p = run_cmd([gh, "pr", "list", *ra, "--state", "all", "--limit", "20", "--json", "number,title,state,isDraft,headRefName,baseRefName,author,updatedAt,url"], cwd=cwd, timeout=4.5)
    rc_i, out_i = run_cmd([gh, "issue", "list", *ra, "--state", "all", "--limit", "20", "--json", "number,title,state,labels,author,updatedAt,url"], cwd=cwd, timeout=4.5)
    if rc_p != 0 and rc_i != 0:
        return [], [], False
    prs, issues = [], []
    if rc_p == 0 and out_p.strip():
        try:
            prs = [{
                "number": it.get("number"), "title": str(it.get("title") or ""),
                "state": str(it.get("state") or "OPEN").upper(), "isDraft": bool(it.get("isDraft")),
                "headRef": str(it.get("headRefName") or ""), "baseRef": str(it.get("baseRefName") or ""),
                "author": str((it.get("author") or {}).get("login") or ""),
                "updatedAt": str(it.get("updatedAt") or "")[:10], "url": str(it.get("url") or ""),
            } for it in json.loads(out_p)]
        except ValueError:
            pass
    if rc_i == 0 and out_i.strip():
        try:
            issues = [{
                "number": it.get("number"), "title": str(it.get("title") or ""),
                "state": str(it.get("state") or "OPEN").upper(),
                "labels": [str(lb.get("name")) for lb in (it.get("labels") or []) if isinstance(lb, dict) and lb.get("name")][:4],
                "author": str((it.get("author") or {}).get("login") or ""),
                "updatedAt": str(it.get("updatedAt") or "")[:10], "url": str(it.get("url") or ""),
            } for it in json.loads(out_i)]
        except ValueError:
            pass
    return prs, issues, True


def fetch_github_via_rest(slug: str) -> tuple[list[dict], list[dict], bool]:
    if not slug:
        return [], [], False
    headers = {"Accept": "application/vnd.github+json", "User-Agent": "herdr-chat-layout"}
    tok = (os.environ.get("GH_TOKEN") or os.environ.get("GITHUB_TOKEN") or "").strip()
    if tok:
        headers["Authorization"] = f"Bearer {tok}"

    def get_json(url: str) -> list | None:
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers=headers), timeout=3.5) as resp:
                data = json.loads(resp.read().decode("utf-8", errors="replace"))
                return data if isinstance(data, list) else None
        except Exception:
            return None

    raw_prs = get_json(f"https://api.github.com/repos/{slug}/pulls?state=all&per_page=15")
    raw_iss = get_json(f"https://api.github.com/repos/{slug}/issues?state=all&per_page=25")
    if raw_prs is None and raw_iss is None:
        return [], [], False
    prs = [{
        "number": p.get("number"), "title": str(p.get("title") or ""),
        "state": "MERGED" if p.get("merged_at") else str(p.get("state") or "open").upper(),
        "isDraft": bool(p.get("draft")), "headRef": str((p.get("head") or {}).get("ref") or ""),
        "baseRef": str((p.get("base") or {}).get("ref") or ""),
        "author": str((p.get("user") or {}).get("login") or ""),
        "updatedAt": str(p.get("updated_at") or "")[:10], "url": str(p.get("html_url") or ""),
    } for p in (raw_prs or []) if isinstance(p, dict)]
    issues = [{
        "number": i.get("number"), "title": str(i.get("title") or ""),
        "state": str(i.get("state") or "open").upper(),
        "labels": [str(lb.get("name")) for lb in (i.get("labels") or []) if isinstance(lb, dict) and lb.get("name")][:4],
        "author": str((i.get("user") or {}).get("login") or ""),
        "updatedAt": str(i.get("updated_at") or "")[:10], "url": str(i.get("html_url") or ""),
    } for i in (raw_iss or []) if isinstance(i, dict) and "pull_request" not in i][:20]
    return prs, issues, True


def collect_github(slug: str, cwd: str | None) -> tuple[list[dict], list[dict], str]:
    prs, issues, ok = fetch_github_via_gh(slug, cwd)
    if ok:
        return prs, issues, "gh"
    prs, issues, ok = fetch_github_via_rest(slug)
    return (prs, issues, "rest") if ok else ([], [], "none")


def inspect_commit(top: str, sha: str) -> dict:
    clean = re.sub(r"[^0-9a-fA-F]", "", sha or "")[:40]
    if not clean:
        return {"error": "invalid sha"}
    rc, out = run_cmd(["git", "-c", "core.quotepath=false", "show", "--stat=72", "--date=short", "--format=%h%x1f%an%x1f%ad%x1f%B%x1e", clean], cwd=top, timeout=4.0)
    if rc != 0 or "\x1e" not in out:
        return {"error": "commit not found"}
    hdr, stat = out.split("\x1e", 1)
    parts = hdr.split("\x1f", 3)
    return {
        "hash": parts[0].strip() if parts else clean[:7],
        "author": parts[1].strip() if len(parts) > 1 else "",
        "date": parts[2].strip() if len(parts) > 2 else "",
        "message": (parts[3].strip() if len(parts) > 3 else "")[:1200],
        "statLines": [ln.rstrip() for ln in stat.strip().splitlines()[:32] if ln.strip()],
    }


def main() -> None:
    arg1 = os.path.expanduser(sys.argv[1]) if len(sys.argv) > 1 else ""
    mode = sys.argv[2] if len(sys.argv) > 2 else "overview"
    if mode == "gh":
        prs, issues, src = collect_github(sys.argv[1] if len(sys.argv) > 1 else "", None)
        sys.stdout.write(json.dumps({"prs": prs, "issues": issues, "ghSource": src}, ensure_ascii=False))
        return
    if not arg1 or not os.path.isdir(arg1):
        sys.stdout.write(json.dumps({"isRepo": False}))
        return
    rc, top_out = run_cmd(["git", "rev-parse", "--show-toplevel"], cwd=arg1, timeout=3.0)
    top = top_out.strip()
    if rc != 0 or not top:
        sys.stdout.write(json.dumps({"isRepo": False}))
        return
    if mode == "commit":
        sys.stdout.write(json.dumps(inspect_commit(top, sys.argv[3] if len(sys.argv) > 3 else ""), ensure_ascii=False))
        return
    _, br_out = run_cmd(["git", "symbolic-ref", "--short", "HEAD"], cwd=top, timeout=2.5)
    branch = br_out.strip() or f"HEAD@{run_cmd(['git', 'rev-parse', '--short', 'HEAD'], cwd=top, timeout=2.5)[1].strip() or 'detached'}"
    ahead, behind = 0, 0
    rc_ab, ab_out = run_cmd(["git", "rev-list", "--left-right", "--count", "HEAD...@{upstream}"], cwd=top, timeout=2.5)
    if rc_ab == 0 and len(ab_out.split()) == 2 and all(x.isdigit() for x in ab_out.split()):
        ahead, behind = int(ab_out.split()[0]), int(ab_out.split()[1])
    slug = parse_repo_slug(run_cmd(["git", "config", "--get", "remote.origin.url"], cwd=top, timeout=2.5)[1])
    with ThreadPoolExecutor(max_workers=3) as pool:
        f_c, f_w, f_g = pool.submit(collect_commits, top), pool.submit(collect_worktrees, top), pool.submit(collect_github, slug, top)
        commits, worktrees, (prs, issues, gh_src) = f_c.result(), f_w.result(), f_g.result()
    sys.stdout.write(json.dumps({
        "isRepo": True, "root": top, "repoName": os.path.basename(top.rstrip("/\\")) or top,
        "repoSlug": slug, "branch": branch, "ahead": ahead, "behind": behind,
        "commits": commits, "worktrees": worktrees, "prs": prs, "issues": issues, "ghSource": gh_src,
    }, ensure_ascii=False))


if __name__ == "__main__":
    main()

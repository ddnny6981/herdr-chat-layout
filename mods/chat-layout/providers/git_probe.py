#!/usr/bin/env python3
from __future__ import annotations

from concurrent.futures import ThreadPoolExecutor
import json
import os
import re
import shutil
import subprocess
import sys
import urllib.error
import urllib.request

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from git_manygit import scan_manygit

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


def parse_decor(raw_decor: str, show_remotes: bool = True) -> tuple[list[str], list[dict]]:
    s = (raw_decor or "").strip().strip("()")
    refs, items = [], []
    for tok in (p.strip() for p in s.split(",") if p.strip()):
        if tok.startswith("HEAD -> "):
            t = tok[8:].strip()
            kind = "branch" if t.startswith("refs/heads/") else "detached"
            name = t[11:] if t.startswith("refs/heads/") else (t[13:] if t.startswith("refs/remotes/") else t)
            items.append({"kind": kind, "name": name, "head": True})
            refs.append(f"HEAD → {name}")
        elif tok == "HEAD":
            items.append({"kind": "detached", "name": "HEAD", "head": True})
            refs.append("HEAD")
        elif tok.startswith("tag: "):
            rt = tok[5:].strip()
            name = rt[10:] if rt.startswith("refs/tags/") else rt
            items.append({"kind": "tag", "name": name, "head": False})
            refs.append(f"tag: {name}")
        elif tok.startswith("refs/heads/"):
            items.append({"kind": "branch", "name": tok[11:], "head": False})
            refs.append(tok[11:])
        elif tok.startswith("refs/remotes/"):
            name = tok[13:]
            if show_remotes and not name.endswith("/HEAD") and " -> " not in name:
                items.append({"kind": "remote", "name": name, "head": False})
                refs.append(name)
        elif not tok.startswith("refs/"):
            items.append({"kind": "branch", "name": tok, "head": False})
            refs.append(tok.replace("->", "→"))
    return refs[:4], items


def collect_commits(top: str, head_hash: str, scope: str = "all", remotes: str = "1", limit: int = 120) -> list[dict]:
    if not head_hash:
        return []
    show_rem = remotes != "0"
    revs = ["HEAD"] if scope == "current" else (["--branches", "--tags", "--remotes", "HEAD"] if show_rem else ["--branches", "--tags", "HEAD"])
    fmt = "%x1f%h%x1f%H%x1f%P%x1f%at%x1f%D%x1f%an%x1f%ad%x1f%s"
    rc, out = run_cmd(["git", "-c", "core.quotepath=false", "log", "--graph", *revs, "--decorate=full", "--date=short", "-n", str(limit), f"--pretty=format:{fmt}"], cwd=top, timeout=5.0)
    if rc != 0 or not out.strip():
        return []
    rows: list[dict] = []
    for line in out.splitlines():
        if "\x1f" not in line:
            g = prettify_graph(line.rstrip())
            if g.strip():
                rows.append({"graphOnly": True, "graph": g})
            continue
        parts = line.split("\x1f", 8)
        if len(parts) >= 9:
            full_h, raw_ts = parts[2].strip(), parts[4].strip()
            refs, ref_items = parse_decor(parts[5], show_rem)
            rows.append({
                "graphOnly": False, "graph": prettify_graph(parts[0]), "hash": parts[1].strip(), "fullHash": full_h,
                "parents": [p for p in parts[3].strip().split() if p],
                "time": int(raw_ts) if raw_ts.lstrip("-").isdigit() else 0,
                "head": bool(head_hash and full_h == head_hash) or any(it["head"] for it in ref_items),
                "refs": refs, "refItems": ref_items,
                "author": parts[6].strip(), "date": parts[7].strip(), "subject": parts[8].strip(),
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
            wp = cur.get("path")
            if wp:
                items.append({
                    "path": wp, "name": os.path.basename(wp.rstrip("/\\")) or wp, "head": cur.get("head", "")[:7],
                    "branch": cur.get("branch", ""), "bare": bool(cur.get("bare")), "detached": bool(cur.get("detached")),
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
        elif line in ("bare", "detached") or line.startswith(("locked", "prunable")):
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


def parse_json_list(raw: str) -> list[dict]:
    try:
        data = json.loads(raw) if raw.strip() else None
        return [it for it in data if isinstance(it, dict)] if isinstance(data, list) else []
    except ValueError:
        return []


def fetch_github_via_gh(slug: str, cwd: str | None) -> tuple[list[dict], list[dict], bool]:
    gh = find_gh_bin()
    if not gh:
        return [], [], False
    ra = ["-R", slug] if slug else []
    rc_p, out_p = run_cmd([gh, "pr", "list", *ra, "--state", "all", "--limit", "20", "--json", "number,title,state,isDraft,headRefName,baseRefName,author,updatedAt,url"], cwd=cwd, timeout=4.5)
    rc_i, out_i = run_cmd([gh, "issue", "list", *ra, "--state", "all", "--limit", "20", "--json", "number,title,state,labels,author,updatedAt,url"], cwd=cwd, timeout=4.5)
    if rc_p != 0 and rc_i != 0:
        return [], [], False
    prs = [{"number": it.get("number"), "title": str(it.get("title") or ""), "state": str(it.get("state") or "OPEN").upper(), "isDraft": bool(it.get("isDraft")), "headRef": str(it.get("headRefName") or ""), "baseRef": str(it.get("baseRefName") or ""), "author": str((it.get("author") or {}).get("login") or ""), "updatedAt": str(it.get("updatedAt") or "")[:10], "url": str(it.get("url") or "")} for it in (parse_json_list(out_p) if rc_p == 0 else [])]
    issues = [{"number": it.get("number"), "title": str(it.get("title") or ""), "state": str(it.get("state") or "OPEN").upper(), "labels": [str(lb.get("name")) for lb in (it.get("labels") or []) if isinstance(lb, dict) and lb.get("name")][:4], "author": str((it.get("author") or {}).get("login") or ""), "updatedAt": str(it.get("updatedAt") or "")[:10], "url": str(it.get("url") or "")} for it in (parse_json_list(out_i) if rc_i == 0 else [])]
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
        except (OSError, ValueError, urllib.error.URLError):
            return None

    raw_prs = get_json(f"https://api.github.com/repos/{slug}/pulls?state=all&per_page=15")
    raw_iss = get_json(f"https://api.github.com/repos/{slug}/issues?state=all&per_page=25")
    if raw_prs is None and raw_iss is None:
        return [], [], False
    prs = [{"number": p.get("number"), "title": str(p.get("title") or ""), "state": "MERGED" if p.get("merged_at") else str(p.get("state") or "open").upper(), "isDraft": bool(p.get("draft")), "headRef": str((p.get("head") or {}).get("ref") or ""), "baseRef": str((p.get("base") or {}).get("ref") or ""), "author": str((p.get("user") or {}).get("login") or ""), "updatedAt": str(p.get("updated_at") or "")[:10], "url": str(p.get("html_url") or "")} for p in (raw_prs or []) if isinstance(p, dict)]
    issues = [{"number": i.get("number"), "title": str(i.get("title") or ""), "state": str(i.get("state") or "open").upper(), "labels": [str(lb.get("name")) for lb in (i.get("labels") or []) if isinstance(lb, dict) and lb.get("name")][:4], "author": str((i.get("user") or {}).get("login") or ""), "updatedAt": str(i.get("updated_at") or "")[:10], "url": str(i.get("html_url") or "")} for i in (raw_iss or []) if isinstance(i, dict) and "pull_request" not in i][:20]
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
    return {"hash": parts[0].strip() if parts else clean[:7], "author": parts[1].strip() if len(parts) > 1 else "", "date": parts[2].strip() if len(parts) > 2 else "", "message": (parts[3].strip() if len(parts) > 3 else "")[:1200], "statLines": [ln.rstrip() for ln in stat.strip().splitlines()[:32] if ln.strip()]}


def parse_cli_args(argv: list[str]) -> tuple[str, str, str, str, str, int, int, bool]:
    pos, opts, i = [], {"scope": "", "remotes": "", "limit": "", "depth": "", "tags": ""}, 1
    while i < len(argv):
        a = argv[i]
        if a in ("--no-remotes", "--no-tags"):
            opts[a[5:]] = "0"
        elif a in ("--scope", "--remotes", "--limit", "--depth", "--tags", "-n") and i + 1 < len(argv):
            opts["limit" if a == "-n" else a[2:]] = argv[i + 1]
            i += 1
        elif a.startswith(("--scope=", "--remotes=", "--limit=", "--depth=", "--tags=")):
            k, v = a[2:].split("=", 1)
            opts[k] = v
        else:
            pos.append(a)
        i += 1
    arg1, rest = (pos[0] if pos else ""), pos[1:]
    if rest[:1] in (["gh"], ["commit"]):
        return arg1, rest[0], (rest[1] if len(rest) > 1 else ""), "all", "1", 120, 3, True
    rest = rest[1:] if rest[:1] == ["overview"] else rest
    raw_s, raw_r, raw_l = opts["scope"] or (rest[0] if rest else "all"), opts["remotes"] or (rest[1] if len(rest) > 1 else "1"), opts["limit"] or (rest[2] if len(rest) > 2 else "120")
    depth = max(1, min(5, int(opts["depth"]))) if str(opts["depth"]).lstrip("-").isdigit() else 3
    show_tags = str(opts["tags"]).lower() not in ("0", "false", "no") if opts["tags"] else True
    return arg1, "overview", "", ("current" if raw_s == "current" else "all"), ("0" if str(raw_r).lower() in ("0", "false", "no") else "1"), (max(1, min(500, int(raw_l))) if str(raw_l).isdigit() else 120), depth, show_tags


def collect_dirty_count(top: str) -> int:
    rc, out = run_cmd(["git", "status", "--porcelain=v1", "-unormal"], cwd=top, timeout=3.5)
    return sum(1 for ln in out.splitlines() if ln.strip()) if rc == 0 else 0


def main() -> None:
    raw_arg1, mode, sha, scope, remotes, limit, depth, show_tags = parse_cli_args(sys.argv)
    if mode == "gh":
        prs, issues, src = collect_github(raw_arg1, None)
        sys.stdout.write(json.dumps({"prs": prs, "issues": issues, "ghSource": src, "ghAvailable": src != "none"}, ensure_ascii=False))
        return
    arg1 = os.path.expanduser(raw_arg1) if raw_arg1 else ""
    if not arg1 or not os.path.isdir(arg1):
        sys.stdout.write(json.dumps({"isRepo": False}))
        return
    rc, top_out = run_cmd(["git", "rev-parse", "--show-toplevel"], cwd=arg1, timeout=3.0)
    top = top_out.strip()
    if rc != 0 or not top:
        sys.stdout.write(json.dumps({"isRepo": False, "subRepos": scan_manygit(arg1, depth, show_tags)}, ensure_ascii=False))
        return
    if mode == "commit":
        sys.stdout.write(json.dumps(inspect_commit(top, sha), ensure_ascii=False))
        return
    rc_h, head_out = run_cmd(["git", "rev-parse", "HEAD"], cwd=top, timeout=2.5)
    head_hash = head_out.strip() if rc_h == 0 else ""
    _, br_out = run_cmd(["git", "symbolic-ref", "--short", "HEAD"], cwd=top, timeout=2.5)
    branch = br_out.strip() or f"HEAD@{head_hash[:7] or 'detached'}"
    ahead, behind = 0, 0
    rc_ab, ab_out = run_cmd(["git", "rev-list", "--left-right", "--count", "HEAD...@{upstream}"], cwd=top, timeout=2.5)
    if rc_ab == 0 and len(ab_out.split()) == 2 and all(x.isdigit() for x in ab_out.split()):
        ahead, behind = int(ab_out.split()[0]), int(ab_out.split()[1])
    slug = parse_repo_slug(run_cmd(["git", "config", "--get", "remote.origin.url"], cwd=top, timeout=2.5)[1])
    with ThreadPoolExecutor(max_workers=4) as pool:
        f_c, f_d = pool.submit(collect_commits, top, head_hash, scope, remotes, limit), pool.submit(collect_dirty_count, top)
        f_w, f_g = pool.submit(collect_worktrees, top), pool.submit(collect_github, slug, top)
        commits, dirty_count, worktrees, (prs, issues, gh_src) = f_c.result(), f_d.result(), f_w.result(), f_g.result()
    sys.stdout.write(json.dumps({
        "isRepo": True, "root": top, "repoName": os.path.basename(top.rstrip("/\\")) or top,
        "repoSlug": slug, "branch": branch, "headHash": head_hash, "dirtyCount": dirty_count,
        "ahead": ahead, "behind": behind, "commits": commits, "worktrees": worktrees,
        "prs": prs, "issues": issues, "ghSource": gh_src, "ghAvailable": bool(find_gh_bin()) or gh_src != "none",
    }, ensure_ascii=False))


if __name__ == "__main__":
    main()

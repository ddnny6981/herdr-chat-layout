import json
import os
import subprocess
import sys

MAX_DIFF_BYTES = 65536


def _git(cwd, args):
    try:
        p = subprocess.run(
            ["git", "-c", "core.quotepath=false", *args],
            cwd=cwd,
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
            encoding="utf-8",
            errors="replace",
            timeout=6,
            check=False,
        )
        return p.returncode, p.stdout or ""
    except (OSError, subprocess.SubprocessError):
        return 1, ""


def _parse_numstat(out):
    stats = {}
    for line in out.splitlines():
        parts = line.split("\t")
        if len(parts) < 3:
            continue
        add_s, del_s, rel = parts[0], parts[1], parts[2]
        a = int(add_s) if add_s.isdigit() else 0
        d = int(del_s) if del_s.isdigit() else 0
        stats[rel] = (a, d)
    return stats


def _untracked_preview(root, rel_path):
    fp = os.path.join(root, rel_path)
    if not os.path.isfile(fp):
        return "", False
    try:
        with open(fp, "rb") as f:
            raw = f.read(MAX_DIFF_BYTES + 1)
    except OSError:
        return "", False
    truncated = len(raw) > MAX_DIFF_BYTES
    if truncated:
        raw = raw[:MAX_DIFF_BYTES]
    if b"\x00" in raw[:1024]:
        return f"Binary untracked file: {rel_path}", False
    text = raw.decode("utf-8", "replace")
    lines = text.splitlines()
    head = [f"diff --git a/{rel_path} b/{rel_path}", "new file mode 100644", f"+++ b/{rel_path}", f"@@ -0,0 +1,{len(lines)} @@"]
    body = [f"+{ln}" for ln in lines[:400]]
    if len(lines) > 400:
        truncated = True
    return "\n".join(head + body), truncated


def main():
    raw_cwd = sys.argv[1].strip() if len(sys.argv) > 1 else ""
    req_path = sys.argv[2].strip() if len(sys.argv) > 2 else ""
    cwd = os.path.expanduser(raw_cwd) if raw_cwd else os.getcwd()
    if not os.path.isdir(cwd):
        print(json.dumps({"isRepo": False, "root": "", "branch": "", "files": [], "selectedPath": "", "diffText": "", "truncated": False}))
        return
    rc, root_out = _git(cwd, ["rev-parse", "--show-toplevel"])
    root = root_out.strip()
    if rc != 0 or not root:
        print(json.dumps({"isRepo": False, "root": "", "branch": "", "files": [], "selectedPath": "", "diffText": "", "truncated": False}))
        return
    _, br_out = _git(root, ["branch", "--show-current"])
    branch = br_out.strip()
    _, st_out = _git(root, ["status", "--porcelain=v1", "-uall"])
    _, u_stat_out = _git(root, ["diff", "--numstat"])
    _, s_stat_out = _git(root, ["diff", "--cached", "--numstat"])
    u_stats = _parse_numstat(u_stat_out)
    s_stats = _parse_numstat(s_stat_out)

    files = []
    seen = set()
    for line in st_out.splitlines():
        if len(line) < 4:
            continue
        x, y = line[0], line[1]
        rel = line[3:].strip()
        if " -> " in rel:
            rel = rel.split(" -> ", 1)[1].strip()
        if rel.startswith('"') and rel.endswith('"') and len(rel) >= 2:
            rel = rel[1:-1]
        if not rel or rel in seen:
            continue
        seen.add(rel)
        staged = x not in (" ", "?")
        status = "??" if (x == "?" and y == "?") else (x if x != " " else y)
        ua, ud = u_stats.get(rel, (0, 0))
        sa, sd = s_stats.get(rel, (0, 0))
        files.append({
            "path": rel,
            "status": status,
            "staged": staged,
            "additions": ua + sa,
            "deletions": ud + sd,
        })
        if len(files) >= 120:
            break

    selected = req_path if req_path and any(f["path"] == req_path for f in files) else (files[0]["path"] if files else "")
    diff_text = ""
    truncated = False
    if selected:
        meta = next((f for f in files if f["path"] == selected), None)
        if meta and meta["status"] == "??":
            diff_text, truncated = _untracked_preview(root, selected)
        else:
            rc_h, h_out = _git(root, ["diff", "HEAD", "--", selected])
            if rc_h != 0:
                _, u_out = _git(root, ["diff", "--", selected])
                _, s_out = _git(root, ["diff", "--cached", "--", selected])
                h_out = (s_out + ("\n" if s_out and u_out else "") + u_out).strip()
            if len(h_out.encode("utf-8", "replace")) > MAX_DIFF_BYTES:
                diff_text = h_out[:MAX_DIFF_BYTES]
                truncated = True
            else:
                diff_text = h_out

    print(json.dumps({
        "isRepo": True,
        "root": root,
        "branch": branch,
        "files": files,
        "selectedPath": selected,
        "diffText": diff_text,
        "truncated": truncated,
    }))


if __name__ == "__main__":
    main()

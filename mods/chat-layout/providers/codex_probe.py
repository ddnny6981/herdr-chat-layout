import glob
import json
import os
import sys
import time

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from codex_transcript import CDX_IMG_EXTS, codex_fmt_dur, reduce_codex_rollout

IO_ERR = (OSError, ValueError, TypeError, KeyError)


def read_json(p):
    try:
        with open(p, "r", encoding="utf-8", errors="replace") as f:
            v = json.load(f)
        return v if isinstance(v, dict) else None
    except IO_ERR:
        return None


def real(p):
    try:
        return os.path.normcase(os.path.realpath(p)) if p else ""
    except OSError:
        return ""


def find_rollout(codex_home, cwd_norm, created_s=0.0, home_norm="", space_hint=""):
    pattern = os.path.join(codex_home, "sessions", "*", "*", "*", "rollout-*.jsonl")
    files = sorted(glob.glob(pattern), key=lambda p: os.path.getmtime(p), reverse=True)[:40]
    fallback_hit = None
    for fp in files:
        if created_s > 0:
            try:
                if os.path.getmtime(fp) < (created_s - 30.0):
                    continue
            except OSError:
                continue
        try:
            meta, fallback_cwd = {}, ""
            with open(fp, "r", encoding="utf-8", errors="replace") as f:
                for _ in range(12):
                    line = f.readline()
                    if not line:
                        break
                    obj = json.loads(line)
                    if not isinstance(obj, dict):
                        continue
                    pl = obj.get("payload") if isinstance(obj.get("payload"), dict) else {}
                    if obj.get("type") == "session_meta" and not meta:
                        meta = pl
                    elif obj.get("type") == "turn_context" and pl.get("cwd") and not fallback_cwd:
                        fallback_cwd = str(pl["cwd"])
                    if meta and (meta.get("cwd") or fallback_cwd):
                        break
            if meta:
                cand_cwd = str(meta.get("cwd") or fallback_cwd or "")
                if not cwd_norm or real(cand_cwd) == cwd_norm:
                    return fp, meta, cand_cwd
                if home_norm and cwd_norm == home_norm:
                    if space_hint and os.path.basename(cand_cwd.rstrip("\\/")).lower() == space_hint:
                        return fp, meta, cand_cwd
                    if not space_hint and fallback_hit is None:
                        fallback_hit = (fp, meta, cand_cwd)
        except IO_ERR:
            continue
    return fallback_hit or ("", {}, "")


def collect_codex_artifacts(cwd_arg, art_paths):
    artifacts, seen = [], set()
    for ap in reversed(art_paths[-12:]):
        fp = ap if os.path.isabs(ap) else (os.path.join(cwd_arg, ap) if cwd_arg else ap)
        if fp and fp not in seen and os.path.isfile(fp):
            low = os.path.basename(fp).lower()
            kind = "image" if low.endswith(CDX_IMG_EXTS) else ("markdown" if low.endswith((".md", ".txt", ".json")) else "file")
            seen.add(fp)
            try:
                st = os.stat(fp)
                artifacts.append({"name": os.path.basename(fp), "path": fp, "kind": kind, "size": int(st.st_size), "mtime": float(st.st_mtime), "source": "rollout"})
            except OSError:
                continue
    artifacts.sort(key=lambda x: x["mtime"], reverse=True)
    return artifacts[:40]


def main():
    cwd_arg = sys.argv[1] if len(sys.argv) > 1 else ""
    try:
        created_s = float(sys.argv[4]) / 1000.0 if len(sys.argv) > 4 and sys.argv[4].strip() else 0.0
    except ValueError:
        created_s = 0.0
    space_hint = (sys.argv[5] if len(sys.argv) > 5 else "").strip().lower()
    home = os.path.expanduser("~")
    codex_home = os.environ.get("CODEX_HOME", "").strip() or os.path.join(home, ".codex")
    now = time.time()
    fp, meta, res_cwd = find_rollout(codex_home, real(cwd_arg), created_s, real(home), space_hint)
    if not fp:
        print("null")
        return
    eff_cwd = res_cwd or cwd_arg
    res = reduce_codex_rollout(fp, now, meta)
    quotas = res["quotas"]
    if not quotas:
        cache = read_json(os.path.join(home, ".gemini", "antigravity-cli", "cache", "codex-rate-limits.json")) or {}
        rl = cache.get("rate_limits") if isinstance(cache.get("rate_limits"), dict) else cache
        for wk in ("primary", "secondary"):
            w = rl.get(wk) if isinstance(rl, dict) else None
            if isinstance(w, dict) and isinstance(w.get("window_minutes"), (int, float)) and w["window_minutes"] >= 7200 and isinstance(w.get("used_percent"), (int, float)):
                ra = w.get("resets_at")
                quotas.append({"label": "codex 7d", "pct": max(0, min(100, int(round(100 - float(w["used_percent"]))))), "reset": codex_fmt_dur(float(ra) - now) if isinstance(ra, (int, float)) and float(ra) > now else ""})
    todos = res["todos"]
    print(json.dumps({
        "provider": "codex",
        "resolvedCwd": eff_cwd,
        "convId": str(meta.get("session_id") or meta.get("id") or os.path.basename(fp)),
        "convSource": "codex_rollout",
        "model": res["model"] or str(meta.get("model") or "codex"),
        "agentState": "",
        "cycleMode": res["cycle_mode"],
        "approvalPolicy": res["approval_policy"],
        "ctxPct": res["ctx_pct"],
        "quotas": quotas,
        "keywords": [],
        "ulwArmed": False,
        "mem": None,
        "goal": None,
        "plan": None,
        "dags": [],
        "todos": todos,
        "todoDone": sum(1 for x in todos if x.get("status") == "done"),
        "todoTotal": len(todos),
        "hcLanes": [],
        "recentSubagents": res["subagents"],
        "turns": res["turns"],
        "artifacts": collect_codex_artifacts(eff_cwd, res["art_paths"]),
        "pendingPrompt": res["pending_prompt"],
        "swarm": None,
    }))


if __name__ == "__main__":
    main()

import glob
import json
import os
import sys
import time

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


def fmt_dur(sec):
    s = int(max(0, float(sec)))
    if s >= 86400:
        return f"{s // 86400}d{(s % 86400) // 3600}h"
    if s >= 3600:
        return f"{s // 3600}h{(s % 3600) // 60}m"
    return f"{max(1, (s + 59) // 60)}m"


def find_rollout(codex_home, cwd_norm, created_s=0.0):
    pattern = os.path.join(codex_home, "sessions", "*", "*", "*", "rollout-*.jsonl")
    files = sorted(glob.glob(pattern), key=lambda p: os.path.getmtime(p), reverse=True)[:40]
    for fp in files:
        if created_s > 0:
            try:
                if os.path.getmtime(fp) < (created_s - 30.0):
                    continue
            except OSError:
                continue
        try:
            with open(fp, "r", encoding="utf-8", errors="replace") as f:
                first = f.readline()
            meta = json.loads(first)
            if meta.get("type") == "session_meta":
                if not cwd_norm or real((meta.get("payload") or {}).get("cwd")) == cwd_norm:
                    return fp, meta.get("payload") or {}
        except IO_ERR:
            continue
    return "", {}


def parse_content_blocks(blocks):
    texts, media = [], []
    if isinstance(blocks, str):
        return blocks.strip(), []
    for b in (blocks if isinstance(blocks, list) else []):
        if not isinstance(b, dict):
            continue
        bt = b.get("type")
        if bt in ("input_text", "output_text", "text") and isinstance(b.get("text"), str):
            texts.append(b["text"])
        elif bt in ("input_image", "image"):
            url = str(b.get("image_url") or b.get("url") or b.get("path") or "").strip()
            if url and not url.startswith("data:"):
                media.append({"uri": url, "mime": "image/png"})
    return "\n".join(texts).strip(), media


def summarize_call(name, raw_args):
    if isinstance(raw_args, str):
        try:
            raw_args = json.loads(raw_args)
        except ValueError:
            return raw_args[:72]
    if not isinstance(raw_args, dict):
        return ""
    for k in ("cmd", "command", "path", "file_path", "query", "pattern"):
        v = raw_args.get(k)
        if isinstance(v, str) and v.strip():
            return v.strip()[:72]
    return ""


def parse_rollout(fp, now):
    turns, cur_asst, model_name, ctx_pct, quotas = [], None, "", None, []
    try:
        with open(fp, "r", encoding="utf-8", errors="replace") as f:
            lines = f.read().splitlines()[-600:]
    except OSError:
        return turns, model_name, ctx_pct, quotas

    def flush():
        nonlocal cur_asst
        if cur_asst and (cur_asst["text"] or cur_asst["work"] or cur_asst["media"]):
            turns.append(cur_asst)
        cur_asst = None

    for raw in lines:
        if not raw.strip().startswith("{"):
            continue
        try:
            obj = json.loads(raw)
        except ValueError:
            continue
        t, p = obj.get("type"), obj.get("payload") if isinstance(obj.get("payload"), dict) else {}
        ts = str(obj.get("timestamp") or "")
        if t == "turn_context" and p.get("model"):
            model_name = str(p["model"])
        elif t == "event_msg" and p.get("type") == "token_count":
            info = p.get("info") if isinstance(p.get("info"), dict) else {}
            usage = info.get("last_token_usage") if isinstance(info.get("last_token_usage"), dict) else {}
            win = info.get("model_context_window")
            tot = usage.get("total_tokens")
            if isinstance(win, (int, float)) and win > 0 and isinstance(tot, (int, float)):
                ctx_pct = round(min(100.0, float(tot) * 100.0 / float(win)), 1)
            rl = p.get("rate_limits") if isinstance(p.get("rate_limits"), dict) else {}
            parsed_q = []
            for wk in ("primary", "secondary"):
                w = rl.get(wk)
                if isinstance(w, dict) and isinstance(w.get("used_percent"), (int, float)):
                    wm = float(w.get("window_minutes") or 0)
                    lbl = "codex 5h" if wm <= 360 else ("codex 7d" if wm >= 7200 else f"codex {int(wm // 60)}h")
                    ra = w.get("resets_at")
                    rst = fmt_dur(float(ra) - now) if isinstance(ra, (int, float)) and float(ra) > now else ""
                    parsed_q.append({"label": lbl, "pct": max(0, min(100, int(round(100.0 - float(w["used_percent"]))))), "reset": rst})
            if parsed_q:
                quotas = parsed_q
        elif t == "response_item":
            rt = p.get("type")
            if rt == "message":
                role = p.get("role")
                txt, media = parse_content_blocks(p.get("content"))
                if role == "user" and (txt or media):
                    flush()
                    turns.append({"role": "user", "text": txt, "at": ts, "work": [], "media": media})
                elif role == "assistant" and (txt or media):
                    if cur_asst is None:
                        cur_asst = {"role": "agent", "text": "", "model": model_name, "at": ts, "work": [], "media": []}
                    cur_asst["text"] = f"{cur_asst['text']}\n\n{txt}".strip() if cur_asst["text"] else txt
                    cur_asst["at"] = ts or cur_asst["at"]
                    cur_asst["media"].extend(media)
            elif rt in ("function_call", "custom_tool_call"):
                if cur_asst is None:
                    cur_asst = {"role": "agent", "text": "", "model": model_name, "at": ts, "work": [], "media": []}
                nm = str(p.get("name") or "tool")
                cur_asst["work"].append({"name": nm, "summary": summarize_call(nm, p.get("arguments") or p.get("input")), "status": "done"})
    flush()
    return turns[-12:], model_name, ctx_pct, quotas


def main():
    cwd_arg = sys.argv[1] if len(sys.argv) > 1 else ""
    try:
        created_s = float(sys.argv[4]) / 1000.0 if len(sys.argv) > 4 and sys.argv[4].strip() else 0.0
    except ValueError:
        created_s = 0.0
    home = os.path.expanduser("~")
    codex_home = os.environ.get("CODEX_HOME", "").strip() or os.path.join(home, ".codex")
    now = time.time()
    fp, meta = find_rollout(codex_home, real(cwd_arg), created_s)
    if not fp:
        print("null")
        return
    turns, model_name, ctx_pct, quotas = parse_rollout(fp, now)
    if not quotas:
        cache = read_json(os.path.join(home, ".gemini", "antigravity-cli", "cache", "codex-rate-limits.json")) or {}
        rl = cache.get("rate_limits") if isinstance(cache.get("rate_limits"), dict) else cache
        for wk in ("primary", "secondary"):
            w = rl.get(wk) if isinstance(rl, dict) else None
            if isinstance(w, dict) and isinstance(w.get("window_minutes"), (int, float)) and w["window_minutes"] >= 7200 and isinstance(w.get("used_percent"), (int, float)):
                ra = w.get("resets_at")
                quotas.append({"label": "codex 7d", "pct": max(0, min(100, int(round(100 - float(w["used_percent"]))))), "reset": fmt_dur(float(ra) - now) if isinstance(ra, (int, float)) and float(ra) > now else ""})
    print(json.dumps({
        "provider": "codex",
        "convId": str(meta.get("id") or os.path.basename(fp)),
        "convSource": "codex_rollout",
        "model": model_name or str(meta.get("model") or "codex"),
        "agentState": "",
        "cycleMode": "",
        "ctxPct": ctx_pct,
        "quotas": quotas,
        "keywords": [],
        "ulwArmed": False,
        "mem": None,
        "goal": None,
        "plan": None,
        "dags": [],
        "todos": [],
        "todoDone": 0,
        "todoTotal": 0,
        "hcLanes": [],
        "recentSubagents": [],
        "turns": turns,
        "artifacts": [],
    }, ensure_ascii=False))


if __name__ == "__main__":
    main()

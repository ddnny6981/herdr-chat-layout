import glob
import json
import os
import re
import sys

INBOUND_RE = re.compile(
    r"^([A-Za-z0-9_-]+):\s+INBOUND\s+(dm|mention|thread)\s+(\S+)\s+(\S+)\s+(\S+)\s+(\S+)\s+(.*)$"
)
HEREDOC_RE = re.compile(
    r"<<-?\s*['\"]?([A-Za-z_][A-Za-z0-9_]*)['\"]?[^\n]*\n(.*?)\n\1(?:\s|$)",
    re.S,
)
WRAPPER_HINT_RE = re.compile(r"(?:^|\n)\s*(?:set\s+-[a-z]+|IFS=\s*read\b|dori\s+send\b|bash\s+-s)", re.M)
DORI_SEND_RE = re.compile(r"dori\s+send\b")


def tail_lines(path, max_lines):
    fp = os.path.expanduser(path)
    if not os.path.isfile(fp):
        return []
    try:
        with open(fp, "r", encoding="utf-8", errors="replace") as f:
            return [line.rstrip("\r\n") for line in f.readlines()[-max_lines:]]
    except OSError:
        return []


def read_tail_bytes(path, max_bytes):
    try:
        sz = os.path.getsize(path)
        with open(path, "rb") as f:
            if sz > max_bytes:
                f.seek(sz - max_bytes)
                f.readline()
            return f.read().splitlines()
    except OSError:
        return []


def find_lead_transcript():
    pattern = os.path.expanduser("~/.dori/state/*lead-agy*.json")
    candidates = sorted(glob.glob(pattern), key=lambda p: os.path.getmtime(p) if os.path.isfile(p) else 0, reverse=True)
    for cfg in candidates:
        try:
            with open(cfg, "r", encoding="utf-8", errors="replace") as f:
                data = json.load(f)
            conv_id = str(data.get("conversationId") or "").strip()
            if not conv_id:
                continue
            logs = os.path.expanduser(f"~/.gemini/antigravity-cli/brain/{conv_id}/.system_generated/logs")
            tp = os.path.join(logs, "transcript.jsonl")
            if os.path.isfile(tp):
                return tp, os.path.join(logs, "transcript_full.jsonl")
        except (OSError, ValueError):
            continue
    return "", ""


def unquote_text(raw):
    s = str(raw or "").strip()
    if s.startswith('"'):
        try:
            val = json.loads(s)
            if isinstance(val, str):
                return val.strip()
        except ValueError:
            pass
    if len(s) >= 2 and s[0] == "'" and s[-1] == "'":
        return s[1:-1].replace("'\\''", "'").strip()
    return s


def decode_cmd_arg(raw):
    if not isinstance(raw, str):
        return ""
    s = raw.strip()
    if s.startswith('"') and s.endswith('"'):
        try:
            decoded = json.loads(s)
            if isinstance(decoded, str):
                return decoded
        except ValueError:
            pass
    return s


def extract_dori_send_body(raw_cmd):
    cmd = decode_cmd_arg(raw_cmd)
    if not cmd or "mcp-reply" in cmd or "dori send " not in cmd:
        return ""
    heredocs = []
    for m in HEREDOC_RE.finditer(cmd):
        body = m.group(2).strip()
        if not body:
            continue
        if DORI_SEND_RE.search(body) and HEREDOC_RE.search(body):
            for im in HEREDOC_RE.finditer(body):
                inner = im.group(2).strip()
                if inner:
                    heredocs.append(inner)
        elif not WRAPPER_HINT_RE.search(body) or len(body) > 40:
            heredocs.append(body)
    if heredocs:
        non_wrap = [h for h in heredocs if not re.match(r"^(?:set\s+-|if\s+\[|for\s+)", h)]
        return (non_wrap[-1] if non_wrap else heredocs[-1]).strip()

    m_sq = re.search(r"--text(?:=|\s+)'((?:[^']|'\\''|'')*)'", cmd, re.S)
    if m_sq:
        val = m_sq.group(1).replace("'\\''", "'").strip()
        if val and not val.startswith("$"):
            return val
    m_dq = re.search(r'--text(?:=|\s+)"((?:\\.|[^"\\])*)"', cmd, re.S)
    if m_dq:
        val = m_dq.group(1).replace('\\"', '"').replace("\\n", "\n").strip()
        if val and not val.startswith("$"):
            return val
    return ""


def parse_inbound_events(content, at):
    if not isinstance(content, str) or "Events:" not in content:
        return []
    block = content.split("Events:", 1)[1].split("</USER_REQUEST>", 1)[0]
    merged = []
    index_by_key = {}
    for line in block.splitlines():
        m = INBOUND_RE.match(line.strip())
        if not m:
            continue
        source, kind, channel, thread_ts, msg_ts, sender, raw_text = m.groups()
        if source == "gemini-mcp":
            continue
        text = unquote_text(raw_text)
        if not text:
            continue
        thread = msg_ts if thread_ts == "-" else thread_ts
        key = (source, channel, thread)
        if key in index_by_key:
            prev = merged[index_by_key[key]]
            prev["text"] = f"{prev['text']}\n{text}"
        else:
            index_by_key[key] = len(merged)
            merged.append({
                "role": "user",
                "source": source,
                "sourceKind": kind,
                "channel": channel,
                "thread": thread,
                "sender": sender,
                "text": text,
                "at": at,
                "external": True,
            })
    return merged


def parse_external_turns(tp, tp_full, bot_label):
    if not tp or not os.path.isfile(tp):
        return []
    records, need_full = [], set()
    for raw in read_tail_bytes(tp, 2097152):
        s = raw.strip()
        if not s.startswith(b"{"):
            continue
        try:
            obj = json.loads(s.decode("utf-8", "replace"))
        except (ValueError, UnicodeDecodeError):
            continue
        if not isinstance(obj, dict):
            continue
        si = obj.get("step_index")
        if isinstance(si, int) and records and isinstance(records[-1].get("step_index"), int) and si <= records[-1]["step_index"]:
            while records and isinstance(records[-1].get("step_index"), int) and records[-1]["step_index"] >= si:
                if records[-1].get("step_index") == si and records[-1] == obj:
                    obj = None
                    break
                records.pop()
            if obj is None:
                continue
        records.append(obj)
        tf = obj.get("truncated_fields") or []
        if ("content" in tf or "tool_calls" in tf) and isinstance(si, int):
            need_full.add(si)

    full_map, full_tc_map = {}, {}
    if need_full and tp_full and os.path.isfile(tp_full):
        for raw in read_tail_bytes(tp_full, 4194304):
            try:
                fobj = json.loads(raw.decode("utf-8", "replace"))
            except (ValueError, UnicodeDecodeError):
                continue
            si = fobj.get("step_index") if isinstance(fobj, dict) else None
            if si not in need_full:
                continue
            if isinstance(fobj.get("content"), str):
                full_map[si] = fobj["content"]
            if isinstance(fobj.get("tool_calls"), list):
                full_tc_map[si] = fobj["tool_calls"]

    turns = []
    active_ext = []
    last_send_body = ""
    last_send_at = ""
    last_planner_text = ""
    last_planner_at = ""

    def flush_reply():
        nonlocal active_ext, last_send_body, last_send_at, last_planner_text, last_planner_at
        if active_ext:
            body = last_send_body or last_planner_text
            at = last_send_at if last_send_body else last_planner_at
            if body:
                ref = active_ext[0]
                turns.append({
                    "role": "agent",
                    "source": ref["source"],
                    "sourceKind": ref["sourceKind"],
                    "channel": ref["channel"],
                    "thread": ref["thread"],
                    "sender": bot_label,
                    "text": body,
                    "at": at,
                    "external": True,
                })
        active_ext = []
        last_send_body = ""
        last_send_at = ""
        last_planner_text = ""
        last_planner_at = ""

    for obj in records:
        typ, si = obj.get("type"), obj.get("step_index")
        at = str(obj.get("created_at") or "")
        if typ == "USER_INPUT":
            flush_reply()
            raw_c = full_map.get(si) if (isinstance(si, int) and si in full_map) else obj.get("content")
            ext_items = parse_inbound_events(raw_c, at)
            if ext_items:
                turns.extend(ext_items)
                active_ext = ext_items
        elif typ == "PLANNER_RESPONSE" and active_ext:
            raw_c = full_map.get(si) if (isinstance(si, int) and si in full_map) else obj.get("content")
            if isinstance(raw_c, str) and raw_c.strip():
                last_planner_text = raw_c.strip()
                last_planner_at = at
            tcs = full_tc_map.get(si) if (isinstance(si, int) and si in full_tc_map) else (obj.get("tool_calls") or [])
            for tc in tcs:
                if not isinstance(tc, dict) or tc.get("name") != "run_command":
                    continue
                args = tc.get("args") if isinstance(tc.get("args"), dict) else {}
                sent = extract_dori_send_body(args.get("CommandLine") or "")
                if sent:
                    last_send_body = sent
                    last_send_at = at
    flush_reply()
    return turns[-30:]


def main():
    inbox = sys.argv[1] if len(sys.argv) > 1 else "~/.dori/state/gemini-mcp-inbound.jsonl"
    outbox = sys.argv[2] if len(sys.argv) > 2 else "~/.dori/state/gemini-mcp-outbox.jsonl"
    bot_label = sys.argv[3] if len(sys.argv) > 3 and sys.argv[3].strip() else "Dori"
    tp, tp_full = find_lead_transcript()
    external = parse_external_turns(tp, tp_full, bot_label)
    if "enrich_external_turns" in globals():
        external = globals()["enrich_external_turns"](external)
    agent_room = globals()["load_agent_room_state"]() if "load_agent_room_state" in globals() else {"hasConfig": False, "paused": False, "maxHops": 4, "agents": [], "rooms": [], "messages": []}
    hc_state = globals()["load_dori_hc_state"]() if "load_dori_hc_state" in globals() else {"roles": [], "lanes": [], "counts": {"totalLanes": 0, "openLanes": 0, "closedLanes": 0}}
    sys.stdout.write(json.dumps({"inbound": tail_lines(inbox, 60), "outbox": tail_lines(outbox, 80), "external": external, "agentRoom": agent_room, "hc": hc_state}, ensure_ascii=False))


if __name__ == "__main__":
    main()

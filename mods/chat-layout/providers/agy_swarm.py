import json
import os


def _read_swarm_json(p):
    try:
        with open(p, "r", encoding="utf-8", errors="replace") as f:
            v = json.load(f)
        return v if isinstance(v, dict) else None
    except (OSError, ValueError, TypeError):
        return None


def _read_board_tail(p, max_bytes=65536, limit=6):
    if not os.path.isfile(p):
        return []
    try:
        sz = os.path.getsize(p)
        with open(p, "rb") as f:
            if sz > max_bytes:
                f.seek(sz - max_bytes)
                f.readline()
            lines = f.read().splitlines()
    except OSError:
        return []
    out = []
    for raw in lines[-limit * 2:]:
        s = raw.strip()
        if not s.startswith(b"{"):
            continue
        try:
            obj = json.loads(s.decode("utf-8", "replace"))
        except (ValueError, UnicodeDecodeError):
            continue
        if not isinstance(obj, dict):
            continue
        txt = str(obj.get("text") or "").replace("\n", " ").strip()
        if not txt:
            continue
        out.append({
            "seq": obj.get("seq") if isinstance(obj.get("seq"), int) else 0,
            "agent": str(obj.get("agent") or "worker"),
            "preview": txt[:180],
        })
    return out[-limit:]


def collect_swarm(brain_dir):
    if not brain_dir:
        return None
    sdir = os.path.join(brain_dir, ".system_generated", "swarm")
    if not os.path.isdir(sdir):
        return None
    meta = _read_swarm_json(os.path.join(sdir, "swarm.json")) or {}
    plan = _read_swarm_json(os.path.join(sdir, "plan.json")) or {}
    mem_doc = _read_swarm_json(os.path.join(sdir, "members.json")) or {}
    if not (meta or plan or mem_doc):
        return None

    goal_raw = plan.get("goal") if isinstance(plan.get("goal"), dict) else {}
    title = str(mem_doc.get("title") or goal_raw.get("title") or "Swarm").strip()
    goal = {
        "title": str(goal_raw.get("title") or title).strip()[:160],
        "line": str(goal_raw.get("line") or "").strip()[:240],
    }
    tasks_map = plan.get("tasks") if isinstance(plan.get("tasks"), dict) else {}
    threads = []
    for th in (plan.get("threads") if isinstance(plan.get("threads"), list) else [])[:8]:
        if not isinstance(th, dict):
            continue
        t_list = [str(x) for x in (th.get("tasks") if isinstance(th.get("tasks"), list) else []) if x]
        threads.append({
            "id": str(th.get("id") or ""),
            "title": str(th.get("title") or th.get("id") or "Thread")[:120],
            "goal": str(th.get("goal") or "")[:200],
            "tasks": t_list[:12],
        })

    order = {"working": 0, "waiting": 1, "stopped": 2, "killed": 3}
    counts = {"total": 0, "live": 0, "working": 0, "waiting": 0, "stopped": 0, "killed": 0}
    members = []
    raw_members = mem_doc.get("members") if isinstance(mem_doc.get("members"), dict) else {}
    for name, info in raw_members.items():
        if not isinstance(info, dict):
            continue
        killed = bool(info.get("killed")) or str(info.get("phase") or "").upper() == "KILLED"
        phase = "killed" if killed else str(info.get("phase") or info.get("wake_mode") or "waiting").strip().lower()
        if phase not in ("working", "waiting", "stopped", "killed"):
            phase = "working" if phase == "running" else "waiting"
        counts["total"] += 1
        if killed:
            counts["killed"] += 1
        else:
            counts["live"] += 1
            counts[phase] = counts.get(phase, 0) + 1
        members.append({
            "name": str(name),
            "role": str(info.get("role") or "worker"),
            "phase": phase,
            "model": str(info.get("model") or info.get("applied_model") or ""),
            "workspaceMode": str(info.get("workspace_mode") or "inherit"),
            "killed": killed,
            "task": str(tasks_map.get(name) or "")[:140],
            "lastReadSeq": info.get("last_read_seq") if isinstance(info.get("last_read_seq"), int) else 0,
        })

    members.sort(key=lambda m: (order.get(m["phase"], 4), m["name"]))
    live_members = [m for m in members if not m["killed"]][:24]
    recent_board = _read_board_tail(os.path.join(sdir, "board.jsonl"), 65536, 6)
    return {
        "swarmId": str(meta.get("swarm_id") or ""),
        "title": title[:160],
        "goal": goal,
        "threads": threads,
        "counts": counts,
        "members": live_members,
        "recentBoard": recent_board,
    }

import hashlib
import json
import os
import re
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


def read_text(p):
    try:
        with open(p, "r", encoding="utf-8", errors="replace") as f:
            return f.read()
    except OSError:
        return ""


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


def omo_state_dir(cwd, home):
    in_proj = os.path.join(cwd, ".omo", "senpi-task") if cwd else ""
    if in_proj and os.path.isdir(in_proj):
        try:
            if os.listdir(in_proj):
                return in_proj
        except OSError:
            pass
    agent_dir = next((os.environ.get(k, "").strip() for k in ("OMO_CODING_AGENT_DIR", "SENPI_CODING_AGENT_DIR", "PI_CODING_AGENT_DIR") if os.environ.get(k, "").strip()), "")
    if not agent_dir:
        agent_dir = os.path.join(home, ".omo", "agent")
    rp = os.path.realpath(cwd) if cwd else os.getcwd()
    h = hashlib.sha256(rp.encode("utf-8", "replace")).hexdigest()[:12]
    nm = re.sub(r"[^\w.-]+", "_", os.path.basename(rp)) or "root"
    return os.path.join(agent_dir, "projects", f"{nm}-{h}", "senpi-task")


def find_root(cwd):
    cur = os.path.abspath(cwd) if cwd and os.path.isdir(cwd) else ""
    for _ in range(8):
        if not cur:
            break
        if os.path.isdir(os.path.join(cur, ".omo")) or os.path.exists(os.path.join(cur, ".git")):
            return cur
        if os.path.dirname(cur) == cur:
            break
        cur = os.path.dirname(cur)
    return os.path.abspath(cwd) if cwd and os.path.isdir(cwd) else ""


def load_latest_goal(root):
    lroot = os.path.join(root, ".omo", "ulw-loop")
    if not os.path.isdir(lroot):
        return None, []
    cands = []
    try:
        for dn in os.listdir(lroot):
            gp = os.path.join(lroot, dn, "goals.json")
            if os.path.isfile(gp):
                cands.append((os.path.getmtime(gp), gp))
    except OSError:
        return None, []
    if not cands:
        return None, []
    cands.sort(reverse=True)
    doc = read_json(cands[0][1]) or {}
    goals = doc.get("goals") if isinstance(doc.get("goals"), list) else []
    todos = [{"title": str(g.get("title") or g.get("id") or ""), "status": "done" if g.get("status") == "complete" else str(g.get("status") or "pending")}
             for g in goals if isinstance(g, dict) and (g.get("title") or g.get("id"))]
    done = sum(1 for g in goals if isinstance(g, dict) and g.get("status") == "complete")
    act = next((g for g in goals if isinstance(g, dict) and g.get("status") != "complete"), goals[0] if goals else None)
    goal = {"id": str(act.get("id") or "G001"), "title": str(act.get("title") or ""), "done": done, "total": len(goals)} if act and goals else None
    return goal, todos


def load_plan(root):
    b = read_json(os.path.join(root, ".omo", "boulder.json")) or {}
    if not b:
        return None
    works = b.get("works") if isinstance(b.get("works"), dict) else {}
    aid = b.get("active_work_id") or b.get("activeWorkId")
    ent = works.get(aid) if (aid and isinstance(works.get(aid), dict)) else b
    ap = str(ent.get("active_plan") or ent.get("activePlan") or ent.get("plan_path") or "")
    if not ap:
        return None
    fp = ap if os.path.isabs(ap) else os.path.join(root, ap)
    txt = read_text(fp)
    c, u = len(re.findall(r"^\s*[-*]\s+\[[xX]\]\s+", txt, re.M)), len(re.findall(r"^\s*[-*]\s+\[\s\]\s+", txt, re.M))
    return {"name": str(ent.get("plan_name") or os.path.basename(ap)), "done": c, "total": c + u, "path": fp} if (c + u) > 0 else None


def load_dags(root):
    rdir = os.path.join(root, ".omo", "dags", "runs")
    if not os.path.isdir(rdir):
        return []
    out = []
    try:
        for fn in sorted(os.listdir(rdir)):
            if not fn.endswith(".json"):
                continue
            doc = read_json(os.path.join(rdir, fn))
            if not doc or str(doc.get("status") or "").lower() in ("completed", "cancelled", "canceled"):
                continue
            nodes = doc.get("nodes") if isinstance(doc.get("nodes"), dict) else {}
            if nodes:
                done = sum(1 for v in nodes.values() if isinstance(v, dict) and v.get("status") == "completed")
                out.append({"name": str(doc.get("name") or fn[:-5]), "status": str(doc.get("status") or "running"), "done": done, "total": len(nodes)})
    except OSError:
        return []
    return out


def main():
    cwd_arg = sys.argv[1] if len(sys.argv) > 1 else ""
    home = os.path.expanduser("~")
    root = find_root(cwd_arg)
    if not root:
        print("null")
        return
    now = time.time()
    goal, todos = load_latest_goal(root)
    plan = load_plan(root)
    dags = load_dags(root)
    mem = None
    mem_dir = os.path.join(os.environ.get("OMO_MEMORY_HOME", "").strip() or os.path.join(home, ".omo", "memory"), "agents")
    if os.path.isdir(mem_dir):
        slug = re.sub(r"[^a-z0-9]+", "-", (os.path.basename(root) or "agent").lower()).strip("-")[:40] or "agent"
        aid = f"{slug}-{hashlib.sha256(root.encode('utf-8', 'replace')).hexdigest()[:8]}"
        gdir = os.path.join(mem_dir, aid, "repo", ".git")
        if os.path.isdir(gdir):
            mem = {"name": slug, "age": fmt_dur(now - os.path.getmtime(gdir)), "kibitz": 0}
    artifacts = []
    if plan and os.path.isfile(plan["path"]):
        st = os.stat(plan["path"])
        artifacts.append({"name": os.path.basename(plan["path"]), "path": plan["path"], "kind": "markdown", "size": int(st.st_size), "mtime": float(st.st_mtime), "source": "plan"})
    sdir = omo_state_dir(root, home)
    hc_lanes = []
    if os.path.isdir(sdir):
        try:
            for fn in sorted(os.listdir(sdir))[:12]:
                if fn.endswith(".json"):
                    rec = read_json(os.path.join(sdir, fn))
                    if rec and rec.get("id"):
                        hc_lanes.append({"kind": "hc", "address": "", "name": str(rec.get("title") or rec.get("id")), "model": str(rec.get("model") or ""), "category": str(rec.get("category") or ""), "status": str(rec.get("status") or "idle"), "detail": ""})
        except OSError:
            pass
    if not (goal or plan or dags or mem or hc_lanes):
        print("null")
        return
    print(json.dumps({
        "provider": "omo", "convId": goal["id"] if goal else "", "convSource": "omo_state", "model": "OmO",
        "agentState": "", "cycleMode": "", "ctxPct": None, "quotas": [], "keywords": [], "ulwArmed": bool(goal),
        "mem": mem, "goal": goal, "plan": ({k: plan[k] for k in ("name", "done", "total")} if plan else None),
        "dags": dags, "todos": todos, "todoDone": sum(1 for x in todos if x["status"] == "done"), "todoTotal": len(todos),
        "hcLanes": hc_lanes, "recentSubagents": [], "turns": [], "artifacts": artifacts,
    }, ensure_ascii=False))


if __name__ == "__main__":
    main()

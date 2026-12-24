#!/usr/bin/env python3
from __future__ import annotations

import datetime
import glob
import hashlib
import json
import os
import re
import sys
import tempfile

TASK_PHASE_RE = re.compile(r"^-\s+\[phase\]\s+(.+)$")
TASK_AGENT_RE = re.compile(r"^-\s+\[agent:([^\]]+)\]\s+([^:]+):\s+(running|done|completed|failed|cancelled)(?:\s+\(([0-9a-f-]{8,})\))?(?::\s+(.*))?$", re.I)


def read_json(path: str) -> dict | None:
    try:
        with open(path, "r", encoding="utf-8", errors="replace") as fh:
            obj = json.load(fh)
        return obj if isinstance(obj, dict) else None
    except (OSError, ValueError):
        return None


def parse_iso_ts(raw: str | None) -> float | None:
    if not raw or not isinstance(raw, str):
        return None
    try:
        s = raw.strip().replace("Z", "+00:00")
        return datetime.datetime.fromisoformat(s).timestamp()
    except ValueError:
        return None


def find_project_root(cwd: str) -> str:
    cur = os.path.abspath(os.path.expanduser(cwd)) if cwd else ""
    if not cur or not os.path.isdir(cur):
        return ""
    for _ in range(8):
        if os.path.isdir(os.path.join(cur, ".omo")) or os.path.exists(os.path.join(cur, ".git")):
            return cur
        parent = os.path.dirname(cur)
        if parent == cur:
            break
        cur = parent
    return os.path.abspath(os.path.expanduser(cwd))


def parse_workflow_task_logs(conv_id: str) -> tuple[dict[str, dict], list[dict]]:
    if not conv_id:
        return {}, []
    tdir = os.path.expanduser(f"~/.gemini/antigravity-cli/brain/{conv_id}/.system_generated/tasks")
    if not os.path.isdir(tdir):
        return {}, []
    by_node: dict[str, dict] = {}
    synthetic_runs: list[dict] = []
    for fp in sorted(glob.glob(os.path.join(tdir, "task-*.log")), key=os.path.getmtime, reverse=True)[:8]:
        try:
            with open(fp, "r", encoding="utf-8", errors="replace") as fh:
                lines = fh.read().splitlines()
        except OSError:
            continue
        phases, nodes = [], {}
        cur_wave = 1
        for raw in lines:
            s = raw.strip()
            pm = TASK_PHASE_RE.match(s)
            if pm:
                phases.append(pm.group(1).strip())
                cur_wave = len(phases)
                continue
            am = TASK_AGENT_RE.match(s)
            if am:
                route, nid, st_raw, child_cid, tail = am.groups()
                nid_clean = nid.strip()
                st = "completed" if st_raw.lower() in ("done", "completed") else st_raw.lower()
                rec = {
                    "id": nid_clean,
                    "route": route.strip(),
                    "status": st,
                    "wave": cur_wave,
                    "phase": phases[-1] if phases else "",
                    "conversationId": (child_cid or "").strip(),
                    "preview": (tail or "").strip().strip('"')[:320],
                }
                by_node[nid_clean] = rec
                nodes[nid_clean] = rec
        if nodes:
            synthetic_runs.append({
                "key": os.path.splitext(os.path.basename(fp))[0], "name": phases[-1] if phases else f"run_workflow ({os.path.basename(fp)})",
                "kind": "workflow", "updatedAt": os.path.getmtime(fp), "phases": phases, "nodes": nodes,
            })
    return by_node, synthetic_runs


def normalize_node(nid: str, raw: dict, log_meta: dict | None, now_ts: float) -> dict:
    st = str(raw.get("status") or (log_meta or {}).get("status") or "pending").lower()
    if st == "done":
        st = "completed"
    started = parse_iso_ts(raw.get("started_at"))
    completed = parse_iso_ts(raw.get("completed_at"))
    elapsed = None
    if started is not None:
        end_t = completed if completed is not None else (now_ts if st == "running" else None)
        if end_t is not None and end_t >= started:
            elapsed = round(end_t - started, 1)
    res_val = raw.get("result")
    preview = ""
    if isinstance(res_val, str):
        preview = res_val.strip()[:600]
    elif res_val is not None:
        preview = json.dumps(res_val, ensure_ascii=False)[:600]
    elif log_meta and log_meta.get("preview"):
        preview = str(log_meta["preview"])
    deps = raw.get("deps") if isinstance(raw.get("deps"), list) else (raw.get("dependsOn") if isinstance(raw.get("dependsOn"), list) else [])
    raw_mode = str(raw.get("mode") or "").strip().lower()
    if raw_mode == "swarm":
        raw_mode = "swarm_group"
    mode = raw_mode or ("hc_lane" if raw.get("lane_address") else ("swarm_group" if raw.get("channel") else "agent"))
    verifiers = raw.get("verifier_for") if isinstance(raw.get("verifier_for"), list) else []
    return {
        "id": str(nid),
        "status": st,
        "wave": int(raw["wave"]) if isinstance(raw.get("wave"), int) and raw["wave"] > 0 else ((log_meta or {}).get("wave") or 1),
        "route": str(raw.get("route") or raw.get("category") or (log_meta or {}).get("route") or ""),
        "model": str(raw.get("model") or raw.get("tier") or ""),
        "mode": mode,
        "deps": [str(d) for d in deps if str(d).strip()],
        "cached": bool(raw.get("cached")),
        "dynamic": bool(raw.get("dynamic")),
        "forkOf": str(raw.get("fork_of") or ""),
        "verifierFor": [str(v) for v in verifiers if str(v).strip()],
        "conversationId": str(raw.get("conversation_id") or (log_meta or {}).get("conversationId") or ""),
        "laneAddress": str(raw.get("lane_address") or ""),
        "channel": str(raw.get("channel") or ""),
        "elapsedSec": elapsed,
        "error": str(raw.get("error") or "")[:500] if raw.get("error") else "",
        "preview": preview,
    }


def collect_runs(root: str, conv_id: str) -> list[dict]:
    now_ts = datetime.datetime.now(datetime.timezone.utc).timestamp()
    log_by_node, synth_runs = parse_workflow_task_logs(conv_id)
    seen_nodes: set[str] = set()
    by_key: dict[str, dict] = {}
    cand_files: list[tuple[str, bool]] = []
    if root:
        cand_files.extend((p, False) for p in glob.glob(os.path.join(root, ".omo", "dags", "runs", "*.json")))
    if conv_id:
        surface_base = os.environ.get("OMO_SURFACE_BASE", "").strip() or os.path.join(tempfile.gettempdir(), "omo-native-surface")
        chash = hashlib.sha256(conv_id.encode("utf-8", "replace")).hexdigest()[:24]
        orch_fp = os.path.join(surface_base, chash, "orchestration.json")
        if os.path.isfile(orch_fp):
            cand_files.append((orch_fp, True))

    cand_files.sort(key=lambda item: (os.path.getmtime(item[0]) if os.path.isfile(item[0]) else 0, 1 if item[1] else 0), reverse=True)
    for fp, _is_mirror in cand_files[:16]:
        doc = read_json(fp)
        if not doc or not isinstance(doc.get("nodes"), dict) or not doc["nodes"]:
            continue
        rkey = str(doc.get("key") or os.path.splitext(os.path.basename(fp))[0])
        if rkey in by_key:
            continue
        norm_nodes = [normalize_node(str(nid), nraw, log_by_node.get(str(nid)), now_ts) for nid, nraw in doc["nodes"].items() if isinstance(nraw, dict)]
        for n in norm_nodes:
            seen_nodes.add(n["id"])
        counts = {"running": 0, "completed": 0, "failed": 0, "pending": 0, "skipped": 0}
        for n in norm_nodes:
            counts[n["status"] if n["status"] in counts else "pending"] += 1
        doc_st = str(doc.get("status") or "").strip().lower()
        overall = "paused" if doc_st == "paused" else ("running" if counts["running"] > 0 else ("failed" if counts["failed"] > 0 else ("completed" if counts["completed"] == len(norm_nodes) else "pending")))
        by_key[rkey] = {
            "key": rkey,
            "name": str(doc.get("name") or rkey),
            "kind": str(doc.get("kind") or "dag"),
            "phase": str(doc.get("phase") or ""),
            "status": overall,
            "schemaVersion": int(doc.get("schemaVersion") or 1),
            "updatedAt": str(doc.get("updated_at") or "")[:19].replace("T", " "),
            "mtime": os.path.getmtime(fp),
            "counts": counts,
            "total": len(norm_nodes),
            "budget": doc.get("budget") if isinstance(doc.get("budget"), dict) else None,
            "boardTail": (doc.get("board_tail") if isinstance(doc.get("board_tail"), list) else [])[-30:],
            "nodes": norm_nodes,
        }
    runs = list(by_key.values())

    for sr in synth_runs:
        unmatched = [n for nid, n in sr["nodes"].items() if nid not in seen_nodes]
        if not unmatched:
            continue
        norm_nodes = [normalize_node(n["id"], n, n, now_ts) for n in unmatched]
        counts = {"running": sum(1 for x in norm_nodes if x["status"] == "running"), "completed": sum(1 for x in norm_nodes if x["status"] == "completed"), "failed": sum(1 for x in norm_nodes if x["status"] == "failed"), "pending": 0, "skipped": 0}
        runs.append({
            "key": sr["key"], "name": sr["name"], "kind": "workflow",
            "phase": sr["phases"][-1] if sr.get("phases") else "",
            "status": "running" if counts["running"] > 0 else ("failed" if counts["failed"] > 0 else "completed"),
            "schemaVersion": 1, "updatedAt": datetime.datetime.fromtimestamp(sr["updatedAt"]).strftime("%Y-%m-%d %H:%M:%S"),
            "mtime": sr["updatedAt"], "counts": counts, "total": len(norm_nodes),
            "budget": None, "boardTail": [], "nodes": norm_nodes,
        })

    runs.sort(key=lambda r: (0 if r["status"] == "running" else 1, -float(r.get("mtime") or 0)))
    return runs[:10]


def collect_library(root: str) -> list[dict]:
    dirs = ([os.path.join(root, ".omo", "dags", "library"), os.path.join(root, ".omo", "dags")] if root else []) + [os.path.expanduser("~/.omo/dags")]
    items, seen = [], set()
    for d in dirs:
        if not os.path.isdir(d):
            continue
        for fn in sorted(os.listdir(d)):
            if not fn.endswith(".json"):
                continue
            fp = os.path.join(d, fn)
            doc = read_json(fp)
            if not doc or ("nodes" not in doc and "script_path" not in doc):
                continue
            name = str(doc.get("name") or doc.get("key") or fn[:-5]).strip()
            if not name or name in seen:
                continue
            seen.add(name)
            nodes = doc.get("nodes") if isinstance(doc.get("nodes"), list) else []
            items.append({"name": name, "description": str(doc.get("description") or ""), "nodeCount": len(nodes), "scriptPath": str(doc.get("script_path") or ""), "path": fp})
    return items[:20]


def invalidate_run(root: str, key: str, target: str) -> dict:
    safe = re.sub(r"[^A-Za-z0-9._-]+", "_", key).strip("._")
    fp = os.path.join(root, ".omo", "dags", "runs", f"{safe}.json")
    doc = read_json(fp)
    if not doc or not isinstance(doc.get("nodes"), dict):
        return {"ok": False, "error": "run not found"}
    nodes = doc["nodes"]
    removed = []
    for nid in list(nodes.keys()):
        if target == "failed":
            if (nodes[nid] or {}).get("status") != "completed":
                nodes.pop(nid, None)
                removed.append(nid)
        elif target in ("all", nid):
            nodes.pop(nid, None)
            removed.append(nid)
    tmp = f"{fp}.{os.getpid()}.tmp"
    with open(tmp, "w", encoding="utf-8") as fh:
        json.dump(doc, fh, indent=2, ensure_ascii=False)
    os.replace(tmp, fp)
    return {"ok": True, "removed": removed}


def main() -> None:
    cwd = sys.argv[1] if len(sys.argv) > 1 else ""
    mode = sys.argv[2] if len(sys.argv) > 2 else "list"
    conv_id = sys.argv[3] if len(sys.argv) > 3 else ""
    root = find_project_root(cwd)
    if mode == "invalidate":
        key = sys.argv[3] if len(sys.argv) > 3 else ""
        target = sys.argv[4] if len(sys.argv) > 4 else "failed"
        sys.stdout.write(json.dumps(invalidate_run(root, key, target), ensure_ascii=False))
        return
    runs = collect_runs(root, conv_id)
    lib = collect_library(root)
    active_count = sum(1 for r in runs if r["status"] == "running")
    sys.stdout.write(json.dumps({"root": root, "activeCount": active_count, "runs": runs, "library": lib}, ensure_ascii=False))


if __name__ == "__main__":
    main()

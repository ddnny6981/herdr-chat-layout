import glob
import hashlib
import json
import os
import re

SUB_CID_RE = re.compile(r"conversation_?[Ii]d[\"'=:\s]+([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})")
SYS_MSG_RE = re.compile(
    r"\[Message\]\s+timestamp=([^\s]+)\s+sender=([^\s]+)\s+priority=[^\s]+\s+content=([\s\S]+?)(?:\s*</SYSTEM_MESSAGE>\s*$|$)"
)
UUID_RE = re.compile(r"^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$", re.I)
IDLE_SUB_RE = re.compile(
    r"^Subagent\s+([0-9a-f]{8}-[0-9a-f-]{27,})\s+has\s+gone\s+idle\.\s*(?:This\s+was\s+the\s+subagent's\s+most\s+recent\s+response:\s*)?([\s\S]*)$",
    re.I,
)
TASK_PHASE_RE = re.compile(r"^-\s+\[phase\]\s+(.+)$")
TASK_AGENT_RE = re.compile(
    r"^-\s+\[agent:([^\]]+)\]\s+([^:]+):\s+(running|done|completed|failed|cancelled)(?:\s+\(([0-9a-f-]{8,})\))?(?::\s+(.*))?$",
    re.I,
)
ABS_PATH_RE = re.compile(r"(?:/(?:Users|home|tmp|var|opt|etc)/[^\s'\"`),;:]+|[A-Za-z]:\\[^\s'\"`),;:]+)")


def _read_json_dict(path):
    try:
        with open(path, "r", encoding="utf-8", errors="replace") as fh:
            obj = json.load(fh)
        return obj if isinstance(obj, dict) else None
    except (OSError, ValueError, TypeError):
        return None


def extract_subagent_duty(prompt):
    s = re.sub(r"```[\s\S]*?```", " ", str(prompt or ""))
    s = ABS_PATH_RE.sub(" ", s)
    s = re.sub(r"\s+", " ", s).strip().strip("\"'` ")
    if not s:
        return ""
    first = re.split(r"(?:\.\s+|[?!\n]|—\s+)", s)[0].strip().strip("\"'` ")
    first = re.sub(r"^(?:you\s+are\s+(?:the\s+)?|you\s+own\s+|please\s+|task:\s*|\*\*task\*\*:?\s*)", "", first, flags=re.I).strip().strip("\"'` ")
    return first[:88]


def register_subagent_call(subagents, args, created_at=""):
    role = str(args.get("Role") or "").strip('"').strip()
    tn = str(args.get("TypeName") or "").strip('"').strip()
    if not (role or tn):
        return None
    duty = extract_subagent_duty(args.get("Prompt") or "")
    entry = {
        "kind": "native-history",
        "name": role or tn,
        "role": tn or role,
        "model": str(args.get("Model") or "").strip('"').strip(),
        "duty": duty,
        "status": "working",
        "detail": duty,
        "launchedAt": str(created_at or ""),
        "conversationId": "",
        "lastReportAt": "",
    }
    subagents.append(entry)
    return entry


def bind_subagent_cid(subagents, cid_map, raw_content):
    if not (isinstance(raw_content, str) and subagents):
        return ""
    cm = SUB_CID_RE.search(raw_content)
    if not cm:
        return ""
    cid = cm.group(1).strip()
    if not cid or cid in cid_map:
        return cid
    target = next((s for s in subagents if not s.get("conversationId")), subagents[-1])
    target["conversationId"] = cid
    cid_map[cid] = target
    return cid


def mark_subagent_messaged(cid_map, reported_cids, args):
    rcp = str(args.get("Recipient") or "").strip('"').strip()
    if not rcp:
        return
    if rcp in cid_map:
        cid_map[rcp]["status"] = "working"
    reported_cids.discard(rcp)


def _make_subagent_turn(cid, sub, body, ts, status):
    clean = str(body or "").strip()
    if not clean:
        return None
    name = (sub or {}).get("name") or f"Subagent {cid[:6]}"
    role = (sub or {}).get("role") or "subagent"
    duty = (sub or {}).get("duty") or ""
    return {
        "role": "subagent",
        "source": "subagent",
        "at": str(ts or ""),
        "text": clean[:4000],
        "work": [],
        "media": [],
        "subagent": {
            "id": cid,
            "name": name,
            "role": role,
            "duty": duty,
            "model": (sub or {}).get("model") or "",
            "status": status,
            "kind": "subagent",
        },
    }


def parse_system_subagent_message(raw_content, created_at, subagents, cid_map, reported_cids):
    if not isinstance(raw_content, str) or "[Message]" not in raw_content:
        return None
    m = SYS_MSG_RE.search(raw_content)
    if not m:
        return None
    ts = str(m.group(1) or created_at or "").strip()
    sender = str(m.group(2) or "").strip()
    body = str(m.group(3) or "").strip()
    if not body:
        return None
    if UUID_RE.match(sender):
        sub = cid_map.get(sender)
        if sub is None:
            sub = {"kind": "native-history", "name": f"Subagent {sender[:6]}", "role": "subagent", "model": "", "duty": "", "status": "done", "detail": "", "conversationId": sender, "launchedAt": "", "lastReportAt": ts}
            subagents.append(sub)
            cid_map[sender] = sub
        sub["status"] = "done"
        sub["lastReportAt"] = ts
        if not sub.get("detail"):
            sub["detail"] = " ".join(body.split())[:100]
        reported_cids.add(sender)
        return _make_subagent_turn(sender, sub, body, ts, "done")
    if sender.lower() == "system":
        im = IDLE_SUB_RE.match(body)
        if not im:
            return None
        cid = im.group(1).strip()
        resp = str(im.group(2) or "").strip()
        sub = cid_map.get(cid)
        if sub is not None:
            sub["status"] = "done"
            sub["lastReportAt"] = ts
        if cid in reported_cids or not resp:
            return None
        reported_cids.add(cid)
        return _make_subagent_turn(cid, sub, resp, ts, "done")
    return None


def _format_summary_preview(val):
    if isinstance(val, str):
        return val.strip()[:1200]
    if isinstance(val, dict):
        parts = []
        for k in ("verdict", "status", "summary", "phase", "error", "ok"):
            v = val.get(k)
            if v is not None and str(v).strip():
                parts.append(f"{k}: {str(v).strip()[:160]}")
        return "\n".join(parts)[:1200] if parts else json.dumps(val, ensure_ascii=False)[:1200]
    return ""


def collect_dag_reports(roots, conv_id="", surface_base="", brain_dir=""):
    cand_files = []
    for r in roots or []:
        cand_files.extend(glob.glob(os.path.join(r, ".omo", "dags", "runs", "*.json")))
    if conv_id and surface_base:
        chash = hashlib.sha256(conv_id.encode("utf-8", "replace")).hexdigest()[:24]
        orch_fp = os.path.join(surface_base, chash, "orchestration.json")
        if os.path.isfile(orch_fp):
            cand_files.append(orch_fp)
    cand_files.sort(key=lambda p: os.path.getmtime(p) if os.path.isfile(p) else 0, reverse=True)
    reports, seen_keys = [], set()
    for fp in cand_files[:4]:
        doc = _read_json_dict(fp)
        nodes = doc.get("nodes") if isinstance(doc, dict) else None
        if not isinstance(nodes, dict) or not nodes:
            continue
        rkey = str(doc.get("key") or os.path.splitext(os.path.basename(fp))[0]).strip()
        rname = str(doc.get("name") or rkey).strip()[:80]
        doc_at = str(doc.get("updated_at") or "")
        for nid, raw in nodes.items():
            if not isinstance(raw, dict):
                continue
            uid = f"{rkey}:{nid}"
            if uid in seen_keys:
                continue
            seen_keys.add(uid)
            st = str(raw.get("status") or "pending").lower()
            st = "completed" if st == "done" else st
            raw_mode = str(raw.get("mode") or "").strip().lower()
            mode = raw_mode or ("hc_lane" if raw.get("lane_address") else ("swarm_group" if raw.get("channel") else "agent"))
            reports.append({
                "runKey": rkey, "runName": rname, "id": str(nid), "status": st,
                "wave": int(raw["wave"]) if isinstance(raw.get("wave"), int) and raw["wave"] > 0 else 1,
                "route": str(raw.get("route") or raw.get("category") or ""),
                "model": str(raw.get("model") or raw.get("tier") or ""), "mode": mode,
                "at": str(raw.get("completed_at") or raw.get("started_at") or doc_at),
                "laneAddress": str(raw.get("lane_address") or ""),
                "conversationId": str(raw.get("conversation_id") or ""),
                "error": str(raw.get("error") or "")[:400],
                "preview": _format_summary_preview(raw.get("result")),
            })
            if len(reports) >= 16:
                return reports
    if brain_dir and len(reports) < 16:
        tdir = os.path.join(brain_dir, ".system_generated", "tasks")
        if os.path.isdir(tdir):
            for fp in sorted(glob.glob(os.path.join(tdir, "task-*.log")), key=os.path.getmtime, reverse=True)[:4]:
                rkey = os.path.splitext(os.path.basename(fp))[0]
                wave, phase = 1, ""
                try:
                    with open(fp, "r", encoding="utf-8", errors="replace") as fh:
                        lines = fh.read().splitlines()
                except OSError:
                    continue
                for ln in lines:
                    s = ln.strip()
                    pm = TASK_PHASE_RE.match(s)
                    if pm:
                        phase = pm.group(1).strip()
                        wave += 1
                        continue
                    am = TASK_AGENT_RE.match(s)
                    if am:
                        route, nid, st_raw, cid, tail = am.groups()
                        uid = f"{rkey}:{nid.strip()}"
                        if uid in seen_keys:
                            continue
                        seen_keys.add(uid)
                        st = "completed" if st_raw.lower() in ("done", "completed") else st_raw.lower()
                        reports.append({
                            "runKey": rkey, "runName": phase or rkey, "id": nid.strip(), "status": st,
                            "wave": wave, "route": route.strip(), "model": "", "mode": "agent",
                            "at": "", "laneAddress": "", "conversationId": (cid or "").strip(),
                            "error": "", "preview": (tail or "").strip().strip('"')[:600],
                        })
                        if len(reports) >= 16:
                            return reports
    return reports

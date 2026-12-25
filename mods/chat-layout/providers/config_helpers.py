import json
import os
import re
import tempfile

SECRET_RE = re.compile(r"(?:token|secret|password|apikey|api_key|oauth|auth)", re.I)
AGY_MODELS = [
    "Orchestrator (Carbon)", "Orchestrator (Neon)",
    "Gemini Carbon (High)", "Gemini Carbon (Medium)", "Gemini Carbon (Low)",
    "Gemini Neon (XHigh)", "Gemini Neon (High)", "Gemini Neon (Medium)",
    "Gemini Helium (High)", "Gemini Hydrogen (High)",
]
CODEX_MODELS = ["gpt-6.3-astra", "gpt-6.2-astra", "gpt-6.2-sol", "gpt-6.1-sol", "gpt-6-luna-fast"]
OMO_MODELS = [
    "chatgpt-subscription/gpt-6.2-sol", "chatgpt-subscription/gpt-6.3-astra",
    "chatgpt-subscription/gpt-6-luna-fast", "zai/glm-5.4", "zai/glm-5.3-flash",
]
CLAUDE_MODELS = ["opus", "sonnet", "haiku"]


def dedup(seq):
    out, seen = [], set()
    for x in seq:
        s = str(x or "").strip()
        if s and s not in seen:
            seen.add(s)
            out.append(s)
    return out


def atomic_write(path, content):
    parent = os.path.dirname(path) or "."
    os.makedirs(parent, exist_ok=True)
    fd, tmp = tempfile.mkstemp(prefix=".hcl-cfg-", dir=parent)
    try:
        with os.fdopen(fd, "w", encoding="utf-8", newline="\n") as fh:
            fh.write(content)
        os.replace(tmp, path)
    except Exception:
        try:
            os.unlink(tmp)
        except OSError:
            pass
        raise


def strip_jsonc(raw):
    out, i, n, in_str, esc = [], 0, len(raw), False, False
    while i < n:
        ch, nxt = raw[i], raw[i + 1] if i + 1 < n else ""
        if in_str:
            out.append(ch)
            if esc:
                esc = False
            elif ch == "\\":
                esc = True
            elif ch == '"':
                in_str = False
            i += 1
        elif ch == '"':
            in_str = True
            out.append(ch)
            i += 1
        elif ch == "/" and nxt == "/":
            i += 2
            while i < n and raw[i] != "\n":
                i += 1
        elif ch == "/" and nxt == "*":
            i += 2
            while i + 1 < n and not (raw[i] == "*" and raw[i + 1] == "/"):
                i += 1
            i += 2
        else:
            out.append(ch)
            i += 1
    return re.sub(r",(\s*[}\]])", r"\1", "".join(out))


def read_json(path, jsonc=False):
    if not os.path.isfile(path):
        return {}, ""
    with open(path, "r", encoding="utf-8", errors="replace") as fh:
        raw = fh.read()
    try:
        data = json.loads(strip_jsonc(raw) if jsonc else raw)
        return (data if isinstance(data, dict) else {}), raw
    except ValueError:
        return {}, raw


def patch_jsonc_scalar(raw, key, value):
    val_json = json.dumps(value, ensure_ascii=False)
    pat = re.compile(rf'^(\s*"{re.escape(key)}"\s*:\s*)(?:"(?:\\.|[^"\\])*"|true|false|null|-?\d+(?:\.\d+)?)(\s*,?\s*(?://.*)?)$', re.M)
    if pat.search(raw):
        return pat.sub(lambda m: f"{m.group(1)}{val_json}{m.group(2)}", raw, count=1)
    idx = raw.rfind("}")
    if idx < 0:
        return raw
    before = raw[:idx].rstrip()
    sep = "," if before and not before.endswith(("{", ",")) else ""
    return f'{before}{sep}\n  "{key}": {val_json}\n{raw[idx:]}'


def patch_jsonc_orch(raw, planner, executor):
    m = re.search(r'("orchestrator"\s*:\s*\{)([^}]*)(\})', raw, re.S)
    if not m:
        return raw
    body = m.group(2)
    if planner:
        body = re.sub(r'("planner"\s*:\s*)"(?:\\.|[^"\\])*"', lambda x: f'{x.group(1)}{json.dumps(planner, ensure_ascii=False)}', body, count=1)
    if executor:
        body = re.sub(r'("executor"\s*:\s*)"(?:\\.|[^"\\])*"', lambda x: f'{x.group(1)}{json.dumps(executor, ensure_ascii=False)}', body, count=1)
    return raw[:m.start(2)] + body + raw[m.end(2):]


def field(section, key, label, ftype, value, options=None):
    row = {"section": section, "key": key, "label": label, "type": ftype, "value": value}
    if options is not None:
        row["options"] = list(options)
    return row


TOML_DQ_RE = re.compile(r'^"((?:\\.|[^"\\])*)"(?:\s*#.*)?$')
TOML_SQ_RE = re.compile(r"^'([^']*)'(?:\s*#.*)?$")


def parse_toml_top(raw):
    out = {}
    for line in raw.splitlines():
        st = line.strip()
        if st.startswith("["):
            break
        if not st or st.startswith("#") or "=" not in st:
            continue
        k, v = st.split("=", 1)
        k, v = k.strip(), v.strip()
        if SECRET_RE.search(k):
            continue
        m = TOML_DQ_RE.match(v) or TOML_SQ_RE.match(v)
        if m:
            out[k] = m.group(1)
    return out


def set_toml_top(raw, updates):
    lines = raw.splitlines(keepends=True)
    end_idx = len(lines)
    for i, ln in enumerate(lines):
        if ln.lstrip().startswith("["):
            end_idx = i
            break
    head, tail, done = [], lines[end_idx:], set()
    for ln in lines[:end_idx]:
        st = ln.strip()
        key = st.split("=", 1)[0].strip() if (st and not st.startswith("#") and "=" in st) else None
        if key in updates:
            nl = "\n" if ln.endswith("\n") or not lines else ""
            head.append(f'{key} = {json.dumps(str(updates[key]), ensure_ascii=False)}{nl}')
            done.add(key)
        else:
            head.append(ln)
    missing = [f'{k} = {json.dumps(str(v), ensure_ascii=False)}\n' for k, v in updates.items() if k not in done]
    if missing:
        if head and not head[-1].endswith("\n"):
            head[-1] += "\n"
        head.extend(missing)
        if tail and head and head[-1].strip():
            head.append("\n")
    return "".join(head + tail)

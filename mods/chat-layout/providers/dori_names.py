import datetime
import json
import os
import re
import urllib.request

MENTION_USER_RE = re.compile(r"<@([UW][A-Z0-9]+)(?:\|([^>]+))?>")
MENTION_CHAN_RE = re.compile(r"<#([CG][A-Z0-9]+)(?:\|([^>]+))?>")
SLACK_ID_RE = re.compile(r"^[UWCGD][A-Z0-9]{6,}$")
ENV_TOKEN_RE = re.compile(r"^(?:export\s+)?(DORI_SLACK_TOKEN(?:_[A-Za-z0-9_]+)?|SLACK_BOT_TOKEN)=(.*)$")


def load_slack_tokens():
    ep = os.path.expanduser("~/.dori/env")
    tokens = {}
    if not os.path.isfile(ep):
        return tokens
    try:
        with open(ep, "r", encoding="utf-8", errors="replace") as f:
            for line in f:
                m = ENV_TOKEN_RE.match(line.strip())
                if not m:
                    continue
                key, val = m.group(1), m.group(2).strip().strip("'\"")
                if not val:
                    continue
                if key in ("DORI_SLACK_TOKEN", "SLACK_BOT_TOKEN"):
                    tokens.setdefault("slack", val)
                elif key.startswith("DORI_SLACK_TOKEN_"):
                    suf = key[len("DORI_SLACK_TOKEN_"):].lower().replace("_", "-")
                    tokens[f"slack-{suf}"] = val
    except OSError:
        pass
    return tokens


def slack_api_get(token, method, params):
    if not token:
        return None
    qs = "&".join(f"{k}={urllib.parse.quote(str(v))}" for k, v in params.items())
    req = urllib.request.Request(
        f"https://slack.com/api/{method}?{qs}",
        headers={"Authorization": f"Bearer {token}"},
    )
    try:
        with urllib.request.urlopen(req, timeout=2.2) as resp:
            data = json.loads(resp.read().decode("utf-8", "replace"))
            return data if isinstance(data, dict) and data.get("ok") else None
    except Exception:
        return None


def load_name_cache():
    cp = os.path.expanduser("~/.dori/state/herdr-slack-names.json")
    if os.path.isfile(cp):
        try:
            with open(cp, "r", encoding="utf-8", errors="replace") as f:
                d = json.load(f)
                if isinstance(d, dict):
                    return cp, d
        except (OSError, ValueError):
            pass
    return cp, {"users": {}, "channels": {}, "threads": {}}


def save_name_cache(cp, cache):
    try:
        os.makedirs(os.path.dirname(cp), exist_ok=True)
        tmp = f"{cp}.tmp.{os.getpid()}"
        with open(tmp, "w", encoding="utf-8") as f:
            json.dump(cache, f, ensure_ascii=False)
        os.replace(tmp, cp)
    except OSError:
        pass


def format_ts_label(ts_raw):
    m = re.match(r"^(\d{10})\.\d+$", str(ts_raw or "").strip())
    if not m:
        return ""
    try:
        dt = datetime.datetime.fromtimestamp(int(m.group(1)))
        return dt.strftime("%m/%d %H:%M")
    except (ValueError, OSError):
        return ""


def resolve_user_name(uid, src, tokens, users_cache, budget):
    if not uid or not SLACK_ID_RE.match(uid):
        return uid
    key = f"{src}:{uid}"
    if key in users_cache:
        return users_cache[key]
    tok = tokens.get(src) or tokens.get("slack")
    if not tok or budget[0] <= 0:
        return uid
    budget[0] -= 1
    res = slack_api_get(tok, "users.info", {"user": uid})
    if not res:
        return uid
    u = res.get("user") or {}
    prof = u.get("profile") or {}
    name = (
        str(prof.get("display_name") or "").strip()
        or str(prof.get("real_name") or "").strip()
        or str(u.get("real_name") or "").strip()
        or str(u.get("name") or "").strip()
    )
    if name:
        users_cache[key] = name
        budget[1] = True
        return name
    return uid


def resolve_channel_name(cid, src, tokens, chan_cache, users_cache, budget):
    if not cid or not SLACK_ID_RE.match(cid):
        return cid
    key = f"{src}:{cid}"
    if key in chan_cache:
        return chan_cache[key]
    tok = tokens.get(src) or tokens.get("slack")
    if not tok or budget[0] <= 0:
        return cid
    budget[0] -= 1
    res = slack_api_get(tok, "conversations.info", {"channel": cid})
    if not res:
        return cid
    ch = res.get("channel") or {}
    label = ""
    if ch.get("is_im") and ch.get("user"):
        uname = resolve_user_name(str(ch["user"]), src, tokens, users_cache, budget)
        label = f"@{uname}" if uname and uname != ch["user"] else f"DM:{cid[-5:]}"
    else:
        cname = str(ch.get("name") or "").strip()
        if cname:
            label = f"#{cname}"
    if label:
        chan_cache[key] = label
        budget[1] = True
        return label
    return cid


def resolve_thread_meta(cid, thread_ts, src, tokens, th_cache, users_cache, budget):
    if not cid or not thread_ts or not re.match(r"^\d{10}\.\d+$", str(thread_ts)):
        return {}
    key = f"{src}:{cid}:{thread_ts}"
    if key in th_cache and isinstance(th_cache[key], dict):
        return th_cache[key]
    tok = tokens.get(src) or tokens.get("slack")
    if not tok or budget[0] <= 0:
        return {}
    budget[0] -= 1
    res = slack_api_get(tok, "conversations.replies", {"channel": cid, "ts": thread_ts, "limit": 1})
    msgs = (res or {}).get("messages") or []
    if not msgs or not isinstance(msgs[0], dict):
        return {}
    first = msgs[0]
    raw_txt = str(first.get("text") or "").strip()
    author_id = str(first.get("user") or "").strip()
    author = resolve_user_name(author_id, src, tokens, users_cache, budget) if author_id else ""
    meta = {"text": raw_txt[:240], "author": author}
    th_cache[key] = meta
    budget[1] = True
    return meta


def replace_slack_mentions(text, src, tokens, chan_cache, users_cache, budget):
    if not text or "<" not in text:
        return text

    def sub_u(m):
        uid, hint = m.group(1), (m.group(2) or "").strip()
        if hint:
            return f"@{hint}"
        nm = resolve_user_name(uid, src, tokens, users_cache, budget)
        return f"@{nm}"

    def sub_c(m):
        cid, hint = m.group(1), (m.group(2) or "").strip()
        if hint:
            return f"#{hint}"
        nm = resolve_channel_name(cid, src, tokens, chan_cache, users_cache, budget)
        return nm if nm.startswith("#") else f"#{nm}"

    out = MENTION_USER_RE.sub(sub_u, text)
    return MENTION_CHAN_RE.sub(sub_c, out)


def enrich_external_turns(turns):
    if not turns:
        return turns
    import urllib.parse  # noqa: F401
    tokens = load_slack_tokens()
    cp, cache = load_name_cache()
    users_c = cache.setdefault("users", {})
    chans_c = cache.setdefault("channels", {})
    th_c = cache.setdefault("threads", {})
    budget = [18, False]
    for tn in turns:
        src = str(tn.get("source") or "")
        if not src.startswith("slack"):
            continue
        cid = str(tn.get("channel") or "")
        th_ts = str(tn.get("thread") or "")
        sender = str(tn.get("sender") or "")
        if cid:
            tn["channelName"] = resolve_channel_name(cid, src, tokens, chans_c, users_c, budget)
        if sender and tn.get("role") == "user":
            tn["senderName"] = resolve_user_name(sender, src, tokens, users_c, budget)
        if tn.get("text"):
            tn["text"] = replace_slack_mentions(str(tn["text"]), src, tokens, chans_c, users_c, budget)
        ts_lbl = format_ts_label(th_ts)
        if ts_lbl:
            tn["threadTime"] = ts_lbl
        if cid and th_ts:
            meta = resolve_thread_meta(cid, th_ts, src, tokens, th_c, users_c, budget)
            if meta.get("text"):
                tn["threadRootText"] = replace_slack_mentions(meta["text"], src, tokens, chans_c, users_c, budget)
            if meta.get("author"):
                tn["threadRootAuthor"] = meta["author"]
    if budget[1]:
        save_name_cache(cp, cache)
    return turns

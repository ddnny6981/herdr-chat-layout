import json
import os
import re
import sys

IO_ERR = (OSError, ValueError, TypeError, KeyError, UnicodeError)

BUILTINS = {
    "agy": [
        ("plan", "Switch to planning mode before editing"),
        ("goal", "Run a long-running goal loop until complete"),
        ("grill-me", "Align on a plan through an interactive interview"),
        ("boost", "Deep reasoning and rigorous verification mode"),
        ("swarm", "Launch parallel workers on a shared swarm board"),
        ("teamwork", "Launch a multi-milestone autonomous team"),
        ("browser", "Inspect or drive web pages in the browser"),
        ("run-workflow", "Run a staged or parallel Python workflow"),
        ("schedule", "Schedule a one-shot timer or recurring cron"),
        ("automation", "Configure background automation sidecars"),
        ("compact", "Summarize context to free the context window"),
        ("clear", "Start a clean conversation context"),
        ("diff", "Review uncommitted diff changes"),
        ("mcp", "Inspect or reload MCP servers"),
        ("model", "Switch the active model"),
        ("status", "Show session and quota status"),
        ("tasks", "List active background tasks"),
        ("artifact", "Review generated artifacts"),
        ("learn", "Persist a learned preference or rule"),
        ("reload", "Hot-reload rules, skills, and plugins"),
        ("help", "Show available CLI commands"),
    ],
    "codex": [
        ("model", "Switch model or reasoning effort"),
        ("plan", "Switch to planning collaboration mode"),
        ("fast", "Toggle fast service tier"),
        ("effort", "Set reasoning effort level"),
        ("approvals", "Set command approval policy"),
        ("permissions", "Configure sandbox permissions"),
        ("compact", "Compact conversation history"),
        ("new", "Start a fresh conversation"),
        ("diff", "Show current git diff"),
        ("review", "Review current repository changes"),
        ("mention", "Attach or reference a file"),
        ("status", "Show session token and rate limit status"),
        ("mcp", "List connected MCP servers"),
        ("init", "Create an AGENTS.md guide"),
        ("undo", "Undo the latest turn changes"),
        ("fork", "Fork the current session"),
        ("resume", "Resume a previous session"),
        ("quit", "Exit Codex CLI"),
        ("help", "Show available Codex commands"),
    ],
    "omo": [
        ("plan", "Open planning mode"),
        ("models", "Switch active model or preset"),
        ("thinking", "Adjust reasoning / thinking level"),
        ("skills", "List available skills"),
        ("tasks", "Show active background tasks"),
        ("goals", "Show active goal loop status"),
        ("team", "Start or inspect team mode"),
        ("clear", "Start a clean context"),
        ("ulw", "Run ultrawork goal-driven execution"),
        ("ulw-plan", "Create a decision-complete work plan"),
        ("ulw-execute", "Execute an existing work plan"),
        ("ulw-loop", "Run a durable checkpointed goal loop"),
        ("review-work", "Run post-implementation gate review"),
        ("compact", "Compact context window"),
        ("new", "Start a new session"),
        ("model", "Switch model preset"),
        ("status", "Show session status"),
        ("memory", "Inspect committed memory blocks"),
        ("remember", "Save a durable fact to memory"),
        ("memfs", "Manage git-backed memory filesystem"),
        ("dream", "Consolidate memory across conversations"),
        ("reflect", "Distill recent transcripts into notes"),
        ("palace", "Open memory palace HTML viewer"),
        ("diff", "Show repository diff"),
        ("help", "Show available OmO commands"),
    ],
    "claude": [
        ("plan", "Enter plan mode"),
        ("compact", "Compact conversation context"),
        ("clear", "Clear conversation history"),
        ("model", "Select model"),
        ("status", "Show session status"),
        ("mcp", "Manage MCP servers"),
        ("memory", "Inspect or edit memory files"),
        ("review", "Review pull request or diff"),
        ("diff", "Show current diff"),
        ("cost", "Show session usage cost"),
        ("context", "Inspect context window usage"),
        ("resume", "Resume a previous conversation"),
        ("help", "Show available Claude commands"),
    ],
}

FM_RE = re.compile(r"\A---\s*\r?\n(.*?)\r?\n---\s*(?:\r?\n|$)", re.S)


def clean_text(raw):
    s = str(raw or "").strip()
    if len(s) >= 2 and s[0] == s[-1] and s[0] in ("'", '"'):
        s = s[1:-1].strip()
    return re.sub(r"\s+", " ", s)[:140]


def parse_md_meta(path, fallback_name):
    name = fallback_name
    desc = ""
    try:
        with open(path, "r", encoding="utf-8", errors="replace") as fh:
            head = fh.read(4096)
    except IO_ERR:
        return name, desc
    fm = FM_RE.match(head)
    body = head[fm.end():] if fm else head
    if fm:
        for line in fm.group(1).splitlines():
            if ":" not in line:
                continue
            k, v = line.split(":", 1)
            k = k.strip().lower()
            v = clean_text(v)
            if k == "name" and v:
                name = v
            elif k == "description" and v:
                desc = v
    if not desc:
        for line in body.splitlines():
            s = line.strip()
            if not s or s.startswith(("<!--", "```")):
                continue
            if s.startswith("#"):
                s = s.lstrip("#").strip()
            if s:
                desc = clean_text(s)
                break
    return name.lstrip("/").strip(), desc


def add_cmd(store, name, desc, source):
    clean = str(name or "").lstrip("/").strip()
    if not clean or any(ch.isspace() for ch in clean):
        return
    key = clean.lower()
    prev = store.get(key)
    if prev:
        keep_source = "builtin" if prev["source"] == "builtin" else source
        store[key] = {
            "name": clean if prev["source"] != "builtin" else prev["name"],
            "description": desc or prev["description"],
            "source": keep_source,
        }
        return
    store[key] = {"name": clean, "description": desc, "source": source}


def scan_skills_dir(store, root, source):
    if not root or not os.path.isdir(root):
        return
    try:
        entries = sorted(os.listdir(root))
    except IO_ERR:
        return
    for entry in entries:
        skill_md = os.path.join(root, entry, "SKILL.md")
        if os.path.isfile(skill_md):
            name, desc = parse_md_meta(skill_md, entry)
            add_cmd(store, name, desc, source)


def scan_commands_dir(store, root, source, recursive=False):
    if not root or not os.path.isdir(root):
        return
    if not recursive:
        try:
            entries = sorted(os.listdir(root))
        except IO_ERR:
            return
        for entry in entries:
            if entry.endswith(".md"):
                fp = os.path.join(root, entry)
                if os.path.isfile(fp):
                    name, desc = parse_md_meta(fp, entry[:-3])
                    add_cmd(store, name, desc, source)
        return
    for cur, dirs, files in os.walk(root):
        dirs.sort()
        for fn in sorted(files):
            if not fn.endswith(".md"):
                continue
            fp = os.path.join(cur, fn)
            rel = os.path.relpath(fp, root)[:-3].replace(os.sep, ":")
            name, desc = parse_md_meta(fp, rel)
            add_cmd(store, name if name != rel else rel, desc, source)


def scan_plugin_dirs(store, plugins_root):
    if not plugins_root or not os.path.isdir(plugins_root):
        return
    try:
        plugins = sorted(os.listdir(plugins_root))
    except IO_ERR:
        return
    for plug in plugins:
        pdir = os.path.join(plugins_root, plug)
        if not os.path.isdir(pdir):
            continue
        scan_skills_dir(store, os.path.join(pdir, "skills"), "skill")
        scan_commands_dir(store, os.path.join(pdir, "commands"), "command", recursive=True)


def discover(provider, cwd):
    home = os.path.expanduser("~")
    store = {}
    for name, desc in BUILTINS.get(provider, ()):
        add_cmd(store, name, desc, "builtin")
    if provider == "agy":
        scan_skills_dir(store, os.path.join(home, ".gemini", "antigravity-cli", "builtin", "skills"), "builtin")
        scan_skills_dir(store, os.path.join(home, ".gemini", "config", "skills"), "skill")
        scan_plugin_dirs(store, os.path.join(home, ".gemini", "config", "plugins"))
        scan_skills_dir(store, os.path.join(home, ".gemini", "skills"), "skill")
        scan_skills_dir(store, os.path.join(home, ".agents", "skills"), "skill")
        if cwd:
            scan_skills_dir(store, os.path.join(cwd, ".gemini", "skills"), "project")
            scan_skills_dir(store, os.path.join(cwd, ".agents", "skills"), "project")
    elif provider == "codex":
        scan_commands_dir(store, os.path.join(home, ".codex", "prompts"), "prompt")
        scan_skills_dir(store, os.path.join(home, ".codex", "skills"), "skill")
        scan_skills_dir(store, os.path.join(home, ".agents", "skills"), "skill")
        if cwd:
            scan_commands_dir(store, os.path.join(cwd, ".codex", "prompts"), "project")
            scan_skills_dir(store, os.path.join(cwd, ".agents", "skills"), "project")
    elif provider == "omo":
        scan_skills_dir(store, os.path.join(home, ".omo", "skills"), "skill")
        scan_skills_dir(store, os.path.join(home, ".omo", "agent", "skills"), "skill")
        scan_skills_dir(store, os.path.join(home, ".bun", "install", "global", "node_modules", "omo-ai", "plugin", "skills"), "skill")
        scan_commands_dir(store, os.path.join(home, ".config", "opencode", "commands"), "command", recursive=True)
        scan_skills_dir(store, os.path.join(home, ".agents", "skills"), "skill")
        if cwd:
            scan_skills_dir(store, os.path.join(cwd, ".omo", "skills"), "project")
            scan_skills_dir(store, os.path.join(cwd, ".agents", "skills"), "project")
    elif provider == "claude":
        scan_commands_dir(store, os.path.join(home, ".claude", "commands"), "command", recursive=True)
        scan_skills_dir(store, os.path.join(home, ".claude", "skills"), "skill")
        if cwd:
            scan_commands_dir(store, os.path.join(cwd, ".claude", "commands"), "project", recursive=True)
            scan_skills_dir(store, os.path.join(cwd, ".claude", "skills"), "project")
    cmds = sorted(store.values(), key=lambda c: (0 if c["source"] == "builtin" else 1, c["name"].lower()))
    return {"provider": provider, "commands": cmds}


def main():
    provider = (sys.argv[1] if len(sys.argv) > 1 else "generic").strip().lower()
    cwd = sys.argv[2] if len(sys.argv) > 2 else ""
    print(json.dumps(discover(provider, cwd)))


if __name__ == "__main__":
    main()

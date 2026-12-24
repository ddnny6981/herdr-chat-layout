# Chat Layout (`v0.0.1` — Exclusive Full-Width Agent Chat ↔ Native Terminals)

A theme-aware, OS-safe workspace for **`herdr-app`** backed by **`herdr-core (hc)`** across Linux, macOS, and Windows. Coding agents (`program.agent === true`) open in full-width native-enriched Chat view, plain terminals open in full-width interactive native Terminal view (`feed` XOR `thread`), and both share a unified bottom statusline bar plus a multi-tab right-hand inspector sidebar.

## What you see

1. **OS-Safe Top bar (`39px`, always mounted)**:
   - Reserves zoom-aware macOS traffic-light clearance on macOS and renders native-action minimize/maximize/close controls on Windows/Linux.
   - Left sidebar toggle (`◧`) + quick workspace strip when collapsed (optional direct-bot icon first, then pinned items and active agent workspace monograms with status dots), Command Palette pill in the center, and **Theme**, **`Keys`**, **Mode**, and Right-Sidebar (`◨`) buttons on the right.
   - Hosts the always-alive navigation and sync loops so `Alt+1..9`, `Alt+Shift+↑/↓`, `Alt+[/]`, `Ctrl+Shift+PgUp/PgDn`, and `Ctrl+Shift+\` keep working even when the left sidebar is hidden.
2. **Left Sidebar (`210px`, resizable `56–360px` with compact icon rail)**:
   - Optional auto-detected direct-bot row at the top, `NEEDS ANSWER` alert list, and per-machine workspace groups keeping distinct workspace folders separated while folding live `hc` child sub-lanes strictly under their parent lane.
3. **Full-width Chat feed (`feed`)**:
   - `46px` header with `End`, `Move` (`move-to` mod), `Close tab`, global `Verbose` toggle, sticky `↓ 최신`, refresh, pin `★`, and fixed-width `[ Chat | Term ]` toggle.
   - Direct-bot source/thread filter bar (when viewing direct bot) or tab/sub-agent strip (`Alt+1..9`, drag reorder, `↗` peek, 2-click `✕`).
   - Windowed GFM Markdown & table conversation with collapsible Ovis-style work blocks, inline cached images, copy/selection support, and live streaming activity box.
   - `NEEDS ANSWER` question/approval card above a multi-line composer (`Enter` send, `Shift+Enter` newline, `@` file mentions, `/` slash commands, `+ Attach` / drag-and-drop `hc put`, voice input, and Terminal draft import banner).
   - **Unified bottom statusline bar** at the bottom of the feed.
4. **Full-width Native Terminal pane (`thread`)**:
   - `46px` header with `# channel`, `TERMINAL` badge, `/` picker, `End`, `Move`, `Close tab`, `+`, and the exact same `[ Chat | Term ]` toggle, followed by the tab strip, live terminal panes, and the **unified bottom statusline bar** (`thread-status`, `32px`).
5. **Right-hand Inspector Sidebar (`artifact-pane`, resizable `300–840px`)**:
   - For coding agents: **`홈` (`Overview`, default home tab excluding `Diff`)**, **`Art`**, **`Todo`**, **`Sub`**, **`Swarm`**, **`Diff`**, **`Git`** (commit history & branch graph, worktrees, GitHub PRs & Issues), and **`⚙` Config** (GUI editor for `AGY`, `Codex`, `OmO`, `Claude`).
   - For direct bot: dedicated **Slack & External Messenger Hub** resolving real `#channel` / `@user` names, thread timestamps, and root thread topics with 1-click thread isolation and external/internal reply actions.

## Built from

- `VERSION` (`0.0.1`) & `CHANGELOG.md`
- `layouts/chat.json` (`traffic_lights: [12, 13]`, `feed` XOR `thread` with bottom `thread-status`, resizable `artifact-pane`)
- `mods/chat-layout/` (`main.js`, `lib/`, `providers/`, `ui/`, every source file ≤250 pure LOC, zero `.pyc`)
- `keys.chat.json` (`layout:chat` bindings including `alt-1..9`, merged idempotently without unnecessary `keys.json` rewrites)
- `themes/tokyo-night.json` (copied only when missing)
- `install.py` / `rollback.py` (cross-platform Linux/macOS/Windows, supports `--install-app` and `--json`)
- `tests/*.test.mjs` (`PYTHONDONTWRITEBYTECODE=1 node --test tests/*.test.mjs`)

## Done when

- `PYTHONDONTWRITEBYTECODE=1 node --test tests/*.test.mjs` passes with zero `.pyc` files and every source file under `mods/chat-layout/` ≤250 pure LOC.
- `herdr-app check` and live GUI rendering succeed across Linux, macOS, and Windows 11.
- `Enter` sends reliably, `Shift+Enter` inserts a newline, `Alt+1..9` switches tabs, and root agent navigation skips folded child sub-lanes and works even with the left sidebar collapsed.
- Unified bottom statusline renders at the bottom of both Chat and Terminal views, even when AGY TUI `statusLine` is disabled.
- Right sidebar opens on `홈` (`Overview`), exposes `Git` (graph/worktrees/PRs/issues) and `⚙` Config, and switches to the Slack Thread Hub with real `#channel`/`@user` names on the direct-bot channel.

# Chat Layout (Exclusive Full-Width Agent Chat ↔ Native Terminals)

A theme-aware workspace for `herdr-app` backed by `herdr-core (hc)` where spaces act as channels, coding agents (`program.agent === true`) open in full-width native-enriched Chat view with Ovis-inspired collapsible work blocks, inline images, artifacts, and status drawers, and plain terminals open in full-width interactive native Terminal view (`feed` XOR `thread`).

## What you see

1. **Top bar (39px)**: title on the left, Command Palette pill in the center, and **Theme** (`auto` badge when following OS appearance) and **Mode** switcher buttons on the right.
2. **Sidebar (210px, resizable 160–360px)**: `Launch team` header with `+`, `All activity` blocked count (real agents only), `CHANNELS & TABS` (active channel tabs and live `↳` sub-agents with 2-click `✕`), `DIRECT MESSAGES` (real coding agents with unique address badges, nested `↳` sub-agents, and 2-click `✕`), and footer counts.
3. **Full-width Chat feed (`feed`, shown for agents or manual `Chat` override)**:
   - Channel header with `End`, `Close tab`, sticky `↓ 최신` / `↓`, refresh, and `Terminal` toggle.
   - Tab/sub-agent switcher strip with `↗` open/peek and 2-click `✕`.
   - Status bar strip (`AGY native` / `Codex` / `OmO`, model, mode, context %, quotas, MemFS, goal/plan badge) and clickable `Todo`, `Subagents`, `Artifacts & Images` drawers.
   - Scrollable merged-turn Markdown conversation with collapsible Work Blocks (`reads · edits · commands · tools`), inline cached PNG/JPG/WebP images (`data/chat-layout/img-cache/`), artifact links, and zoomable/Markdown dialog viewers.
   - Multi-line composer with `+ Attach`, drag-and-drop attachment chips, and `To` target bar.
4. **Full-width Native Terminal pane (`thread`, shown for plain terminals or manual `Terminal` override)**:
   - 92px header with `# channel`, `TERMINAL` badge, `Chat` toggle button, `End`, `Close tab`, `+`, and tab/sub-agent chip strip above the native interactive terminal.

## Built from

- `layouts/chat.json` (`theme: { light: "paper", dark: "tokyo-night" }`, `thread` `"hidden": true`, `size: { "weight": 1 }`, `thread-title` `"px": 92`)
- `mods/chat-layout/` (`main.js`, `lib/`, `providers/`, `ui/`, every source file ≤250 pure LOC)
- `keys.chat.json` (`layout:chat` bindings; `ctrl-shift-\` routes through `chat-layout.toggle-thread`)
- `themes/tokyo-night.json` (copied only when missing)
- `install.py` / `rollback.py` (cross-platform Linux/macOS/Windows; wrapped by `install.sh` / `rollback.sh`)
- `tests/*.test.mjs` (`node --test tests/*.test.mjs`)

## Done when

- `node --test tests/*.test.mjs` passes (15/15 behavioral tests).
- `herdr-app check mods/chat-layout` passes on Linux, macOS, and Windows.
- Coding agents open in full-width Chat view with native probe data, collapsible Work Blocks, inline images, and sticky auto-scroll; plain shells and non-agent OSC 7501 programs open in full-width native Terminal view and stay excluded from `DIRECT MESSAGES`.
- `Terminal` / `Chat` and `Ctrl+Shift+\` toggle exclusively (`feed` XOR `thread`).
- `python3 install.py` creates a timestamped backup, preserves `mods/chat/`, merges only `layout:chat` into `keys.json`, and rolls back cleanly with `python3 rollback.py`.

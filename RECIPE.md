# Chat Layout (Exclusive Full-Width Agent Chat ↔ Native Terminals)

A theme-aware workspace for `herdr-app` backed by `herdr-core (hc)` where spaces act as channels, coding agents (`program.agent === true`) open in full-width native-enriched Chat view with Ovis-inspired collapsible work blocks, dynamic `/` slash commands, inline images, and a scrollable right-hand Artifact Sidebar, while plain terminals open in full-width interactive native Terminal view (`feed` XOR `thread`).

## What you see

1. **Top bar (39px)**: title on the left, Command Palette pill in the center, and **Theme** (`auto` badge when following OS appearance) and **Mode** switcher buttons on the right.
2. **Sidebar (210px, resizable 160–360px)**: `Launch team` header with `+`, `All activity` blocked count (real agents only), `CHANNELS & TABS` (active channel tabs and live `↳` sub-agents with 2-click `✕`), `DIRECT MESSAGES` (real coding agents with unique address badges, nested `↳` sub-agents, and 2-click `✕`), and footer counts.
3. **Full-width Chat feed (`feed`, shown for agents or manual `Chat` override)**:
   - Aligned `46px` top header row with `End`, `Close tab`, sticky `↓ 최신` / `↓`, refresh, vertical divider, and fixed-width `[ Chat | Term ]` segmented toggle pinned at the far right (`20px` subtitle strip underneath).
   - Tab/sub-agent switcher strip with `↗` open/peek and 2-click `✕`.
   - Status bar strip (`AGY native` / `Codex` / `OmO`, model, mode, context %, quotas, MemFS, goal/plan badge) and clickable `Todo`, `Subagents`, `Artifacts & Images` drawers.
   - Scrollable merged-turn Markdown conversation with collapsible Work Blocks (`reads · edits · commands · tools`), inline cached PNG/JPG/WebP images, and artifact links.
   - Multi-line composer with `+ Attach`, `/` slash command button & live autocomplete popover, drag-and-drop attachment chips, and `To` target bar.
4. **Full-width Native Terminal pane (`thread`, shown for plain terminals or manual `Term` override)**:
   - Aligned `46px` top header row with `# channel`, `TERMINAL` badge, **`/`** slash command picker button (for supported agent CLIs), `End`, `Close tab`, `+`, vertical divider, and the exact same fixed-width `[ Chat | Term ]` toggle at the far right (`45px` tab/sub-agent strip underneath).
5. **Right-hand Artifact Sidebar (`artifact-pane`, hidden by default, resizable 300–840px)**:
   - Opens automatically when clicking any artifact link or `Artifacts & Images` entry; vertically scrollable Markdown/JSON viewer with **`⤢ 모달`** (pop out to dialog), `↻` reload, and `✕` close. Modal viewer includes **`◫ 사이드바`** to dock back.
6. **Multi-Machine Agent & Terminal Launcher dialog (`role: "launcher"`)**:
   - Opened from any `+` button or `Mode → Launch agent`: pick a connected `hc` machine, choose `+ 새 스페이스` or an existing space (+ optional folder), and launch any installed agent (`knownAgents({ on: machine })`) or a plain terminal.
7. **Answer & Approval Card (`ui/answer-card.js`) + Sidebar `NEEDS ANSWER`**:
   - Detects unanswered `ask_question` tool calls (AGY), numbered TUI selection menus, `(y/n)` confirmations, and `blocked` status; sends answers via `hc keys` or `--force` composer input.

## Built from

- `layouts/chat.json` (`theme: { light: "paper", dark: "tokyo-night" }`, `feed` XOR `thread`, resizable `artifact-pane`)
- `mods/chat-layout/` (`main.js`, `lib/`, `providers/`, `ui/`, every source file ≤250 pure LOC)
- `keys.chat.json` (`layout:chat` bindings; `ctrl-shift-\` routes through `chat-layout.toggle-thread`)
- `themes/tokyo-night.json` (copied only when missing)
- `install.py` / `rollback.py` (cross-platform Linux/macOS/Windows, supports `--install-app`; wrapped by `install.sh` / `rollback.sh`)
- `tests/*.test.mjs` (`node --test tests/*.test.mjs`)

## Done when

- `node --test tests/*.test.mjs` passes.
- `herdr-app check mods/chat-layout` passes on Linux, macOS, and Windows.
- `[ Chat | Term ]` sits at identical top-right coordinates in both Chat and Terminal views.
- `/` slash commands load dynamically in both Chat composer autocomplete and Terminal `/` picker.
- Artifacts open in the scrollable right-hand sidebar and switch cleanly to/from modal view.
- `python3 install.py` creates a timestamped backup, preserves `mods/chat/`, merges only `layout:chat` into `keys.json`, and rolls back cleanly with `python3 rollback.py`.

# herdr-chat-layout

Neutral, portable chat + native terminal layout and mod for **`herdr-app`** powered by **`herdr-core (hc)`**.

## Features

- **Answer & Approval Card (`NEEDS ANSWER`)**: surfaces unanswered `ask_question` prompts (from AGY transcripts) plus numbered TUI menus and `(y/n)`/`[Y/n]` confirmations directly above the composer with 1-click option buttons (`hc keys`), quick keys (`Enter`, `y`, `n`, `Esc`, `Ctrl+C`), and a clickable **`NEEDS ANSWER`** section in the sidebar.
- **Multi-Machine Agent & Terminal Launcher**: click any **`+`** button (sidebar, Chat tab strip, Terminal header) or **Mode → Launch agent** to choose which connected **`hc`** machine runs the new agent or plain terminal, select a new or existing space + optional working folder, and pick from that machine's live installed agents (`knownAgents({ on: machine })`).
- **Pixel-Locked `[ Chat | Term ]` Exclusive Toggle**: coding agents (`program.agent === true`) open in full-width Chat view, while plain shells and non-agent OSC 7501 programs default to full-width interactive native Terminal view and stay excluded from `DIRECT MESSAGES`. Both headers share the exact same top row (`46px`) with a fixed-width segmented `[ Chat | Term ]` toggle pinned to the far right (separated by a divider from `End` / `Close tab`), so flipping views never shifts the toggle under your cursor.
- **Dynamic `/` Slash Commands (Chat & Terminal)**: discovers built-in commands plus host and project skills/prompts/commands (`AGY`, `Codex`, `OmO`, `Claude`) dynamically on both local and remote `hc` machines. Type `/` (or click `/`) in the Chat composer for live autocomplete (`↑↓` select, `Tab` insert, `Enter` run, `Esc` close), or click `/` in the Terminal header to send a slash command directly to the active terminal.
- **Scrollable Artifact Sidebar + Modal Switch**: clicking an artifact link or `Artifacts & Images` entry opens a resizable, vertically scrollable right-hand Artifact Sidebar (`artifact-pane`). Switch anytime between **`⤢ 모달`** (dialog) and **`◫ 사이드바`** (docked panel), reload with `↻`, or close with `✕`.
- **Ovis-Inspired Merged Turns & Collapsible Work Blocks**: groups consecutive tool steps under assistant turns with categorized summaries (`reads`, `edits`, `commands`, `tools`). Active work blocks open live; completed work blocks fold cleanly before the final answer and expand on click.
- **Native 3-Provider Probes (`AGY` → `Codex` → `OmO`)**:
  - **AGY-native** (`providers/agy_probe.py`, `agy_transcript.py`, `agy-screen.js`): physical-order rewind/duplicate reduction, `<USER_REQUEST>` envelope unwrapping, `media[]` inline images, `transcript_full.jsonl` resolution, `update_steps` checklist, `statusline-last.json` + quota caches (`G5h`, `G7d`, `3P7d`, `codex 7d`, `claude 7d`), MemFS, `.omo/ulw-loop` goal, `.omo/boulder.json` plan, live `Swarm`/`Agent` screen parsing, and `brain/<convId>/` + `scratch/` Artifacts & Images drawer.
  - **Codex-native** (`providers/codex_probe.py`): `~/.codex/sessions/` rollout JSONL turns, tool calls, `input_image`, `token_count` context %, and rate limits.
  - **OmO-native** (`providers/omo_probe.py`): `.omo/ulw-loop/` goals, `.omo/boulder.json` plan, `.omo/dags/runs/`, MemFS, and OmO project task state.
- **Status Bar & Inspector Drawers**: displays model, mode, context %, quotas, MemFS badge, and clickable `Todo`, `Subagents`, and `Artifacts & Images` drawers.
- **Sticky Auto-Scroll**: follows new output automatically while near the bottom and respects manual scroll-up by surfacing a highlighted `↓ 최신` button.
- **System Theme Follow + Dark/Light Switcher**: ships with `"theme": { "light": "paper", "dark": "tokyo-night" }`. Use top-bar **Theme** (`System` / `Dark` / `Light` CAS on `settings.json`) and **Mode** switchers live.
- **Inline Images & File Attachments**: caches Markdown, `file://`, native `media[]`, HTTPS, and local/remote images under `data/chat-layout/img-cache/`; attaches files via `+ Attach` (`pickFiles`) or drag-and-drop (`on_drop`), uploading to remote hosts via `hc put --json`.
- **Safe 2-Click Close & Kill Controls**: `End`, `Close tab`, pane `✕`, and sidebar/chip `✕` require a second click within 4 seconds.
- **Cross-Platform Safe Install & Rollback**: `python3 install.py` (with optional `--install-app`) creates a timestamped backup, preserves `mods/chat/` and host `keys.json` bindings (merging only `"layout:chat"`), saves a standalone rollback script under `.backups/`, runs `herdr-app check`, and automatically rolls back on failure.

## Install

### Option 1: All-in-One (`herdr-app` + `herdr-core` + `herdr-chat-layout`)

Installs the official **`herdr-app`** desktop app (which bundles **`herdr-core (hc)`**), clones this repository, installs the layout with backup, and checks the mod:

**macOS / Linux:**

```sh
curl -fsSL https://releases.herdr.dev/app/install.sh | sh && \
git clone https://github.com/islee23520/herdr-chat-layout.git && \
cd herdr-chat-layout && \
python3 install.py && \
herdr-app do layout.switch '{"name":"chat"}'
```

**Windows (PowerShell):**

```powershell
irm https://releases.herdr.dev/app/install.ps1 | iex
git clone https://github.com/islee23520/herdr-chat-layout.git
cd herdr-chat-layout
python install.py
herdr-app do layout.switch '{"name":"chat"}'
```

### Option 2: Already Cloned (auto-install `herdr-app` if missing)

```sh
python3 install.py --install-app
```

On Windows, use `python install.py --install-app`.

### Option 3: `herdr-app` Already Installed

```sh
git clone https://github.com/islee23520/herdr-chat-layout.git
cd herdr-chat-layout
python3 install.py
herdr-app do layout.switch '{"name":"chat"}'
```

On Linux/macOS, `./install.sh` wraps `python3 install.py`.

## Rollback

```sh
python3 rollback.py
```

Or run the standalone backup copy stored inside your `herdr-app` home:

```sh
python3 "$HOME/.config/herdr-app/.backups/herdr-chat-layout-rollback.py"
```

On Linux/macOS, `./rollback.sh` wraps `python3 rollback.py`.

## Tests

```sh
node --test tests/*.test.mjs
```

## Keyboard Shortcuts (`layout:chat`)

| Shortcut | Action |
| --- | --- |
| `Enter` | Send message (or run highlighted `/` command when slash menu is open) |
| `Tab` | Insert highlighted `/` command into composer when slash menu is open |
| `↑` / `↓` | Move selection inside `/` slash menu when open |
| `Shift+Enter` | Insert newline |
| `Esc` | Close `/` menu (if open) or blur composer |
| `Alt+Shift+↑` / `Alt+Shift+↓` | Previous / next agent |
| `Alt+[` / `Alt+]` or `Ctrl+Shift+Tab` / `Ctrl+Tab` | Previous / next tab or sub-agent in active channel |
| `Ctrl+Shift+PgUp` / `Ctrl+Shift+PgDn` | Previous / next space (channel) |
| `Ctrl+Shift+I` | Focus chat composer |
| `Ctrl+Shift+\` | Flip exclusively between full-width Chat and full-width Terminal |

## Mobile Access (Tailscale / Doriterm Mesh)

- **Doriterm mobile/web (no open ports)**: run `doriface-host pair` on any mesh host and open `https://app.doriterm.com/pair` (or scan the QR code) to access connected `hc` agents over an E2EE relay.
- **Herdr Mobile app (iOS/iPad/Android) + Tailscale SSH**: connect over Tailscale SSH to one host for Inbox + Compose chat access across connected `hc` machines.
- Note: `herdr-app` GPUI mods run on the desktop app only.

## Repository Layout

- `layouts/chat.json` — exclusive Chat/Terminal layout + hidden-by-default `artifact-pane` right sidebar
- `mods/chat-layout/main.js` — mod entry point and lifecycle orchestration
- `mods/chat-layout/lib/` — channels, controller, launcher, transcript work blocks, sticky scroll, slash catalog, media cache, composer actions, settings CAS
- `mods/chat-layout/providers/` — `agy_probe.py`, `agy_transcript.py`, `agy-screen.js`, `codex_probe.py`, `omo_probe.py`, `slash_probe.py`, `index.js`
- `mods/chat-layout/ui/` — top bar, sidebar, feed bar, thread/terminal header, status/inspector drawers, messages, answer card, composer, slash menu/overlay, launcher dialog, image/artifact viewers
- `tests/` — behavioral unit tests (`node --test tests/*.test.mjs`)
- `themes/tokyo-night.json` — default dark theme (installed only if missing)
- `keys.chat.json` — `layout:chat` shortcuts merged into `keys.json`
- `install.py` / `rollback.py` (plus `install.sh` / `rollback.sh`) — cross-platform backup-first installer (with optional `--install-app`) and standalone rollback
- `LICENSE` — Apache License 2.0

## Attribution & License

- Licensed under the **Apache License 2.0** (see [`LICENSE`](LICENSE)).
- Adapted from [`herdrdev/herdr-layout-examples`](https://github.com/herdrdev/herdr-layout-examples) (`chat` example, Apache-2.0).
- Work-block grouping, sticky scroll-follow, and transcript parsing patterns inspired by [`ovis-sh/ovis`](https://github.com/ovis-sh/ovis) (MIT License).
- `themes/tokyo-night.json` uses the Tokyo Night color palette (MIT License, Enkia).

# herdr-chat-layout

Neutral, portable chat + native terminal layout and mod for **`herdr-app`** powered by **`herdr-core (hc)`**.

## Features

- **Exclusive Full-Width Chat ↔ Terminal Toggle**: coding agents (`program.agent === true`) open in full-width Chat view, while plain shells and non-agent OSC 7501 programs default to full-width interactive native Terminal view and stay excluded from `DIRECT MESSAGES`. Use the `Terminal` / `Chat` buttons or `Ctrl+Shift+\` to flip exclusively between Chat and Terminal (`feed` XOR `thread`).
- **Ovis-Inspired Merged Turns & Collapsible Work Blocks**: groups consecutive tool steps under assistant turns with categorized summaries (`reads`, `edits`, `commands`, `tools`). Active work blocks open live; completed work blocks fold cleanly before the final answer and expand on click.
- **Native 3-Provider Probes (`AGY` → `Codex` → `OmO`)**:
  - **AGY-native** (`providers/agy_probe.py`, `agy_transcript.py`, `agy-screen.js`): physical-order rewind/duplicate reduction, `<USER_REQUEST>` envelope unwrapping, `media[]` inline images, `transcript_full.jsonl` resolution, `update_steps` checklist, `statusline-last.json` + quota caches (`G5h`, `G7d`, `3P7d`, `codex 7d`, `claude 7d`), MemFS, `.omo/ulw-loop` goal, `.omo/boulder.json` plan, live `Swarm`/`Agent` screen parsing, and `brain/<convId>/` + `scratch/` Artifacts & Images drawer.
  - **Codex-native** (`providers/codex_probe.py`): `~/.codex/sessions/` rollout JSONL turns, tool calls, `input_image`, `token_count` context %, and rate limits.
  - **OmO-native** (`providers/omo_probe.py`): `.omo/ulw-loop/` goals, `.omo/boulder.json` plan, `.omo/dags/runs/`, MemFS, and OmO project task state.
- **Status Bar & Inspector Drawers**: displays model, mode, context %, quotas, MemFS badge, and clickable `Todo`, `Subagents`, and `Artifacts & Images` drawers with zoomable `image-viewer` and Markdown `artifact-viewer`.
- **Sticky Auto-Scroll**: follows new output automatically while near the bottom and respects manual scroll-up by surfacing a highlighted `↓ 최신` button instead of yanking back down.
- **System Theme Follow + Dark/Light Switcher**: ships with `"theme": { "light": "paper", "dark": "tokyo-night" }` so `herdr-app` follows OS appearance automatically. Use top-bar **Theme** (`System` / `Dark` / `Light` CAS on `settings.json`) and **Mode** switchers live.
- **Inline Images & File Attachments**: detects Markdown images, `file://` URIs, native `media[]`, HTTPS URLs, and local/remote paths; caches under `data/chat-layout/img-cache/`; attaches files via `+ Attach` (`pickFiles`) or drag-and-drop (`on_drop`), uploading to remote hosts via `hc put --json`.
- **Safe 2-Click Close & Kill Controls**: `End` (`terminal.kill`), `Close tab` (`tab.close`), pane `✕` (`pane.close`), and sidebar/chip `✕` require a second click within 4 seconds.
- **Cross-Platform Safe Install & Rollback**: `python3 install.py` (Linux/macOS/Windows; wrapped by `./install.sh`) creates a timestamped backup, preserves `mods/chat/` and host `keys.json` bindings (merging only `"layout:chat"`), saves a standalone rollback script under `.backups/`, runs `herdr-app check`, and automatically rolls back on failure.

## Install

Linux / macOS / Windows (recommended, cross-platform):

```sh
git clone <repo-url>
cd herdr-chat-layout
python3 install.py
```

On Windows, use `python install.py`. On Linux/macOS, `./install.sh` wraps `python3 install.py`.

Switch to the layout in `herdr-app`:

```sh
herdr-app do layout.switch '{"name":"chat"}'
```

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
| `Enter` | Send message (and attachments) to selected target (`hc send`; `--force` when `blocked`) |
| `Shift+Enter` | Insert newline |
| `Esc` | Blur chat composer |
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

- `layouts/chat.json` — exclusive full-width chat/terminal layout (`theme: { light: "paper", dark: "tokyo-night" }`)
- `mods/chat-layout/main.js` — mod entry point and lifecycle orchestration
- `mods/chat-layout/lib/` — channel classification, transcript work blocks, sticky scroll, media cache, composer actions, settings CAS, controller
- `mods/chat-layout/providers/` — `agy_probe.py`, `agy_transcript.py`, `agy-screen.js`, `codex_probe.py`, `omo_probe.py`, `index.js`
- `mods/chat-layout/ui/` — top bar, sidebar, feed bar, thread/terminal header, status/inspector drawers, messages, composer, image/artifact viewers
- `tests/` — behavioral unit tests (`node --test tests/*.test.mjs`)
- `themes/tokyo-night.json` — default dark theme (installed only if missing)
- `keys.chat.json` — `layout:chat` shortcuts merged into `keys.json`
- `install.py` / `rollback.py` (plus `install.sh` / `rollback.sh`) — cross-platform backup-first installer and standalone rollback
- `LICENSE` — Apache License 2.0

## Attribution & License

- Licensed under the **Apache License 2.0** (see [`LICENSE`](LICENSE)).
- Adapted from [`herdrdev/herdr-layout-examples`](https://github.com/herdrdev/herdr-layout-examples) (`chat` example, Apache-2.0).
- Work-block grouping, sticky scroll-follow, and transcript parsing patterns inspired by [`ovis-sh/ovis`](https://github.com/ovis-sh/ovis) (MIT License).
- `themes/tokyo-night.json` uses the Tokyo Night color palette (MIT License, Enkia).

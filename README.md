# herdr-chat-layout

Neutral, portable chat + native terminal layout and mod for **`herdr-app`** powered by **`herdr-core (hc)`**.

## Features

- **Automatic Agent Chat vs. Plain Terminal mode**: coding agents (`program.agent === true`) open in the live Markdown chat interface, while plain terminals (shells, editors, CLI utilities, and non-agent OSC 7501 programs) automatically render as full-width interactive native terminals. Manual `Chat view` / `Terminal view` toggles let you override any tab.
- **System theme follow + Dark/Light switcher**: ships with `"theme": { "light": "paper", "dark": "tokyo-night" }` so `herdr-app` follows OS appearance automatically. Click the top-bar **Theme** button to switch between `System` / `Dark` / `Light` appearance modes and choose your preferred dark and light themes live.
- **Top-bar Mode / Layout switcher**: click **Mode** in the top bar to switch layouts, toggle the live terminal pane, open `new-chat`, Herdr Settings, or the Command Palette.
- **Live Markdown responses & auto-scroll**: reads output via `hc read --lines 140`, strips TUI footers, renders Markdown (`TextView.markdown`), and automatically scrolls to the latest message (plus a manual `↓` button).
- **Inline images & zoom viewer**: detects Markdown images (`![](...)`), `file://` URIs, HTTPS image URLs, and local/remote image paths; caches them under `data/chat-layout/img-cache/` (local copy, remote `hc` base64 fetch, or `curl`) and opens a zoomable lightbox viewer on click.
- **File & image attachments**: click `+ Attach` (`pickFiles`) or drag-and-drop files onto the chat feed/composer to attach files with thumbnail previews. Remote targets upload attachments automatically via `hc put --json` and quote landed paths into `hc send`.
- **Safe 2-click close & kill controls**: `End` (`terminal.kill`), `Close tab` (`tab.close`), pane `✕` (`pane.close`), and chip/sidebar `✕` buttons require a second confirmation click within 4 seconds so live sessions are never terminated by accident.
- **Clear target identity & sub-agents**: shows terminal address badges (`t1`, `remote/t2`, ...), space/tab context, folder, branch, and session title. Lists real coding agents under `DIRECT MESSAGES` and shows all terminal tabs plus nested live `↳` sub-agents under `CHANNELS & TABS` and tab strips.
- **In-composer navigation**: switch agents, tabs, spaces, and toggle live terminals even while focused inside the chat input box.
- **Safe install & rollback**: `./install.sh` creates a timestamped backup, merges only the `"layout:chat"` section into `keys.json`, runs `herdr-app check`, and automatically rolls back if the check fails.

## Install

```sh
git clone <repo-url>
cd herdr-chat-layout
./install.sh
```

Switch to the layout in `herdr-app`:

```sh
herdr-app do layout.switch '{"name":"chat"}'
```

## Rollback

```sh
./rollback.sh
```

To restore a specific backup directory:

```sh
./rollback.sh "$HOME/.config/herdr-app/.backups/herdr-chat-layout-<timestamp>"
```

## Keyboard Shortcuts (`layout:chat`)

| Shortcut | Action |
| --- | --- |
| `Enter` | Send message (and attachments) to selected target (`hc send`; `--force` when `blocked`) |
| `Shift+Enter` | Insert newline |
| `Esc` | Blur chat composer |
| `Alt+Shift+↑` / `Alt+Shift+↓` | Previous / next agent (auto-switches view and keeps composer focus in chat mode) |
| `Alt+[` / `Alt+]` or `Ctrl+Shift+Tab` / `Ctrl+Tab` | Previous / next tab or sub-agent in active channel |
| `Ctrl+Shift+PgUp` / `Ctrl+Shift+PgDn` | Previous / next space (channel) |
| `Ctrl+Shift+I` | Focus chat composer |
| `Ctrl+Shift+\` | Toggle live terminals (`thread`) pane or return from full terminal view to chat |

## Mobile Access (Tailscale / Doriterm Mesh)

- **Doriterm mobile/web (no open ports)**: run `doriface-host pair` on any mesh host and open `https://app.doriterm.com/pair` (or scan the QR code) to access every `hc` agent in your mesh over an E2EE relay.
- **Herdr Mobile app (iOS/iPad/Android) + Tailscale SSH**: install the Herdr mobile app and connect over Tailscale SSH to one host to get an Inbox + Compose chat-style input for all connected `hc` machines.
- Note: `herdr-app` GPUI mods (including `mods/chat-layout`) run on the desktop app only. For a phone-friendly web chat matching this layout over Tailscale, run a lightweight loopback/Tailscale-only web bridge backed by `hc ls` / `hc read` / `hc send`.

## Repository Layout

- `layouts/chat.json` — layout definition (`theme: { light: "paper", dark: "tokyo-night" }`)
- `mods/chat-layout/mod.json` — mod manifest (`focusable: true`)
- `mods/chat-layout/main.js` — chat UI, plain-terminal auto-switching, theme/appearance switcher, inline images, attachments, safe close/kill controls
- `themes/tokyo-night.json` — default dark theme (installed only if missing)
- `keys.chat.json` — `layout:chat` shortcuts merged cleanly into `keys.json`
- `install.sh` / `rollback.sh` — backup-first installer and rollback script
- `LICENSE` — Apache License 2.0

## Attribution & License

- Licensed under the **Apache License 2.0** (see [`LICENSE`](LICENSE)).
- Adapted from [`herdrdev/herdr-layout-examples`](https://github.com/herdrdev/herdr-layout-examples) (`chat` example, Apache-2.0). Major modifications include dark/system theme switching, live Markdown response streaming with auto-scroll, automatic native rendering for non-agent terminals, inline image caching & lightbox viewer, file attachments (`pickFiles`, `on_drop`, `hc put`), 2-click safe close/kill controls, in-composer shortcuts, and safe install/rollback scripts.
- `themes/tokyo-night.json` uses the Tokyo Night color palette (MIT License, Enkia).

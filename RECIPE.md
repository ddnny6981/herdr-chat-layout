# Chat Layout (Agent Chat + Native Plain Terminals)

A theme-aware workspace for `herdr-app` where spaces act as channels, coding agents (`program.agent === true`) open in a live Markdown chat interface with inline images and file attachments, plain terminals automatically render as full interactive native terminals, sub-agents nest under their parents, and the side-by-side live terminal pane toggles on demand.

## What you see

1. **Top bar (39px)**: title on the left, Command Palette pill in the center, and **Theme** (with `auto` badge when following system appearance) and **Mode** switcher buttons on the right.
2. **Sidebar (210px, resizable 160–360px)**: `Launch team` header with `+` new-tab button, `All activity` blocked count (real agents only), `CHANNELS & TABS` (expands active channel tabs and live `↳` sub-agents with 2-click `✕`), `DIRECT MESSAGES` (real coding agents with unique address badges, nested `↳` sub-agents, and 2-click `✕`), and footer counts.
3. **Chat feed (flex weight 1, min 340px, shown for agents)**: channel header with optional `Terminal view` override button, `End`, `Close tab`, `↓` scroll-to-bottom, `↻` refresh, and `Terminals` / `Show terminals` toggle; horizontal tab/sub-agent switcher strip with `↗` open/peek and 2-click `✕`; scrollable Markdown conversation bubbles (`hc read --lines 140`) with inline image thumbnails and auto-scroll; bottom multi-line composer with `+ Attach`, drag-and-drop attachment chips, and `To` target identity bar.
4. **Thread / plain-terminal pane (flex weight 1.6, min 320px)**:
   - Side-by-side mode (chat visible): compact `Thread` header showing focused target, `Live terminals` dot, and `✕` close button above the active tab's terminals.
   - Full-width plain-terminal mode (`feed` hidden automatically for non-agent tabs): 92px header with `# channel`, `TERMINAL` badge, `Chat view` override button, `End`, `Close tab`, `+`, and a scrollable tab/sub-agent chip strip above the native interactive terminal.

## Built from

- `layouts/chat.json` (`theme: { light: "paper", dark: "tokyo-night" }`, resizable `body` row, 92px `thread-title`)
- `mods/chat-layout/` (roles: `top`, `sidebar`, `feed`, `thread`, `pane`, `switcher`, `image-viewer`)
- `keys.chat.json` (`layout:chat` bindings; `ctrl-shift-\` routes through `chat-layout.toggle-thread`)
- `themes/tokyo-night.json` (copied only when missing)
- Uses `spaces()`, `agents()`, `panes()`, `terminals()`, `focused()`, `layout()`, `layouts()`, `theme()`, `themes()`, `settings()`, `shared()`/`setShared()`, `nextCommand()`, `checking()`, `openOverlay()`/`closeOverlay()`, `appHome()`, `home()`, `pickFiles()`, `readTextFile()`, `writeTextFile()`, `hc()`, `exec()`, `run()`, `fs/promises`, and `TextView.markdown()`.

## Done when

- `herdr-app check mods/chat-layout` passes.
- Selecting a coding agent shows the chat feed; selecting a plain shell or non-agent program automatically renders the real interactive terminal full-width.
- Non-agent OSC 7501 programs are excluded from `DIRECT MESSAGES`.
- `System` / `Dark` / `Light` appearance switching updates `settings.json` safely via `readTextFile`/`writeTextFile` CAS.
- Inline images cache under `data/chat-layout/img-cache/` and open in the zoomable `image-viewer` dialog; attachments upload via `hc put --json` for remote targets.
- `./install.sh` creates a timestamped backup and merges only `layout:chat` into `keys.json`; `./rollback.sh` restores cleanly.

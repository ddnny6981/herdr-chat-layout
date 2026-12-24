# Changelog

All notable changes to `herdr-chat-layout` are documented in this file.

## [0.0.1] - 2026-12-24

Initial tagged release (`v0.0.1`) of `herdr-chat-layout` for **`herdr-app`** + **`herdr-core (hc)`** across Linux, macOS, and Windows.

### Feature Overview

- **Unified Bottom Statusline Bar (Chat & Terminal Modes)**:
  - Renders a consistent bottom statusline bar across both full-width **Chat** (`feed`) and full-width **Terminal** (`thread-status`) views.
  - Displays provider badge (`AGY native` / `Codex` / `OmO`), active model (1-click jump to `⚙` config), cycle/approval mode, context window %, quota badges (`G5h`, `G7d`, `3P7d`, `codex 7d`, `claude 7d`), active `⚡ ULW` / mode keywords, `swarm`, `goal`, `plan`, `dag`, `mem` badges, and active todo preview.
  - Automatically falls back to `settings.json`, `cache/agy-usage.json`, and `omo-native-surface` state when AGY's TUI `statusLine` is disabled.
- **Right-Sidebar `Overview` (`홈`) Home Tab & Multi-Tool Inspector (`artifact-pane`)**:
  - Defaults to `홈` (`Overview`), aggregating every inspector card except `Diff`: Model & TUI Config, Goal/Plan/Todos, Subagents & `hc` Lanes, Swarm status, Git/Worktrees/PRs/Issues summary, and Artifacts & Images.
  - Dedicated **`Git`** tab (`providers/git_probe.py`, `lib/git-state.js`, `ui/git-panel.js`): visual commit history & ASCII/Unicode branch graph (`●`, `│`, `╱`, `╲`), Git worktrees with 1-click tab/space open, and live GitHub Pull Requests & Issues (`gh`) with 1-click composer quote (`↩ 채팅 인용`).
  - Dedicated **`⚙` Config** tab (`providers/config_probe.py`, `ui/config-panel.js`): atomic GUI editing of local and remote `AGY`, `Codex`, `OmO`, and `Claude` settings (models, reasoning/effort, approval policy, planner/executor presets).
  - Dedicated **`Diff`**, **`Swarm`**, **`Sub`**, **`Todo`**, and **`Art`** tabs plus instant unified search.
- **Direct-Bot External Messenger & Slack Thread Hub**:
  - Auto-detects an optional local/remote direct-bot channel (`~/.dori`) without hardcoded bot names or hostnames.
  - Isolates external Slack/Discord thread conversations from pure Direct chat (`lib/dori-threads.js`), resolving raw Slack channel/user IDs and inline `<@U...>` / `<#C...>` tags into real `#channel` and `@user` names, thread timestamps, and root thread topics (`providers/dori_names.py`).
  - Dedicated right-sidebar Slack & External Messenger Hub (`ui/dori-sidebar-panel.js`) when viewing the direct-bot channel, supporting 1-click thread isolation, direct external thread replies, and internal thread-bound discussions.
- **Composer Reliability, Bidirectional Draft Sync & Keyboard Navigation**:
  - Reliable **`Enter` to send** and **`Shift+Enter` for newline** across macOS, Linux, and Windows (`lib/shortcuts.js` isolates per-chord `cx.bind_keys`, omits macOS-incompatible chords, and re-binds automatically when `keys.json` reloads), plus immediate `on_mouse_down` `Send` button dispatch and `--force` user delivery so terminal prompt drafts never stall sends.
  - **`Alt+1..9`** direct tab switching, **`Alt+Shift+↑/↓`** root-agent cycling (excluding live child sub-lanes while their parent lane is alive), **`Alt+[/]`** tab cycling, **`Ctrl+Shift+PgUp/PgDn`** space cycling, and **`Ctrl+Shift+\`** Chat/Terminal flip.
  - Navigation and sync loops run on the always-mounted `top` bar role so shortcuts and top-bar quick-workspace monograms remain active even when the left sidebar is collapsed (`◧`).
  - Per-session draft isolation with live Terminal-to-Chat draft banner (`가져오기`), `@` workspace file autocomplete (`providers/file_probe.py`), dynamic `/` slash command catalog (`providers/slash_probe.py`), clipboard image paste, drag-and-drop remote upload (`hc put`), and optional voice input (`lib/voice.js`).
- **Workspace & Sub-Lane Topology + `move-to` Mod Integration**:
  - Distinct workspaces sharing a machine stay separated by workspace folder (`splitSpaceWorkspaces`), while live `hc` child sub-lanes fold strictly under their parent lane (`hasLiveAnchoredParent`) without splitting into duplicate top-level spaces or agent navigation stops.
  - Native integration with installed `move-to` / `tab-move` overlay mods (`lib/move-to.js`, `Ctrl+Shift+M`, header `Move` button, and right-click context menus) plus drag-and-drop tab/pin reordering.
- **OS-Safe Window Chrome & Cross-Platform Parity (Linux, macOS, Windows 11)**:
  - Reserves zoom-aware macOS traffic-light clearance (`traffic_lights: [12, 13]` + `computeTopBarChrome`) and renders native-action minimize/maximize/close controls on Windows and Linux.
  - UTF-8 clean Python probes (`-B -X utf8`, zero `.pyc` bytecode), Windows Store Python stub avoidance, and automatic Git repository inference when a terminal starts in `$HOME` / `%USERPROFILE%`.

# Changelog

All notable changes to Legion CLI are documented here. Format follows [Keep a Changelog](https://keepachangelog.com/) and versions follow [SemVer](https://semver.org/).

## Unreleased

### Added

- **Automatic self-learning agent harness, loops, and knowledge graph**: Legion now automatically learns per project and per session across any AI provider or model. On every turn close, a deterministic extractor (with an optional LLM distiller hook) records `error -> fix` pairs, `CO_MODIFIED` file clusters, tool reliability stats, and user preferences/corrections into a persistent graph under `~/.legion/learning/`. Before each turn, relevant insights and `LEGION.md` memory are queried via spreading activation and injected into the system prompt as `<legion_learning>`.
- **Learning inspection tools & commands**: added the `learning` tool (`query`, `record`, `stats`, `clear`), the `/learning` slash command, and `/stats` in the TUI alongside `/status` with a live **Self-Learning • Active (auto)** section.
- **Built-in HyperFrames skills**: bundled `hyperframes`, `hyperframes-cli`, `hyperframes-registry`, `media-use`, `reverse-any-video`, and `style-sampling` into the CLI built-in skills registry (with local `~/.agents/skills/` overrides preserved).
- **Curated TUI themes**: added `legion-midnight`, `legion-aurora`, and `legion-ember` themes with dark and light variants.
- **Fullscreen dialogs**: the dialog system now supports a `fullscreen` size alongside `medium`, `large`, and `xlarge`. Fullscreen dialogs fill the entire terminal (any zoom, reactive to resize) with no width cap or dimmed backdrop padding. Exposed to plugins through the `TuiDialogStack` API.
- **TUI components ported from opencode v2.2.6**: `shimmer-text`, `masked-text`, `one-cell-spinner`, `retry-provider`, `tab-pulse`, and `title-shimmer`, with their dependencies (`one-cell-motion`, `subcell`, `string-width`, `record`, `tool-display`). Available as building blocks for shimmer, pulse, and animation effects.
- **Spinner shimmer**: the `Spinner` TUI component accepts an optional `shimmer` color and renders its label with a sweeping shimmer animation when provided; existing callers are unaffected.
- **/stats poster**: the usage-stats dialog (tokens, streak, active days, sessions, activity calendar) now renders as a full-page, centered poster with the calendar glyph geometry pinned so month labels stay aligned at any terminal size.
- **OpenCode Zen header alignment**: requests to the `opencode` provider now send the upstream-compatible header set (`x-opencode-session-id`, `x-opencode-session`, `x-opencode-client`, session affinity/user-agent) so authenticated accounts with free quota get 200 responses instead of rejected requests.

### Fixed

- **Autocomplete description clipping**: `/` autocomplete now normalizes whitespace and cleanly truncates long skill and command descriptions with `…` to fit the popup width instead of clipping mid-word.
- **TUI & theme polish**: refined `legion` and `legion-og` themes (neutral `#000000` dark base on `legion`, improved contrast and semantic diff/status colors), grouped Legion themes in `/theme` with active badges and key hints, added a quick-actions hint bar on the home screen, polished sidebar/footer spacing, updated the MCP auth hint to `legion mcp auth`, and removed the `legion.ai` pricing link from retry actions.
- Stats dialog width/height no longer cap at 110 columns or center in a small modal; it fills the whole terminal window.
- Activity calendar month labels no longer drift out of alignment with calendar columns during layout or terminal resize.
- Corrected `flex-start` alignment values for the OpenTUI box/scrollbox props in the stats dialog.
- npm publish CI (`build-and-publish.yml`) now upgrades npm to a version compatible with OIDC trusted publishing, addressing `EOTP` failures from token-only auth in GitHub Actions. Publishing still requires configuring trusted publishers for the `@legioncli/*` packages on npmjs.com (or a valid publish token).

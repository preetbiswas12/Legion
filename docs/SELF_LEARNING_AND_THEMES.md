# Self-Learning Harness, TUI Polish & HyperFrames Skills

## Automatic Self-Learning (Provider-Agnostic)

Legion automatically learns from every turn and session—regardless of which AI provider or model is active—with no setup or toggle commands required.

### How It Works

1. **Always-On Capture**: `KilocodeBootstrap.init()` starts `LegionLearning.init(...)` on startup, subscribing to turn lifecycle and tool execution events (`session.turn.open`, `message.part.updated`, `session.turn.close`).
2. **Knowledge Graph (`~/.legion/learning/<project-hash>.json`)**:
   - **Nodes**: `file`, `error`, `fix`, `pattern`, `tool`, `preference`, `session` (scoped to either `project` or `session`).
   - **Edges**: `CAUSED_BY`, `FIXED_BY`, `CO_MODIFIED`, `FAILED_WITH`, `SUCCEEDED_WITH`, `PREFERS`, `RELATES_TO`.
   - **Tool Stats**: tracks `calls`, `successes`, `failures`, `totalMs`, and `lastError` per tool.
3. **Hybrid Learning Loop**:
   - **Deterministic extraction** runs automatically at turn close with zero extra LLM calls: links `error -> fix` pairs, `CO_MODIFIED` file clusters, tool failure rates, and emotion-weighted user preferences/corrections.
   - **Optional LLM distillation** (`registerLlmDistiller`) allows any active provider to contribute higher-level `pattern` nodes.
4. **Pre-Turn Context Injection**:
   - Before every LLM call, `LegionSessionPrompt.learningContext(...)` queries the graph using recency decay and 1-hop spreading activation over the current prompt, active files, and session, then injects a bounded `<legion_learning>` block (alongside `LEGION.md` memory) into the system prompt.

### Inspecting & Managing Learned Data

| Command / Tool | Purpose |
|---|---|
| `/stats` or `/status` | View live **Self-Learning • Active (auto)** node, edge, and tracked-tool counts alongside paths, MCP, LSP, formatters, and plugins |
| `/learning [query\|stats\|clear]` | Query learned insights, view stats, or reset the project learning graph |
| `learning` tool | Programmatic `query`, `record`, `stats`, and `clear` actions available to any model |

## HyperFrames Skills

The following HyperFrames skills are bundled into Legion's built-in skills registry (and remain overridable by user skills in `~/.agents/skills/`):

| Skill | Description |
|---|---|
| `hyperframes` | Create, edit, animate, and render HTML-to-video projects with HyperFrames |
| `hyperframes-cli` | Scaffold, check frames, edit timelines, preview, and render via CLI |
| `hyperframes-registry` | Browse and install ~450 HyperFrames blocks, transitions, titles, and charts |
| `media-use` | Source or create music, SFX, voiceover, images, cutouts, and color grades |
| `reverse-any-video` | Rebuild any video file as an editable HyperFrames project, verified frame by frame |
| `style-sampling` | Produce a new episode in a proven explainer or motion video style |

## TUI & Theme Polish

- **Themes**:
  - Refined `legion` (neutral `#000000` dark base, crisp borders, distinct `primary`/`secondary`/`accent` hues) and `legion-og` (higher-contrast surfaces and semantic diff/status colors).
  - Added 3 curated themes with dark & light modes: `legion-midnight`, `legion-aurora`, and `legion-ember`.
- **Theme Picker (`/theme`)**: Groups Legion themes at the top under `Legion`, marks the active theme, and shows live-preview/apply key hints.
- **Autocomplete (`/`)**: Normalizes whitespace and truncates long skill/command descriptions cleanly with `…` to fit the popup width.
- **Home, Sidebar & Footer**: Added a quick-actions hint bar (`Tab agent · /theme themes · /learning graph`), sidebar left border and `/learning` hint, footer padding, updated MCP auth hint (`legion mcp auth`), and removed the `legion.ai` pricing link from retry dialogs.

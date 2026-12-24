# Self-Learning Harness, TUI Polish & HyperFrames Skills

## Automatic Self-Learning (Provider-Agnostic)

Legion automatically learns from every turn and session—regardless of which AI provider or model is active—with no setup or toggle commands required.

### How It Works

1. **Always-On Capture**: `KilocodeBootstrap.init()` starts `LegionLearning.init(...)` on startup, subscribing to turn lifecycle and tool execution events (`session.turn.open`, `message.part.updated`, `session.turn.close`).
2. **Knowledge Graph (`~/.legion/learning/learning.db`, SQLite)**:
   - Stored per project in a dedicated SQLite database (`projects`, `nodes`, `edges`, `tools`, `outcomes`, `artifacts` tables). Legacy per-project `<project-hash>.json` files are imported automatically on first load and left in place for downgrade safety. Concurrent saves from multiple sessions or the approval CLI are three-way merged inside an immediate SQLite transaction so updates are not clobbered.
   - **Nodes**: `file`, `error`, `fix`, `pattern`, `tool`, `preference`, `session` (scoped to either `project` or `session`).
   - **Edges**: `CAUSED_BY`, `FIXED_BY`, `CO_MODIFIED`, `FAILED_WITH`, `SUCCEEDED_WITH`, `PREFERS`, `RELATES_TO`.
   - **Tool Stats**: tracks `calls`, `successes`, `failures`, `totalMs`, and `lastError` per tool.
3. **Hybrid Learning Loop**:
   - **Deterministic extraction** runs automatically at turn close with zero extra LLM calls: links `error -> fix` pairs, `CO_MODIFIED` file clusters, tool failure rates, and emotion-weighted user preferences/corrections.
   - **Optional LLM distillation** (`registerLlmDistiller`) allows any active provider to contribute higher-level `pattern` nodes.
4. **Pre-Turn Context Injection**:
   - Before every LLM call, `LegionSessionPrompt.learningContext(...)` queries the graph using recency decay and 1-hop spreading activation over the current prompt, active files, and session, then injects a bounded `<legion_learning>` block (alongside `LEGION.md` memory) into the system prompt.
5. **Outcome Feedback**:
   - Retrieved node ids are credited at turn close. Turn outcomes are classified from the close reason (`completed`/`error`/`interrupted`) and tool traces: successful turns bump retrieved node weight, failures decay it, and retrieved nodes gain Laplace-smoothed reliability that adjusts future retrieval ranking. Outcome records are persisted in the graph (capped history) and summarized in `stats.outcomes`.
6. **Maintenance**:
   - File nodes are verified against the working tree (throttled, marking missing files stale and decaying their weight). Turn close consolidates near-duplicate nodes/edges (case/punctuation-insensitive labels), redirects outcome credits, prunes expired session nodes, and removes files that stay missing. `learning` tool action `consolidate` (or `stats.staleNodes`) exposes this.
   - `packages/legion/bench/learning/` provides a cold-vs-warm benchmark harness with isolated homes and multiple fixture suites (arithmetic, string slug, config timeout) to measure learning retention across runs. Warm runs reuse one project workdir and learning home per task family; cold runs isolate each run. Model runs support `--min-pass-rate`, `--baseline`, and `--tolerance` pass/fail gates (failing runs exit non-zero).
   - `bun run bench:learning:gate` is a deterministic offline CI gate wired into `.github/workflows/test.yml`. It validates task suites/fixtures (including that fixture baselines fail before the agent runs) and exercises the persisted learning harness end-to-end: empty cold context, warm retrieval of prior error/fix/preference insights from SQLite, pending artifacts hidden until CLI approval, approved artifact injection, outcome credit to retrieved nodes, and fix artifacts never modifying repository files.
7. **Approval-Gated Artifacts**:
   - Durable artifacts (`memory`, `skill`, `fix`) are proposed as `pending` during turn close (preferences become memory artifacts, `error -> fix` loops become fix artifacts, optional LLM distillation contributes memory/fix artifacts) or explicitly via the `learning` tool's `propose` action.
   - Pending and rejected artifacts are never injected into prompts. Only artifacts explicitly approved by the user are surfaced in `<legion_learning>` when relevant to the current prompt or files.
   - Approval is intentionally outside the agent: the `learning` tool can list (`artifacts`) and propose, but has no approve/reject action. Users run `legion learning approve <id>` or `legion learning reject <id>` in a terminal. Decisions are persisted in SQLite and merged into running sessions so approvals take effect without a restart and are not overwritten by stale in-memory graphs.
   - Fix artifacts are suggestions only and never applied automatically; neither proposal extraction, approval, nor context injection modifies repository files. Applying a fix still requires the normal edit workflow and permissions.

### Inspecting & Managing Learned Data

| Command / Tool | Purpose |
|---|---|
| `/stats` or `/status` | View live **Self-Learning • Active (auto)** node, edge, and tracked-tool counts alongside paths, MCP, LSP, formatters, and plugins |
| `/learning [query\|stats\|consolidate\|artifacts\|clear]` | Query learned insights, view stats, consolidate the graph, list pending/approved artifacts, or reset the project learning graph |
| `legion learning [list] [--status pending\|approved\|rejected] [--kind memory\|skill\|fix] [--json]` | List learned artifacts for the current project (or `--dir <path>`) |
| `legion learning show <id>` | Show an artifact's status, files, evidence, and content |
| `legion learning approve <id>` / `legion learning reject <id>` | User-only approval decision for a pending artifact |
| `learning` tool | Programmatic `query`, `record`, `stats`, `consolidate`, `artifacts`, and `propose` actions available to any model (cannot approve/reject artifacts) |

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

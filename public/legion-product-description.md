@public\

# Legion CLI — The AI Coding Agent That Lives in Your Terminal

## The One-Liner

Legion CLI is an open source AI coding agent that generates code from natural language, runs terminal commands, manages git, and ships work — all without leaving your terminal. Pick from 500+ models, pay the provider's rate with zero markup, and never touch a browser tab.

---

## What Makes Legion Different

### Zero Context Switching

Your AI pair programmer lives in your terminal. No browser tabs. No Slack notifications breaking your flow. No switching apps. Just pure productivity where your code already is.

### 500+ Models, Zero Markup

Legion connects to Anthropic, OpenAI, Google, OpenRouter, Meta, Mistral, Groq, and 50+ other providers. You pay the model provider's rate directly — Legion adds zero markup. No API keys required to start. Bring your own keys or use built-in provider routing.

### Models That Update Themselves

When models.dev publishes a new model, it appears in Legion's model picker automatically. No TUI restart. No CLI release. Nothing to push from the backend. The server refreshes the catalog hourly and pushes a `models-dev.refreshed` event that the TUI listens for, so newly published models show up on their own. Custom OpenAI-compatible endpoints refresh on a 5-minute poll aligned with the model cache TTL.

### Four Agent Modes (Plus Custom)

- **Plan** — Designs architecture and writes implementation plans before any code gets written.
- **Code** — Full speed code generation with zero overthinking. The default.
- **Debug** — Feed it errors and broken code, watch it fix things.
- **Review** — Reviews your changes and surfaces issues across performance, security, style, and test coverage.
- **Custom** — Build your own agent personality with your own system prompt.

### Actually Executes, Doesn't Just Suggest

Legion doesn't just write code — it runs commands, creates commits, runs tests, and deploys. You see every command before it executes. Self-checking means the agent reviews and corrects its own work before presenting it to you.

### Context-Aware Codebase Understanding

Legion reads your files, runs your tests, interprets your errors, and follows your project's existing patterns. It's not guessing — it understands your codebase. Context mode acts like a lazy senior dev: minimal intervention, convention over configuration, only changing what's necessary.

### Persistent Memory

Everything is saved. Pick up a conversation from last week. LEGION.md provides project-specific context that's automatically injected into every session. Session memory stores learnings across conversations so Legion gets smarter the more you use it.

### ELC — Everything Legion Code

278+ skills, 94 slash commands, 67 specialized agents, and 121 language-specific rules. TDD, code review, refactoring, security scanning, performance optimization, DevOps workflows, documentation — battle-tested patterns for common development tasks, ready to use out of the box.

### Model Context Protocol (MCP)

Extend Legion's brain with your own tools. Connect to APIs, databases, file systems, anything. The MCP marketplace lets you find and wire up servers that extend what the agent can do far beyond just code.

### Test Runner

Auto-detects 7+ test frameworks (Vitest, Jest, Pytest, Go Test, Cargo, Maven, Gradle), runs them, parses structured output with file:line references, and reports results. The agent can auto-run tests as part of any task.

### Git Integration

Create PRs, list open/closed PRs, resolve merge conflicts, analyze git blame with author grouping. Legion handles the full workflow from feature branch to PR URL.

### Sandbox Execution

Run untrusted code in isolated environments safely. Terminal and browser control let the agent automate the web and run commands without risking your host system.

### Adaptive Responses

Legion detects your mood. Frustrated? It slows down and explains more. Moving fast? It keeps pace. Excited? It matches your energy.

### Transparent & Controllable

Every command, every change, every decision is visible to you. You're never flying blind. Bring your own API keys. Use any model. Switch providers whenever you want. Cost tracking and limits prevent overspending.

### Autonomous Mode (CI/CD)

Run `legion run --auto` for fully autonomous operation with no prompts, built for CI/CD pipelines. `--auto` disables all permission prompts and lets the agent execute any action without confirmation.

### Co-Authored Commits

Every commit Legion makes is automatically co-authored with `Co-Authored-By: Legion Cli <365221924+legion-cli[bot]@users.noreply.github.com>`. Works for all users with no opt-in, no app install, on any repo — using the bot account ID that GitHub resolves, not an app ID.

---

## How It Works

```
User Input → Session → LLM Request → Provider API → Response → Tool Execution → Output
                                            ↓
                                    ┌───────────────┐
                                    │ Memory System │
                                    └───────────────┘
```

1. **You type** a request in natural language (`legion run "add user authentication"`)
2. **Legion reads** your codebase, understands context, and picks the right model
3. **The agent writes** code, runs commands, tests, and self-corrects
4. **You review** every change before it's committed
5. **Work ships** — commits, PRs, deploys, all from your terminal

---

## Modes of Use

### Interactive Mode
```bash
legion
```
Spin up a beautiful TUI and have a real conversation with your AI partner. Type naturally. Get code. Done.

### One-Shot Mode
```bash
legion run "implement user authentication with email and password"
```
The agent reads your codebase, understands the context, runs the changes, and gets out of your way.

### Autonomous CI/CD
```bash
legion run --auto "run tests and fix any failures"
```
Fully autonomous operation with no prompts, built for CI/CD pipelines.

---

## What You Can Build With It

- Generate full components and features from natural language
- Debug production issues by reading logs and applying fixes
- Automate releases — bump versions, update changelogs, commit, tag, push
- Write comprehensive tests for existing code
- Refactor legacy code into smaller, maintainable functions
- Create PRs and manage git workflows without leaving the terminal
- Connect to databases and APIs via MCP servers
- Run autonomous coding agents in CI/CD pipelines

---

## Provider Coverage

| Provider | Examples |
|---|---|
| Anthropic | Claude 3.5 Sonnet, Opus, Haiku |
| OpenAI | GPT-4o, o1, o3-mini |
| Google | Gemini (all versions) |
| OpenRouter | 100+ models via one endpoint |
| Meta | Llama 3 |
| Mistral | Multiple model families |
| Groq | High-speed inference |
| Custom | Any OpenAI-compatible endpoint |

Plus task-based routing, fallback chains, cost limits, and capability detection (vision, tools, streaming, JSON mode).

---

## The Bottom Line

Legion CLI is built for developers who move fast and hate context switching. It's not a chat wrapper — it's an autonomous coding agent that understands your codebase, executes real work, and ships it, all from the terminal where you already live.

Open source. MIT licensed. 500+ models. Zero markup. No API keys required to start.

**Legion CLI — Your AI pair programmer, in your terminal.**

import { afterEach, describe, expect, test } from "bun:test"
import * as fs from "fs/promises"
import * as os from "os"
import * as path from "path"
import {
  AgentHarness,
  LearningGraph,
  extractPreferences,
  extractTurnInsights,
  registerLlmDistiller,
} from "../../src/kilocode/learning"

const dirs: string[] = []

async function makeTempDir(): Promise<string> {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "legion-learning-"))
  dirs.push(dir)
  return dir
}

afterEach(async () => {
  registerLlmDistiller(undefined)
  for (const dir of dirs.splice(0, dirs.length)) {
    await fs.rm(dir, { recursive: true, force: true })
  }
})

describe("Legion self-learning graph & harness", () => {
  test("persists project and session nodes and queries via spreading activation", async () => {
    const root = await makeTempDir()
    const project = path.join(root, "app")
    const store = path.join(root, "store")

    const graph = new LearningGraph(project, store)
    await graph.load()

    const file = graph.upsertNode({
      kind: "file",
      label: "src/auth/token.ts",
      summary: "JWT refresh handler",
      scope: "project",
    })
    const err = graph.upsertNode({
      kind: "error",
      label: "TokenExpiredError",
      summary: "Refresh token expired during retry",
      scope: "session",
      session: "ses_1",
    })
    const fix = graph.upsertNode({
      kind: "fix",
      label: "Updated src/auth/token.ts",
      summary: "Added clock skew buffer before refresh",
      scope: "project",
    })

    graph.addEdge({ from: err.id, to: fix.id, kind: "FIXED_BY", weight: 2, session: "ses_1" })
    graph.addEdge({ from: err.id, to: file.id, kind: "CAUSED_BY", session: "ses_1" })
    await graph.save()

    const reloaded = new LearningGraph(project, store)
    await reloaded.load()

    const result = reloaded.query({
      prompt: "TokenExpiredError",
      session: "ses_1",
    })

    expect(result.nodes.some((item) => item.node.id === err.id)).toBeTrue()
    expect(result.nodes.some((item) => item.node.id === fix.id)).toBeTrue()
    expect(result.summary).not.toContain("<")
    expect(result.summary).toContain("Added clock skew buffer")

    // Different session should not see ses_1-scoped error nodes
    const other = reloaded.query({
      prompt: "TokenExpiredError",
      session: "ses_2",
    })
    expect(other.nodes.some((item) => item.node.id === err.id)).toBeFalse()
  })

  test("extracts error->fix pairs, co-modified files, and user preferences deterministically", async () => {
    const root = await makeTempDir()
    const project = path.join(root, "repo")
    const graph = new LearningGraph(project, path.join(root, "store"))
    await graph.load()

    const count = extractTurnInsights(graph, {
      session: "ses_loop",
      dir: project,
      started: Date.now(),
      prompt: "No, use bun test instead of jest. Always keep functions small.",
      files: [],
      tools: [
        { name: "bash", status: "error", command: "npm test", error: "vitest not found" },
        { name: "edit", status: "completed", file: path.join(project, "src/a.ts") },
        { name: "edit", status: "completed", file: path.join(project, "src/b.ts") },
        { name: "bash", status: "completed", command: "bun test" },
      ],
    })

    expect(count).toBeGreaterThan(2)
    const prefs = extractPreferences("Always keep functions small.")
    expect(prefs.length).toBe(1)

    const stats = graph.stats("ses_loop")
    expect(stats.totalNodes).toBeGreaterThanOrEqual(4)
    expect(stats.totalEdges).toBeGreaterThanOrEqual(2)
    expect(stats.weakTools.length).toBe(1)
    expect(stats.weakTools[0].name).toBe("bash")
  })

  test("AgentHarness runs turn lifecycle and optional LLM distiller", async () => {
    const root = await makeTempDir()
    const project = path.join(root, "proj")
    const harness = new AgentHarness(path.join(root, "store"))

    registerLlmDistiller(async () => [
      {
        kind: "pattern",
        label: "Use Effect layers",
        summary: "Services in this repo use Effect Context.Service + Layer.effect",
      },
    ])

    harness.openTurn("ses_h1", project)
    harness.recordPrompt("ses_h1", "Fix the service layer in src/service.ts")
    harness.recordTool("ses_h1", { name: "read", status: "completed", file: path.join(project, "src/service.ts") })
    harness.recordTool("ses_h1", { name: "edit", status: "completed", file: path.join(project, "src/service.ts") })

    const learned = await harness.closeTurn("ses_h1")
    expect(learned).toBeGreaterThanOrEqual(1)

    const ctx = await harness.context({
      dir: project,
      session: "ses_h1",
      prompt: "Effect service layer",
      files: ["src/service.ts"],
    })
    expect(ctx).toContain("<legion_learning>")
    expect(ctx).toContain("Use Effect layers")
    expect(ctx).toContain("</legion_learning>")

    await harness.clear(project)
    const cleared = await harness.stats(project, "ses_h1")
    expect(cleared.totalNodes).toBe(0)
  })
})

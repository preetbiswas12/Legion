import { afterEach, describe, expect, test } from "bun:test"
import * as fs from "fs/promises"
import * as os from "os"
import * as path from "path"
import {
  AgentHarness,
  LearningGraph,
  LegionLearning,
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

async function removeDir(dir: string): Promise<void> {
  for (let attempt = 0; attempt < 20; attempt += 1) {
    try {
      await fs.rm(dir, { recursive: true, force: true })
      return
    } catch (err) {
      const code = (err as NodeJS.ErrnoException)?.code
      if ((code !== "EBUSY" && code !== "EPERM" && code !== "ENOTEMPTY") || attempt === 19) throw err
      await new Promise((resolve) => setTimeout(resolve, 50))
    }
  }
}

afterEach(async () => {
  registerLlmDistiller(undefined)
  LegionLearning.reset()
  for (const dir of dirs.splice(0, dirs.length)) {
    await removeDir(dir)
  }
})

function emitter() {
  const handlers = new Set<(event: { type: string; properties: unknown }) => void>()
  return {
    subscribeAll: (cb: (event: { type: string; properties: unknown }) => void) => {
      handlers.add(cb)
      return () => {
        handlers.delete(cb)
      }
    },
    emit(type: string, properties: unknown) {
      for (const cb of handlers) cb({ type, properties })
    },
    size: () => handlers.size,
  }
}

async function waitForNode(project: string, prompt: string): Promise<string> {
  const deadline = Date.now() + 3000
  while (Date.now() < deadline) {
    const graph = await LegionLearning.harness().graph(project)
    const summary = graph.query({ prompt }).summary
    if (summary.length > 0) return summary
    await new Promise((resolve) => setTimeout(resolve, 20))
  }
  return ""
}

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

  test("retrieval ignores unrelated memories and matches files by suffix", async () => {
    const root = await makeTempDir()
    const project = path.join(root, "repo")
    const graph = new LearningGraph(project, path.join(root, "store"))
    await graph.load()

    graph.upsertNode({
      kind: "pattern",
      label: "Use Effect layers",
      summary: "Services use Effect Context.Service",
      scope: "project",
    })
    graph.upsertNode({
      kind: "preference",
      label: "Always keep functions small",
      summary: "User prefers small functions",
      scope: "project",
    })
    const file = graph.upsertNode({
      kind: "file",
      label: "src/a.ts",
      summary: "auth token handler",
      scope: "project",
    })

    const relevant = graph.query({ prompt: "Effect service layer" })
    expect(relevant.nodes.some((item) => item.node.label === "Use Effect layers")).toBeTrue()
    expect(relevant.nodes.some((item) => item.node.label === "Always keep functions small")).toBeFalse()
    expect(relevant.summary).not.toContain("keep functions small")

    const none = graph.query({ prompt: "unrelated zebra topic" })
    expect(none.nodes.length).toBe(0)
    expect(none.summary).toBe("")

    const byFile = graph.query({ files: [path.join(project, "src", "a.ts")] })
    expect(byFile.nodes.some((item) => item.node.id === file.id)).toBeTrue()
  })

  test("event wiring captures user prompt before turn open and ignores assistant text", async () => {
    const root = await makeTempDir()
    const project = path.join(root, "project")
    const store = path.join(root, "store")
    LegionLearning.reset(store)

    const bus = emitter()
    const dispose = LegionLearning.init(bus.subscribeAll, () => project, project)

    bus.emit("message.updated", { info: { id: "msg_u1", sessionID: "ses_u1", role: "user" } })
    bus.emit("message.part.updated", {
      part: {
        id: "part_u1",
        messageID: "msg_u1",
        sessionID: "ses_u1",
        type: "text",
        text: "Always keep functions small.",
      },
    })
    bus.emit("session.turn.open", { sessionID: "ses_u1" })
    bus.emit("message.updated", { info: { id: "msg_a1", sessionID: "ses_u1", role: "assistant" } })
    bus.emit("message.part.updated", {
      part: {
        id: "part_a1",
        messageID: "msg_a1",
        sessionID: "ses_u1",
        type: "text",
        text: "Always use python for everything.",
      },
    })
    bus.emit("session.turn.close", { sessionID: "ses_u1" })

    const summary = await waitForNode(project, "keep functions small")
    expect(summary).toContain("Always keep functions small")
    expect(summary).not.toContain("Always use python")

    dispose()
    expect(bus.size()).toBe(0)
  })

  test("init subscribes every instance instead of only the first", async () => {
    const root = await makeTempDir()
    const store = path.join(root, "store")
    const projectA = path.join(root, "project-a")
    const projectB = path.join(root, "project-b")
    LegionLearning.reset(store)

    const busA = emitter()
    const busB = emitter()
    const disposeA = LegionLearning.init(busA.subscribeAll, () => projectA, projectA)
    const disposeB = LegionLearning.init(busB.subscribeAll, () => projectB, projectB)
    expect(busA.size()).toBe(1)
    expect(busB.size()).toBe(1)

    for (const [bus, project, session, text] of [
      [busA, projectA, "ses_a", "Always use bun test."],
      [busB, projectB, "ses_b", "Always keep files focused."],
    ] as const) {
      bus.emit("message.updated", { info: { id: `${session}-u`, sessionID: session, role: "user" } })
      bus.emit("message.part.updated", {
        part: {
          id: `${session}-p`,
          messageID: `${session}-u`,
          sessionID: session,
          type: "text",
          text,
        },
      })
      bus.emit("session.turn.open", { sessionID: session })
      bus.emit("session.turn.close", { sessionID: session })
    }

    expect(await waitForNode(projectA, "bun test")).toContain("Always use bun test")
    expect(await waitForNode(projectB, "files focused")).toContain("Always keep files focused")

    disposeA()
    disposeB()
  })
})

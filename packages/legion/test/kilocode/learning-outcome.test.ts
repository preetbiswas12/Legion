import { Database } from "bun:sqlite"
import { afterEach, describe, expect, test } from "bun:test"
import * as fs from "fs/promises"
import * as os from "os"
import * as path from "path"
import { AgentHarness, LearningGraph, LegionLearning, registerLlmDistiller } from "../../src/kilocode/learning"

const dirs: string[] = []

async function makeTempDir(): Promise<string> {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "legion-learning-outcome-"))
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
  }
}

describe("Legion learning outcomes", () => {
  test("recordOutcome credits retrieved nodes and persists outcome summary", async () => {
    const root = await makeTempDir()
    const project = path.join(root, "app")
    const store = path.join(root, "store")
    const graph = new LearningGraph(project, store)
    await graph.load()

    const node = graph.upsertNode({
      kind: "pattern",
      label: "Use bun test",
      summary: "Run bun test for the suite",
      scope: "project",
      weight: 2,
    })

    graph.recordOutcome({
      session: "ses_1",
      status: "success",
      retrieved: [node.id, "missing-node"],
      toolCalls: 2,
      toolErrors: 0,
      reason: "completed",
    })
    let found = graph.query({ prompt: "bun test" }).nodes.find((item) => item.node.id === node.id)
    expect(found?.node.uses).toBe(1)
    expect(found?.node.wins).toBe(1)
    expect(found?.node.losses ?? 0).toBe(0)
    expect(found?.node.weight).toBeGreaterThan(2)

    graph.recordOutcome({
      session: "ses_1",
      status: "failure",
      retrieved: [node.id],
      toolCalls: 1,
      toolErrors: 1,
      reason: "error",
    })
    found = graph.query({ prompt: "bun test" }).nodes.find((item) => item.node.id === node.id)
    expect(found?.node.losses).toBe(1)
    expect(found?.node.weight).toBeLessThan(2.2)

    await graph.save()
    const reloaded = new LearningGraph(project, store)
    await reloaded.load()
    expect(reloaded.stats().outcomes).toEqual({
      total: 2,
      success: 1,
      failure: 1,
      partial: 0,
      successRate: 0.5,
      credited: 2,
    })

    const db = new Database(reloaded.filePath())
    try {
      const outcomes = db.query("SELECT status, reason FROM outcomes ORDER BY seq ASC").all() as Array<{
        status: string
        reason: string | null
      }>
      expect(outcomes).toHaveLength(2)
      expect(outcomes[0]?.status).toBe("success")
      expect(outcomes[0]?.reason).toBe("completed")
      const row = db.query("SELECT wins, uses FROM nodes WHERE id = ?").get(node.id) as {
        wins: number
        uses: number
      } | null
      expect(row?.wins).toBe(1)
      expect(row?.uses).toBe(2)
    } finally {
      db.close()
    }
  })

  test("reliability adjusts retrieval ranking and outcomes are capped", async () => {
    const root = await makeTempDir()
    const project = path.join(root, "app")
    const graph = new LearningGraph(project, path.join(root, "store"))
    await graph.load()

    const good = graph.upsertNode({
      kind: "pattern",
      label: "Deploy good",
      summary: "alpha beta gamma",
      scope: "project",
      weight: 1,
    })
    const bad = graph.upsertNode({
      kind: "pattern",
      label: "Deploy bad",
      summary: "alpha beta gamma",
      scope: "project",
      weight: 1,
    })
    for (let i = 0; i < 3; i += 1) {
      graph.recordOutcome({ session: "ses", status: "success", retrieved: [good.id] })
      graph.recordOutcome({ session: "ses", status: "failure", retrieved: [bad.id] })
    }

    const ranked = graph.query({ prompt: "alpha beta gamma" }).nodes
    const goodIndex = ranked.findIndex((item) => item.node.id === good.id)
    const badIndex = ranked.findIndex((item) => item.node.id === bad.id)
    expect(goodIndex).toBeGreaterThanOrEqual(0)
    expect(badIndex).toBeGreaterThanOrEqual(0)
    expect(goodIndex).toBeLessThan(badIndex)

    for (let i = 0; i < 205; i += 1) graph.recordOutcome({ session: "cap", status: "partial" })
    expect(graph.stats().outcomes.total).toBe(200)
  })

  test("harness credits retrieved context to turn outcomes", async () => {
    const root = await makeTempDir()
    const project = path.join(root, "proj")
    const harness = new AgentHarness(path.join(root, "store"))
    const graph = await harness.graph(project)
    const node = graph.upsertNode({
      kind: "pattern",
      label: "Use bun test",
      summary: "Run bun test in this repository",
      scope: "project",
      weight: 2,
    })
    await graph.save()

    const lookup = async () => {
      const current = await harness.graph(project)
      return current.query({ prompt: "bun test" }).nodes.find((item) => item.node.id === node.id)!.node
    }

    harness.openTurn("ses_win", project)
    harness.recordPrompt("ses_win", "run the test suite with bun test")
    expect(await harness.context({ dir: project, session: "ses_win", prompt: "bun test suite" })).toContain(
      "Use bun test",
    )
    harness.recordTool("ses_win", { name: "bash", status: "completed", command: "bun test" })
    await harness.closeTurn("ses_win", { reason: "completed" })
    let stats = await harness.stats(project)
    expect(stats.outcomes).toEqual({
      total: 1,
      success: 1,
      failure: 0,
      partial: 0,
      successRate: 1,
      credited: 1,
    })
    expect((await lookup()).uses).toBe(1)
    expect((await lookup()).wins).toBe(1)
    const afterWin = (await lookup()).weight
    expect(afterWin).toBeGreaterThan(2)

    harness.openTurn("ses_fail", project)
    await harness.context({ dir: project, session: "ses_fail", prompt: "bun test again" })
    harness.recordTool("ses_fail", { name: "bash", status: "error", command: "bun test", error: "tests failed" })
    await harness.closeTurn("ses_fail", { reason: "error" })
    stats = await harness.stats(project)
    expect(stats.outcomes.failure).toBe(1)
    expect((await lookup()).losses).toBe(1)
    expect((await lookup()).uses).toBe(2)
    expect((await lookup()).weight).toBeLessThan(afterWin)

    harness.openTurn("ses_partial", project)
    await harness.context({ dir: project, session: "ses_partial", prompt: "bun test once more" })
    harness.recordTool("ses_partial", { name: "bash", status: "error", command: "bun test", error: "failed" })
    harness.recordTool("ses_partial", { name: "edit", status: "completed", file: path.join(project, "src/a.ts") })
    await harness.closeTurn("ses_partial", { reason: "completed" })
    stats = await harness.stats(project)
    expect(stats.outcomes.partial).toBe(1)
    expect(stats.outcomes.total).toBe(3)
    expect((await lookup()).uses).toBe(3)
  })

  test("event wiring passes close reason into outcome tracking", async () => {
    const root = await makeTempDir()
    const project = path.join(root, "project")
    const store = path.join(root, "store")
    LegionLearning.reset(store)

    const bus = emitter()
    const dispose = LegionLearning.init(bus.subscribeAll, () => project, project)
    bus.emit("message.updated", { info: { id: "msg_u", sessionID: "ses_e", role: "user" } })
    bus.emit("message.part.updated", {
      part: {
        id: "part_u",
        messageID: "msg_u",
        sessionID: "ses_e",
        type: "text",
        text: "Always keep functions small.",
      },
    })
    bus.emit("session.turn.open", { sessionID: "ses_e" })
    bus.emit("session.turn.close", { sessionID: "ses_e", reason: "error" })

    const deadline = Date.now() + 3000
    let stats = await LegionLearning.stats(project)
    while (stats.outcomes.total === 0 && Date.now() < deadline) {
      await new Promise((resolve) => setTimeout(resolve, 20))
      stats = await LegionLearning.stats(project)
    }
    expect(stats.outcomes.total).toBe(1)
    expect(stats.outcomes.failure).toBe(1)

    dispose()
  })
})

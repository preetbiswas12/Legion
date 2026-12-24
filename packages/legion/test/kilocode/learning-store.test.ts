import { Database } from "bun:sqlite"
import { afterEach, describe, expect, test } from "bun:test"
import * as fs from "fs/promises"
import * as os from "os"
import * as path from "path"
import { LearningGraph, projectKey } from "../../src/kilocode/learning"

const dirs: string[] = []

async function makeTempDir(): Promise<string> {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "legion-learning-store-"))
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
  for (const dir of dirs.splice(0, dirs.length)) {
    await removeDir(dir)
  }
})

describe("Legion learning SQLite store", () => {
  test("migrates a legacy JSON graph into SQLite on first load", async () => {
    const root = await makeTempDir()
    const project = path.join(root, "app")
    const store = path.join(root, "store")
    await fs.mkdir(store, { recursive: true })
    const legacyPath = path.join(store, `${projectKey(project)}.json`)
    const legacy = {
      version: 2,
      project,
      nodes: {
        abc: {
          id: "abc",
          kind: "pattern",
          label: "Legacy insight",
          summary: "Carried over from JSON",
          scope: "project",
          weight: 2,
          hits: 3,
          created: 1000,
          updated: 2000,
          uses: 2,
          wins: 1,
        },
      },
      edges: [],
      tools: { bash: { name: "bash", calls: 2, successes: 1, failures: 1, totalMs: 50, lastError: "boom" } },
      outcomes: [
        {
          session: "ses_old",
          at: 1500,
          status: "failure",
          reason: "error",
          retrieved: ["abc"],
          toolCalls: 1,
          toolErrors: 1,
        },
      ],
      updated: 2000,
    }
    await fs.writeFile(legacyPath, JSON.stringify(legacy), "utf-8")

    const graph = new LearningGraph(project, store)
    await graph.load()
    expect(path.basename(graph.filePath())).toBe("learning.db")
    expect(await fs.stat(graph.filePath()).then(() => true)).toBeTrue()

    const stats = graph.stats()
    expect(stats.totalNodes).toBe(1)
    expect(stats.toolCount).toBe(1)
    expect(stats.outcomes).toEqual({
      total: 1,
      success: 0,
      failure: 1,
      partial: 0,
      successRate: 0,
      credited: 1,
    })
    const node = graph.query({ prompt: "legacy insight" }).nodes.find((item) => item.node.id === "abc")?.node
    expect(node?.summary).toBe("Carried over from JSON")
    expect(node?.hits).toBe(3)
    expect(node?.uses).toBe(2)
    expect(node?.wins).toBe(1)

    const db = new Database(graph.filePath())
    try {
      const row = db.query("SELECT COUNT(*) as count FROM nodes").get() as { count: number }
      expect(row.count).toBe(1)
    } finally {
      db.close()
    }

    // Legacy JSON is left in place for downgrade safety.
    expect(await fs.readFile(legacyPath, "utf-8")).toContain("Legacy insight")
  })

  test("persists updates and clear through SQLite", async () => {
    const root = await makeTempDir()
    const project = path.join(root, "repo")
    const store = path.join(root, "store")
    const graph = new LearningGraph(project, store)
    await graph.load()
    const node = graph.upsertNode({
      kind: "pattern",
      label: "Use Effect layers",
      summary: "Services use Effect Context.Service",
      scope: "project",
      weight: 2,
    })
    graph.recordOutcome({ session: "ses", status: "success", retrieved: [node.id], reason: "completed" })
    await graph.save()

    const reloaded = new LearningGraph(project, store)
    await reloaded.load()
    const found = reloaded.query({ prompt: "Effects service layers" }).nodes.find((item) => item.node.id === node.id)?.node
    expect(found?.wins).toBe(1)
    expect(found?.uses).toBe(1)
    expect(reloaded.stats().outcomes.credited).toBe(1)

    await reloaded.clear()
    const cleared = new LearningGraph(project, store)
    await cleared.load()
    expect(cleared.stats().totalNodes).toBe(0)
    expect(cleared.stats().outcomes.total).toBe(0)
  })

  test("concurrent graph instances merge nodes, tools, and outcomes instead of clobbering", async () => {
    const root = await makeTempDir()
    const project = path.join(root, "repo")
    const store = path.join(root, "store")
    const first = new LearningGraph(project, store)
    const second = new LearningGraph(project, store)
    await first.load()
    await second.load()

    const alpha = first.upsertNode({ kind: "pattern", label: "Alpha pattern", summary: "alpha merge", weight: 1 })
    const beta = second.upsertNode({ kind: "pattern", label: "Beta pattern", summary: "beta merge", weight: 1 })
    first.recordTool({ name: "bash", ok: true, durationMs: 10 })
    second.recordTool({ name: "bash", ok: false, error: "boom", durationMs: 5 })
    first.recordOutcome({ session: "ses_a", status: "success", retrieved: [alpha.id] })
    second.recordOutcome({ session: "ses_b", status: "failure", retrieved: [beta.id] })

    await first.save()
    await second.save()

    const merged = new LearningGraph(project, store)
    await merged.load()
    expect(merged.stats().totalNodes).toBe(2)
    expect(merged.query({ prompt: "alpha merge" }).nodes.some((item) => item.node.id === alpha.id)).toBeTrue()
    expect(merged.query({ prompt: "beta merge" }).nodes.some((item) => item.node.id === beta.id)).toBeTrue()
    expect(merged.query({ prompt: "unrelated" }).tools.map((tool) => tool.name)).toEqual(["bash"])
    const stats = merged.stats()
    expect(stats.toolCount).toBe(1)
    expect(stats.outcomes).toEqual({
      total: 2,
      success: 1,
      failure: 1,
      partial: 0,
      successRate: 0.5,
      credited: 2,
    })
    expect(stats.topNodes.find((node) => node.id === alpha.id)?.wins).toBe(1)
    expect(stats.topNodes.find((node) => node.id === beta.id)?.losses).toBe(1)

    const db = new Database(merged.filePath())
    try {
      const tool = db.query("SELECT calls, successes, failures, last_error FROM tools").get() as {
        calls: number
        successes: number
        failures: number
        last_error: string | null
      } | null
      expect(tool?.calls).toBe(2)
      expect(tool?.successes).toBe(1)
      expect(tool?.failures).toBe(1)
      expect(tool?.last_error).toBe("boom")
    } finally {
      db.close()
    }
  })

  test("concurrent updates to the same node accumulate hits and outcome credit", async () => {
    const root = await makeTempDir()
    const project = path.join(root, "repo")
    const store = path.join(root, "store")
    const seed = new LearningGraph(project, store)
    await seed.load()
    const node = seed.upsertNode({ kind: "pattern", label: "Shared pattern", summary: "shared", weight: 1 })
    await seed.save()

    const first = new LearningGraph(project, store)
    const second = new LearningGraph(project, store)
    await first.load()
    await second.load()
    first.upsertNode({ kind: "pattern", label: "Shared pattern", summary: "shared", weight: 1 })
    second.upsertNode({ kind: "pattern", label: "Shared pattern", summary: "shared", weight: 1 })
    first.recordOutcome({ session: "ses_1", status: "success", retrieved: [node.id] })
    second.recordOutcome({ session: "ses_2", status: "success", retrieved: [node.id] })
    await first.save()
    await second.save()

    const merged = new LearningGraph(project, store)
    await merged.load()
    const found = merged.query({ prompt: "shared pattern" }).nodes.find((item) => item.node.id === node.id)?.node
    expect(found?.hits).toBe(3)
    expect(found?.uses).toBe(2)
    expect(found?.wins).toBe(2)
    expect(merged.stats().outcomes.total).toBe(2)
  })

  test("refresh merges remote changes while preserving unsaved local edits", async () => {
    const root = await makeTempDir()
    const project = path.join(root, "repo")
    const store = path.join(root, "store")
    const first = new LearningGraph(project, store)
    await first.load()
    const local = first.upsertNode({ kind: "pattern", label: "Local pending", summary: "local only", weight: 1 })

    const second = new LearningGraph(project, store)
    await second.load()
    const remote = second.upsertNode({ kind: "pattern", label: "Remote saved", summary: "remote only", weight: 1 })
    await second.save()

    await first.refresh()
    expect(first.query({ prompt: "local only" }).nodes.some((item) => item.node.id === local.id)).toBeTrue()
    expect(first.query({ prompt: "remote only" }).nodes.some((item) => item.node.id === remote.id)).toBeTrue()

    await first.save()
    const reloaded = new LearningGraph(project, store)
    await reloaded.load()
    expect(reloaded.stats().totalNodes).toBe(2)
  })

  test("stale graph saves preserve concurrent artifact approvals and adopt them locally", async () => {
    const root = await makeTempDir()
    const project = path.join(root, "repo")
    const store = path.join(root, "store")
    const running = new LearningGraph(project, store)
    await running.load()
    const artifact = running.proposeArtifact({
      kind: "memory",
      title: "Use SQLite store",
      body: "Learning graphs persist in SQLite",
    })
    await running.save()

    const cli = new LearningGraph(project, store)
    await cli.load()
    cli.decideArtifact(artifact.id, "approved", { actor: "user", now: 5000 })
    await cli.save()

    running.upsertNode({ kind: "pattern", label: "After approval", summary: "saved by stale graph", weight: 1 })
    await running.save()
    expect(running.getArtifact(artifact.id)?.status).toBe("approved")

    const reloaded = new LearningGraph(project, store)
    await reloaded.load()
    expect(reloaded.getArtifact(artifact.id)?.status).toBe("approved")
    expect(reloaded.getArtifact(artifact.id)?.decidedBy).toBe("user")
    expect(reloaded.stats().totalNodes).toBe(1)
  })
})

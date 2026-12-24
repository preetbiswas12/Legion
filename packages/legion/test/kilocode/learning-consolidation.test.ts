import { Database } from "bun:sqlite"
import { afterEach, describe, expect, test } from "bun:test"
import * as fs from "fs/promises"
import * as os from "os"
import * as path from "path"
import { AgentHarness, LearningGraph } from "../../src/kilocode/learning"

const dirs: string[] = []

async function makeTempDir(): Promise<string> {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "legion-learning-consolidate-"))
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

describe("Legion learning consolidation & verification", () => {
  test("merges near-duplicate nodes, redirects edges and outcome credits", async () => {
    const root = await makeTempDir()
    const project = path.join(root, "app")
    const graph = new LearningGraph(project, path.join(root, "store"))
    await graph.load()

    const first = graph.upsertNode({
      kind: "pattern",
      label: "Use Bun Test",
      summary: "Prefer bun test runner",
      scope: "project",
      weight: 3,
    })
    const duplicate = graph.upsertNode({
      kind: "pattern",
      label: "use bun test!",
      summary: "Run bun test",
      scope: "project",
      weight: 1,
    })
    const target = graph.upsertNode({
      kind: "pattern",
      label: "Testing notes",
      summary: "General testing guidance",
      scope: "project",
    })
    graph.addEdge({ from: first.id, to: target.id, kind: "RELATES_TO", weight: 2 })
    graph.addEdge({ from: duplicate.id, to: target.id, kind: "RELATES_TO", weight: 1 })
    graph.recordOutcome({ session: "ses", status: "success", retrieved: [first.id] })
    graph.recordOutcome({ session: "ses", status: "success", retrieved: [duplicate.id] })

    const result = graph.consolidate()
    expect(result.merged).toBe(1)
    expect(result.edgesDeduped).toBe(1)
    expect(graph.stats().totalNodes).toBe(2)
    expect(graph.stats().totalEdges).toBe(1)

    await graph.save()
    const db = new Database(graph.filePath())
    try {
      const nodeRows = db.query("SELECT id, hits, uses, wins FROM nodes").all() as Array<{
        id: string
        hits: number
        uses: number
        wins: number
      }>
      const byId = new Map(nodeRows.map((row) => [row.id, row]))
      expect(byId.get(first.id)?.hits).toBe(2)
      expect(byId.get(first.id)?.uses).toBe(2)
      expect(byId.get(first.id)?.wins).toBe(2)
      expect(byId.has(duplicate.id)).toBeFalse()
      const edges = db.query("SELECT from_id, hits FROM edges").all() as Array<{ from_id: string; hits: number }>
      expect(edges).toHaveLength(1)
      expect(edges[0]?.from_id).toBe(first.id)
      expect(edges[0]?.hits).toBe(2)
      const outcomeRows = db.query("SELECT retrieved FROM outcomes ORDER BY seq ASC").all() as Array<{
        retrieved: string
      }>
      expect(outcomeRows.map((row) => JSON.parse(row.retrieved))).toEqual([[first.id], [first.id]])
    } finally {
      db.close()
    }
  })

  test("verifies file nodes, decays missing files and prunes stale ones", async () => {
    const root = await makeTempDir()
    const project = path.join(root, "repo")
    const store = path.join(root, "store")
    await fs.mkdir(path.join(project, "src"), { recursive: true })
    await fs.writeFile(path.join(project, "src", "live.ts"), "export const x = 1\n", "utf-8")

    const graph = new LearningGraph(project, store)
    await graph.load()
    const live = graph.upsertNode({ kind: "file", label: "src/live.ts", summary: "live file", scope: "project", weight: 1 })
    const gone = graph.upsertNode({ kind: "file", label: "src/gone.ts", summary: "gone file", scope: "project", weight: 1 })

    expect(await graph.verify({ force: true })).toEqual({ checked: 2, present: 1, missing: 1 })
    expect(await graph.verify()).toBeUndefined()

    await graph.save()
    const db = new Database(graph.filePath())
    try {
      const projectRow = db.query("SELECT verified_at FROM projects").get() as { verified_at: number } | null
      expect(projectRow?.verified_at ?? 0).toBeGreaterThan(0)
      const goneRow = db.query("SELECT meta, weight FROM nodes WHERE id = ?").get(gone.id) as {
        meta: string
        weight: number
      } | null
      expect(JSON.parse(goneRow?.meta ?? "{}")).toEqual({ exists: false })
      expect(goneRow?.weight ?? 0).toBeCloseTo(0.7, 4)
    } finally {
      db.close()
    }
    const liveNode = graph.query({ files: ["src/live.ts"] }).nodes.find((item) => item.node.id === live.id)?.node
    expect(liveNode?.meta?.exists).toBe(true)
    expect(graph.stats().staleNodes).toBe(1)
    expect(graph.consolidate().pruned).toBe(0)

    for (let i = 0; i < 2; i += 1) {
      await graph.verify({ force: true })
      graph.consolidate()
    }
    const stats = graph.stats()
    expect(stats.totalNodes).toBe(1)
    expect(stats.staleNodes).toBe(0)
    expect(graph.query({ files: ["src/live.ts"] }).nodes.some((item) => item.node.id === live.id)).toBeTrue()
  })

  test("prunes expired session-scoped nodes", async () => {
    const root = await makeTempDir()
    const project = path.join(root, "repo")
    const store = path.join(root, "store")
    const graph = new LearningGraph(project, store)
    await graph.load()
    const old = graph.upsertNode({
      kind: "error",
      label: "old error",
      summary: "old session failure",
      scope: "session",
      session: "ses_old",
      weight: 2,
    })
    graph.upsertNode({ kind: "pattern", label: "Keep me", summary: "project insight", scope: "project", weight: 2 })
    await graph.save()

    const reloaded = new LearningGraph(project, store)
    await reloaded.load()
    const result = reloaded.consolidate({ now: Date.now() + 8 * 24 * 60 * 60 * 1000 })
    expect(result.pruned).toBe(1)
    expect(reloaded.stats().totalNodes).toBe(1)
    expect(reloaded.query({ prompt: "old error", session: "ses_old" }).nodes.some((item) => item.node.id === old.id)).toBeFalse()
  })

  test("closeTurn runs verification and consolidation automatically", async () => {
    const root = await makeTempDir()
    const project = path.join(root, "proj")
    const store = path.join(root, "store")
    await fs.mkdir(path.join(project, "src"), { recursive: true })
    await fs.writeFile(path.join(project, "src", "a.ts"), "export const a = 1\n", "utf-8")

    const harness = new AgentHarness(store)
    const graph = await harness.graph(project)
    const file = graph.upsertNode({ kind: "file", label: "src/a.ts", summary: "auth token handler", scope: "project", weight: 1 })
    const first = graph.upsertNode({ kind: "pattern", label: "Use Bun Test", summary: "bun test runner", scope: "project", weight: 2 })
    const duplicate = graph.upsertNode({ kind: "pattern", label: "use bun test.", summary: "bun test runner", scope: "project", weight: 1 })
    await graph.save()

    harness.openTurn("ses_c", project)
    harness.recordTool("ses_c", { name: "read", status: "completed", file: path.join(project, "src", "a.ts") })
    await harness.closeTurn("ses_c", { reason: "completed" })

    const stats = await harness.stats(project)
    expect(stats.outcomes.total).toBe(1)
    expect(stats.staleNodes).toBe(0)
    expect(stats.totalNodes).toBe(2)

    const db = new Database(path.join(store, "learning.db"))
    try {
      const projectRow = db.query("SELECT verified_at FROM projects").get() as { verified_at: number } | null
      expect(projectRow?.verified_at ?? 0).toBeGreaterThan(0)
      const firstRow = db.query("SELECT id FROM nodes WHERE id = ?").get(first.id)
      expect(firstRow).toBeTruthy()
      const duplicateRow = db.query("SELECT id FROM nodes WHERE id = ?").get(duplicate.id)
      expect(duplicateRow).toBeNull()
      const fileRow = db.query("SELECT meta FROM nodes WHERE id = ?").get(file.id) as { meta: string } | null
      expect(JSON.parse(fileRow?.meta ?? "{}")).toEqual({ exists: true })
    } finally {
      db.close()
    }
  })
})

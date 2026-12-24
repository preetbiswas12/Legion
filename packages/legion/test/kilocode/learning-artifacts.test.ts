import { Database } from "bun:sqlite"
import { afterEach, describe, expect, test } from "bun:test"
import * as fs from "fs/promises"
import * as os from "os"
import * as path from "path"
import { runLearningCli } from "../../src/kilocode/cli/cmd/learning"
import { AgentHarness, LearningGraph, projectKey } from "../../src/kilocode/learning"

const dirs: string[] = []

async function makeTempDir(): Promise<string> {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "legion-learning-artifacts-"))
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

describe("Legion learning approval-gated artifacts", () => {
  test("pending artifacts stay inactive until a user approves them through the CLI", async () => {
    const root = await makeTempDir()
    const project = path.join(root, "app")
    const store = path.join(root, "store")
    const harness = new AgentHarness(store)
    const graph = await harness.graph(project)

    const memory = graph.proposeArtifact({
      kind: "memory",
      title: "Use bun test runner",
      body: "Run bun test instead of jest in this repository.",
      files: ["src/math.test.ts"],
    })
    expect(memory.status).toBe("pending")
    await graph.save()

    expect(await harness.context({ dir: project, session: "ses_1", prompt: "bun test runner math" })).toBe("")

    const list = await runLearningCli({ action: "list" }, { root: store, cwd: project })
    expect(list.code).toBe(0)
    expect(list.output).toContain("pending/memory")
    expect(list.output).toContain(memory.id)
    expect(list.output).toContain("Use bun test runner")
    expect(list.output).toContain("legion learning approve")

    const approved = await runLearningCli({ action: "approve", id: memory.id }, { root: store, cwd: project })
    expect(approved.code).toBe(0)
    expect(approved.output).toContain("Approved artifact")
    expect(approved.output).toContain("Use bun test runner")

    const ctx = await harness.context({ dir: project, session: "ses_1", prompt: "bun test runner math" })
    expect(ctx).toContain("<legion_learning>")
    expect(ctx).toContain("Approved Learned Artifacts")
    expect(ctx).toContain("Use bun test runner")
    expect(ctx).toContain("Run bun test instead of jest")
    expect(ctx).toContain("never applied automatically")

    const skill = graph.proposeArtifact({
      kind: "skill",
      title: "Zebra deployment runbook",
      body: "Zebra deploy steps that should stay inactive",
    })
    await graph.save()
    expect(
      await harness.context({ dir: project, session: "ses_1", prompt: "zebra deployment runbook" }),
    ).not.toContain("Zebra deployment runbook")

    const rejected = await runLearningCli({ action: "reject", id: skill.id }, { root: store, cwd: project })
    expect(rejected.code).toBe(0)
    expect(rejected.output).toContain("Rejected artifact")

    const lateApprove = await runLearningCli({ action: "approve", id: skill.id }, { root: store, cwd: project })
    expect(lateApprove.code).toBe(1)
    expect(lateApprove.output).toContain("already rejected")
    expect(
      await harness.context({ dir: project, session: "ses_1", prompt: "zebra deployment runbook" }),
    ).not.toContain("Zebra deployment runbook")

    const stats = await harness.stats(project, "ses_1")
    expect(stats.artifacts).toEqual({ pending: 0, approved: 1, rejected: 1 })

    const filtered = await runLearningCli(
      { action: "list", status: "pending", kind: "memory" },
      { root: store, cwd: project },
    )
    expect(filtered.code).toBe(0)
    expect(filtered.output).toBe("No learned artifacts found.")

    const show = await runLearningCli({ action: "show", id: memory.id, json: true }, { root: store, cwd: project })
    expect(show.code).toBe(0)
    expect(JSON.parse(show.output).status).toBe("approved")
  })

  test("turn close proposes pending artifacts and never applies fix artifacts to files", async () => {
    const root = await makeTempDir()
    const project = path.join(root, "repo")
    const store = path.join(root, "store")
    await fs.mkdir(path.join(project, "src"), { recursive: true })
    const target = path.join(project, "src", "a.ts")
    const original = "export const answer = 42\n"
    await fs.writeFile(target, original, "utf-8")

    const harness = new AgentHarness(store)
    harness.openTurn("ses_fix", project)
    harness.recordPrompt("ses_fix", "Always keep functions small. Please resolve the failing test.")
    harness.recordTool("ses_fix", {
      name: "bash",
      status: "error",
      command: "bun test",
      error: "Expected 1 to equal 2",
    })
    harness.recordTool("ses_fix", { name: "edit", status: "completed", file: target })
    await harness.closeTurn("ses_fix", { reason: "completed" })

    const graph = await harness.graph(project)
    const artifacts = graph.listArtifacts()
    expect(artifacts.length).toBeGreaterThanOrEqual(2)
    const memory = artifacts.find((item) => item.kind === "memory")
    const fix = artifacts.find((item) => item.kind === "fix")
    expect(memory?.title).toContain("Always keep functions small")
    expect(memory?.status).toBe("pending")
    expect(fix?.title).toBe("Fix: Expected 1 to equal 2")
    expect(fix?.files).toEqual(["src/a.ts"])
    expect(fix?.body).toContain("edit updated src/a.ts")
    expect(fix?.body).toContain("never applied automatically")
    expect(artifacts.every((item) => item.status === "pending")).toBeTrue()

    const before = await harness.context({ dir: project, session: "ses_fix", prompt: "resolved failing test" })
    expect(before).not.toContain("Approved Learned Artifacts")
    expect(before).not.toContain("Observed resolution")

    expect(fix).toBeDefined()
    const approved = await runLearningCli({ action: "approve", id: fix!.id }, { root: store, cwd: project })
    expect(approved.code).toBe(0)
    expect(approved.output).toContain("never applied automatically")
    expect(await fs.readFile(target, "utf-8")).toBe(original)
    expect(await fs.readdir(project)).toEqual(["src"])

    const after = await harness.context({
      dir: project,
      session: "ses_fix",
      prompt: "resolved failing test",
      files: ["src/a.ts"],
    })
    expect(after).toContain("Approved Learned Artifacts")
    expect(after).toContain("[fix/approved]")
    expect(after).toContain("Fix: Expected 1 to equal 2")
    expect(await fs.readFile(target, "utf-8")).toBe(original)
  })

  test("proposals dedupe, decisions persist in SQLite, and decided artifacts are not reopened", async () => {
    const root = await makeTempDir()
    const project = path.join(root, "repo")
    const store = path.join(root, "store")
    const graph = new LearningGraph(project, store)
    await graph.load()

    const first = graph.proposeArtifact({
      kind: "memory",
      title: "Use strict mode",
      body: "Version one",
      files: ["src/a.ts"],
    })
    const second = graph.proposeArtifact({
      kind: "memory",
      title: "use strict mode!",
      body: "Version two",
      files: ["src/b.ts"],
    })
    expect(second.id).toBe(first.id)
    expect(second.body).toBe("Version two")
    expect(second.files).toEqual(["src/a.ts", "src/b.ts"])
    expect(graph.listArtifacts()).toHaveLength(1)

    const approved = graph.decideArtifact(first.id, "approved", { actor: "user", now: 1000 })
    expect(approved?.status).toBe("approved")
    expect(approved?.decidedAt).toBe(1000)
    expect(approved?.decidedBy).toBe("user")

    const again = graph.proposeArtifact({
      kind: "memory",
      title: "Use strict mode",
      body: "Version three",
    })
    expect(again.status).toBe("approved")
    expect(again.body).toBe("Version two")
    await graph.save()

    const reloaded = new LearningGraph(project, store)
    await reloaded.load()
    const saved = reloaded.getArtifact(first.id)
    expect(saved?.status).toBe("approved")
    expect(saved?.decidedBy).toBe("user")

    const pending = reloaded.proposeArtifact({
      kind: "skill",
      title: "Old skill",
      body: "Needs rejection",
    })
    expect(reloaded.decideArtifact(pending.id, "rejected", { actor: "user" })?.status).toBe("rejected")
    expect(reloaded.decideArtifact(pending.id, "approved")?.status).toBe("rejected")
    await reloaded.save()

    const db = new Database(reloaded.filePath())
    try {
      const rows = db.query("SELECT id, status, decided_by FROM artifacts ORDER BY id").all() as Array<{
        id: string
        status: string
        decided_by: string | null
      }>
      expect(rows).toHaveLength(2)
      expect(rows.find((row) => row.id === first.id)?.status).toBe("approved")
      expect(rows.find((row) => row.id === pending.id)?.status).toBe("rejected")
      expect(rows.every((row) => row.decided_by === "user")).toBeTrue()
    } finally {
      db.close()
    }
  })

  test("legacy JSON migration includes artifacts and clear removes decided artifacts", async () => {
    const root = await makeTempDir()
    const project = path.join(root, "repo")
    const store = path.join(root, "store")
    await fs.mkdir(store, { recursive: true })
    const legacyPath = path.join(store, `${projectKey(project)}.json`)
    const legacy = {
      version: 3,
      project,
      nodes: {},
      edges: [],
      tools: {},
      outcomes: [],
      artifacts: {
        legacy_art: {
          id: "legacy_art",
          kind: "memory",
          title: "Legacy artifact",
          body: "Carried over from JSON",
          files: ["src/a.ts"],
          status: "pending",
          created: 1000,
          updated: 2000,
        },
      },
      verifiedAt: 0,
      updated: 2000,
    }
    await fs.writeFile(legacyPath, JSON.stringify(legacy), "utf-8")

    const graph = new LearningGraph(project, store)
    await graph.load()
    expect(graph.getArtifact("legacy_art")?.title).toBe("Legacy artifact")
    expect(graph.stats().artifacts).toEqual({ pending: 1, approved: 0, rejected: 0 })

    graph.decideArtifact("legacy_art", "approved", { actor: "user" })
    await graph.save()
    const reloaded = new LearningGraph(project, store)
    await reloaded.load()
    expect(reloaded.getArtifact("legacy_art")?.status).toBe("approved")

    await reloaded.clear()
    const cleared = new LearningGraph(project, store)
    await cleared.load()
    expect(cleared.listArtifacts()).toEqual([])
    expect(cleared.stats().artifacts).toEqual({ pending: 0, approved: 0, rejected: 0 })
  })
})

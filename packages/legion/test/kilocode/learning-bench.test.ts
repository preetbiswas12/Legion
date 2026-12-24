import { Database } from "bun:sqlite"
import { afterEach, describe, expect, test } from "bun:test"
import * as fs from "fs/promises"
import * as os from "os"
import * as path from "path"
import {
  benchmarkEnv,
  checkSuiteVerdict,
  loadTasks,
  parseRunEvents,
  runSuite,
  runTask,
  type CommandRunner,
} from "../../bench/learning/runner"

const dirs: string[] = []

async function makeTempDir(): Promise<string> {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "legion-bench-"))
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

describe("learning benchmark harness", () => {
  test("parses and dedupes tool events", () => {
    const stdout = [
      "banner text",
      JSON.stringify({
        type: "message.part.updated",
        properties: { part: { id: "t1", type: "tool", state: { status: "completed" } } },
      }),
      JSON.stringify({
        type: "message.part.updated",
        properties: { part: { id: "t1", type: "tool", state: { status: "completed" } } },
      }),
      JSON.stringify({
        type: "message.part.updated",
        properties: { part: { id: "t2", type: "tool", state: { status: "error" } } },
      }),
    ].join("\n")
    expect(parseRunEvents(stdout)).toEqual({ toolCalls: 2, toolErrors: 1 })
  })

  test("loads tasks and runs an isolated fixture through the injected runner", async () => {
    const root = await makeTempDir()
    const fixtureRoot = path.resolve(import.meta.dir, "../../bench/learning/fixtures")
    const tasks = await loadTasks(path.resolve(import.meta.dir, "../../bench/learning/tasks/learn-repeat.json"))
    const task = tasks[0]
    const calls: string[] = []
    const runner: CommandRunner = async (input) => {
      calls.push(input.command.join(" "))
      if (input.command.some((item) => item.endsWith("src/index.ts"))) {
        const home = input.env.HOME
        if (!home) throw new Error("benchmark env missing HOME")
        const store = path.join(home, ".legion", "learning")
        await fs.mkdir(store, { recursive: true })
        await fs.writeFile(path.join(store, "project.json"), JSON.stringify({ nodes: { a: {}, b: {} } }), "utf-8")
        const db = new Database(path.join(store, "learning.db"), { create: true })
        try {
          db.exec("CREATE TABLE IF NOT EXISTS nodes (id TEXT)")
          db.query("INSERT INTO nodes (id) VALUES (?)").run("sqlite-node")
        } finally {
          db.close()
        }
        return {
          exitCode: 0,
          stdout: JSON.stringify({
            type: "message.part.updated",
            properties: { part: { id: "t1", type: "tool", state: { status: "completed" } } },
          }),
          stderr: "",
        }
      }
      return { exitCode: 0, stdout: "ok", stderr: "" }
    }

    const home = path.join(root, "home")
    expect(benchmarkEnv(home).HOME).toBe(home)
    expect(benchmarkEnv(home).USERPROFILE).toBe(home)

    const result = await runTask({
      task,
      run: 1,
      model: "test/model",
      fixtureRoot,
      workRoot: path.join(root, "work"),
      home,
      cliCwd: root,
      runner,
    })

    expect(result.passed).toBeTrue()
    expect(result.toolCalls).toBe(1)
    expect(result.learnedNodes).toBe(3)
    expect(result.setupPassed).toBeTrue()
    expect(calls.some((item) => item.includes("src/index.ts"))).toBeTrue()
    expect(calls.some((item) => item.includes("bun test"))).toBeTrue()
    expect(await fs.readFile(path.join(root, "work", `${task.id}-1`, "src", "math.ts"), "utf-8")).toContain("a - b")
  })

  test("default suite expands to multiple fixtures with verify commands", async () => {
    const tasks = await loadTasks(path.resolve(import.meta.dir, "../../bench/learning/tasks/learn-repeat.json"))
    expect(tasks.length).toBeGreaterThanOrEqual(3)
    expect(new Set(tasks.map((task) => task.id)).size).toBe(tasks.length)
    const fixtureRoot = path.resolve(import.meta.dir, "../../bench/learning/fixtures")
    for (const task of tasks) {
      expect(task.verify.length).toBeGreaterThan(0)
      const stat = await fs.stat(path.join(fixtureRoot, task.repo))
      expect(stat.isDirectory()).toBeTrue()
    }
  })

  test("warm suites reuse project workdir and home while cold suites stay isolated", async () => {
    const root = await makeTempDir()
    const fixtureRoot = path.resolve(import.meta.dir, "../../bench/learning/fixtures")
    const task = {
      id: "ts-arithmetic-test",
      family: "ts-failing-test",
      repo: "ts-arithmetic",
      prompt: "Fix it",
      verify: ["true"],
    }
    const seen: Array<{ dir: string; home: string }> = []
    const runner: CommandRunner = async (input) => {
      if (input.command.some((item) => item.endsWith("src/index.ts"))) {
        const index = input.command.indexOf("--dir")
        seen.push({ dir: input.command[index + 1] ?? "", home: input.env.HOME ?? "" })
      }
      return { exitCode: 0, stdout: "", stderr: "" }
    }

    const warm = await runSuite({
      suite: "learn-repeat",
      tasks: [task],
      runs: 2,
      mode: "warm",
      model: "test/model",
      fixtureRoot,
      workRoot: path.join(root, "work-warm"),
      homeRoot: path.join(root, "homes-warm"),
      cliCwd: root,
      runner,
    })
    expect(warm.passRate).toBe(1)
    expect(seen).toHaveLength(2)
    expect(seen[0]?.dir).toBe(seen[1]?.dir)
    expect(seen[0]?.home).toBe(seen[1]?.home)

    seen.length = 0
    await runSuite({
      suite: "learn-repeat",
      tasks: [task],
      runs: 2,
      mode: "cold",
      model: "test/model",
      fixtureRoot,
      workRoot: path.join(root, "work-cold"),
      homeRoot: path.join(root, "homes-cold"),
      cliCwd: root,
      runner,
    })
    expect(seen).toHaveLength(2)
    expect(seen[0]?.dir).not.toBe(seen[1]?.dir)
    expect(seen[0]?.home).not.toBe(seen[1]?.home)
  })

  test("suite verdict enforces minimum pass rate, baseline regressions, and matching metadata", () => {
    const summary = {
      suite: "learn-repeat",
      mode: "warm" as const,
      model: "test/model",
      runs: 4,
      passed: 2,
      passRate: 0.5,
    }
    expect(checkSuiteVerdict(summary, {}).passed).toBeTrue()

    const low = checkSuiteVerdict(summary, { minPassRate: 0.75 })
    expect(low.passed).toBeFalse()
    expect(low.reasons.join(" ")).toContain("below minimum")

    expect(checkSuiteVerdict(summary, { baseline: { passRate: 0.5, suite: "learn-repeat", mode: "warm" } }).passed).toBeTrue()
    expect(checkSuiteVerdict(summary, { baseline: { passRate: 0.75, suite: "learn-repeat", mode: "warm" } }).passed).toBeFalse()
    expect(
      checkSuiteVerdict(summary, {
        baseline: { passRate: 0.75, suite: "learn-repeat", mode: "warm" },
        tolerance: 0.3,
      }).passed,
    ).toBeTrue()
    expect(checkSuiteVerdict(summary, { baseline: { passRate: 0.5, suite: "other" } }).passed).toBeFalse()
    expect(checkSuiteVerdict(summary, { baseline: { passRate: 0.5, mode: "cold" } }).passed).toBeFalse()
  })
})

import { afterEach, describe, expect, test } from "bun:test"
import * as fs from "fs/promises"
import * as os from "os"
import * as path from "path"
import { runLearningGate } from "../../bench/learning/gate"
import type { CommandRunner } from "../../bench/learning/runner"

const dirs: string[] = []

async function makeTempDir(): Promise<string> {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "legion-learning-gate-test-"))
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

describe("Legion learning benchmark gate", () => {
  test("passes against real fixtures and the persisted learning harness", async () => {
    const result = await runLearningGate()
    const names = result.checks.map((item) => item.name)
    expect(result.passed).toBeTrue()
    expect(names).toContain("tasks-structure")
    expect(names).toContain("task-baseline:ts-arithmetic-test")
    expect(names).toContain("task-baseline:ts-string-slug")
    expect(names).toContain("task-baseline:ts-config-timeout")
    expect(names).toContain("cold-context-empty")
    expect(names).toContain("learning-retention")
    expect(names).toContain("pending-artifacts-hidden")
    expect(names).toContain("artifact-approval")
    expect(names).toContain("fix-artifact-no-autoapply")
    expect(names).toContain("outcome-credit")
    expect(result.checks.filter((item) => !item.passed)).toEqual([])
  }, 60000)

  test("fails when a fixture baseline already passes", async () => {
    const runner: CommandRunner = async () => ({ exitCode: 0, stdout: "", stderr: "" })
    const result = await runLearningGate({ runner })
    expect(result.passed).toBeFalse()
    const baseline = result.checks.find((item) => item.name === "task-baseline:ts-arithmetic-test")
    expect(baseline?.passed).toBeFalse()
    expect(baseline?.detail).toContain("already passes")
    const structure = result.checks.find((item) => item.name === "tasks-structure")
    expect(structure?.passed).toBeTrue()
  })

  test("fails structural validation for missing fixtures", async () => {
    const root = await makeTempDir()
    const tasksPath = path.join(root, "tasks.json")
    await fs.writeFile(
      tasksPath,
      JSON.stringify([
        {
          id: "broken-task",
          family: "broken",
          repo: "does-not-exist",
          prompt: "Fix it",
          verify: ["bun test"],
        },
      ]),
      "utf-8",
    )
    const runner: CommandRunner = async () => ({ exitCode: 1, stdout: "", stderr: "fail" })
    const result = await runLearningGate({ tasksPath, runner })
    expect(result.passed).toBeFalse()
    const structure = result.checks.find((item) => item.name === "tasks-structure")
    expect(structure?.passed).toBeFalse()
    expect(structure?.detail).toContain("missing fixture")
  })
})

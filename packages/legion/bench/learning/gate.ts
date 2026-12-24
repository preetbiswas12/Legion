// kilocode_change - new file
import * as fs from "fs/promises"
import * as os from "os"
import * as path from "path"
import { runLearningCli } from "../../src/kilocode/cli/cmd/learning"
import { AgentHarness } from "../../src/kilocode/learning"
import { benchmarkEnv, defaultRunner, loadTasks, shellArgs, type CommandRunner } from "./runner"

export type GateCheck = {
  name: string
  passed: boolean
  detail: string
}

export type GateResult = {
  passed: boolean
  checks: GateCheck[]
}

export type GateOptions = {
  tasksPath?: string
  fixtureRoot?: string
  runner?: CommandRunner
}

function arg(name: string): string | undefined {
  const index = process.argv.indexOf(`--${name}`)
  if (index === -1) return undefined
  return process.argv[index + 1]
}

function record(checks: GateCheck[], name: string, passed: boolean, detail: string): void {
  checks.push({ name, passed, detail })
}

function message(err: unknown): string {
  return err instanceof Error ? err.message : String(err)
}

async function exists(file: string): Promise<boolean> {
  try {
    await fs.access(file)
    return true
  } catch (err) {
    if ((err as NodeJS.ErrnoException)?.code === "ENOENT") return false
    throw err
  }
}

async function cleanup(dir: string): Promise<void> {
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

async function checkSuite(
  tasksPath: string,
  fixtureRoot: string,
  runner: CommandRunner,
  root: string,
  checks: GateCheck[],
) {
  let tasks
  try {
    tasks = await loadTasks(tasksPath)
  } catch (err) {
    record(checks, "tasks-structure", false, `failed to load ${tasksPath}: ${message(err)}`)
    return []
  }

  const errors: string[] = []
  if (tasks.length === 0) errors.push("suite has no tasks")
  const seen = new Set<string>()
  for (const task of tasks) {
    if (seen.has(task.id)) errors.push(`duplicate task id ${task.id}`)
    seen.add(task.id)
    if (task.verify.length === 0) errors.push(`task ${task.id} has no verify commands`)
    if (!(await exists(path.join(fixtureRoot, task.repo)))) errors.push(`task ${task.id} missing fixture ${task.repo}`)
  }
  record(
    checks,
    "tasks-structure",
    errors.length === 0,
    errors.length === 0 ? `${tasks.length} tasks with fixtures and verify commands` : errors.join("; "),
  )

  const home = path.join(root, "baseline-home")
  await fs.mkdir(home, { recursive: true })
  const env = benchmarkEnv(home)
  for (const task of tasks) {
    const name = `task-baseline:${task.id}`
    const dir = path.join(root, "baseline", task.id)
    try {
      await fs.rm(dir, { recursive: true, force: true })
      await fs.cp(path.join(fixtureRoot, task.repo), dir, { recursive: true })
      let detail = ""
      for (const command of task.setup ?? []) {
        const result = await runner({ command: shellArgs(command), cwd: dir, env })
        if (result.exitCode !== 0) {
          detail = `setup failed (${result.exitCode}): ${command}`
          break
        }
      }
      if (detail) {
        record(checks, name, false, detail)
        continue
      }
      let broken = ""
      for (const command of task.verify) {
        const result = await runner({ command: shellArgs(command), cwd: dir, env })
        if (result.exitCode !== 0) {
          broken = `${command} exited ${result.exitCode}`
          break
        }
      }
      if (!broken) {
        record(checks, name, false, "baseline verification already passes; fixture no longer exercises a fix")
        continue
      }
      record(checks, name, true, `baseline fails as expected (${broken})`)
    } catch (err) {
      record(checks, name, false, message(err))
    }
  }
  return tasks
}

async function checkLearning(root: string, checks: GateCheck[]): Promise<void> {
  const store = path.join(root, "store")
  const project = path.join(root, "project")
  await fs.mkdir(path.join(project, "src"), { recursive: true })
  const target = path.join(project, "src", "math.ts")
  const original = "export function add(a: number, b: number) {\n  return a - b\n}\n"
  await fs.writeFile(target, original, "utf-8")

  const cold = new AgentHarness(store)
  const before = await cold.context({
    dir: project,
    session: "ses_cold",
    prompt: "fix arithmetic test",
    files: ["src/math.ts"],
  })
  cold.openTurn("ses_cold", project)
  cold.recordPrompt("ses_cold", "Always use bun test before finishing. Fix the arithmetic test in src/math.ts.")
  cold.recordTool("ses_cold", {
    name: "bash",
    status: "error",
    command: "bun test",
    error: "Expected 1 to equal 2",
  })
  cold.recordTool("ses_cold", { name: "edit", status: "completed", file: target })
  const learned = await cold.closeTurn("ses_cold", { reason: "completed" })
  record(checks, "cold-context-empty", before === "", before === "" ? "fresh store injects nothing" : "unexpected cold context")

  const probe = new AgentHarness(store)
  const pending = await probe.context({
    dir: project,
    session: "ses_probe",
    prompt: "fix arithmetic test",
    files: ["src/math.ts"],
  })
  const retained =
    pending.includes("Expected 1 to equal 2") && pending.includes("Always use bun test before finishing")
  record(
    checks,
    "learning-retention",
    learned > 0 && retained,
    retained && learned > 0
      ? "warm session retrieved prior error/fix and preference insights from SQLite"
      : `learned=${learned}, context=${pending.slice(0, 240)}`,
  )

  const pendingHidden = !pending.includes("Approved Learned Artifacts") && !pending.includes("User preference observed")
  record(
    checks,
    "pending-artifacts-hidden",
    pendingHidden,
    pendingHidden ? "pending artifacts are not injected before approval" : "pending artifact leaked into context",
  )

  const graph = await new AgentHarness(store).graph(project)
  const pendingArtifacts = graph.listArtifacts({ status: "pending" })
  const memory = pendingArtifacts.find((item) => item.kind === "memory")
  const fix = pendingArtifacts.find((item) => item.kind === "fix")
  if (!memory || !fix) {
    record(checks, "artifact-approval", false, "expected pending memory and fix artifacts after turn close")
    record(checks, "fix-artifact-no-autoapply", false, "missing pending fix artifact")
  } else {
    const listed = await runLearningCli({ action: "list", status: "pending" }, { root: store, cwd: project })
    const approved = await runLearningCli({ action: "approve", id: memory.id }, { root: store, cwd: project })
    const approvedContext = await new AgentHarness(store).context({
      dir: project,
      session: "ses_approved",
      prompt: "Always use bun test before finishing",
    })
    const injected =
      approvedContext.includes("Approved Learned Artifacts") && approvedContext.includes(memory.title)
    const ok =
      listed.code === 0 &&
      listed.output.includes(memory.id) &&
      approved.code === 0 &&
      approved.output.includes("Approved artifact") &&
      injected
    record(
      checks,
      "artifact-approval",
      ok,
      ok
        ? "pending artifact listed, approved via CLI, and then injected"
        : `list=${listed.code}, approve=${approved.code}, injected=${injected}`,
    )

    const fixApproved = await runLearningCli({ action: "approve", id: fix.id }, { root: store, cwd: project })
    const fixContext = await new AgentHarness(store).context({
      dir: project,
      session: "ses_fix",
      prompt: "Expected 1 to equal 2",
      files: ["src/math.ts"],
    })
    const unchanged = (await fs.readFile(target, "utf-8")) === original
    const entries = (await fs.readdir(project)).sort()
    const safe =
      fixApproved.code === 0 &&
      fixContext.includes("[fix/approved]") &&
      unchanged &&
      entries.length === 1 &&
      entries[0] === "src"
    record(
      checks,
      "fix-artifact-no-autoapply",
      safe,
      safe
        ? "approved fix artifact is injected as a suggestion without modifying files"
        : `approve=${fixApproved.code}, injected=${fixContext.includes("[fix/approved]")}, unchanged=${unchanged}, entries=${entries.join(",")}`,
    )
  }

  const warm = new AgentHarness(store)
  warm.openTurn("ses_warm", project)
  const warmContext = await warm.context({
    dir: project,
    session: "ses_warm",
    prompt: "fix arithmetic test",
    files: ["src/math.ts"],
  })
  warm.recordTool("ses_warm", { name: "edit", status: "completed", file: target })
  await warm.closeTurn("ses_warm", { reason: "completed" })

  const reloaded = await new AgentHarness(store).graph(project)
  const stats = reloaded.stats()
  const nodes = reloaded.query({ prompt: "bun test", files: ["src/math.ts"] }).nodes
  const credited =
    stats.outcomes.total >= 2 &&
    stats.outcomes.success >= 1 &&
    stats.outcomes.credited >= 1 &&
    nodes.some((item) => (item.node.wins ?? 0) > 0 && (item.node.uses ?? 0) > 0)
  record(
    checks,
    "outcome-credit",
    warmContext.length > 0 && credited,
    credited
      ? `outcomes=${stats.outcomes.total}, success=${stats.outcomes.success}, credited=${stats.outcomes.credited}`
      : `outcomes=${stats.outcomes.total}, success=${stats.outcomes.success}, credited=${stats.outcomes.credited}, warmContext=${warmContext.length > 0}`,
  )
}

export async function runLearningGate(opts: GateOptions = {}): Promise<GateResult> {
  const base = import.meta.dir
  const tasksPath = opts.tasksPath ?? path.join(base, "tasks", "learn-repeat.json")
  const fixtureRoot = opts.fixtureRoot ?? path.join(base, "fixtures")
  const runner = opts.runner ?? defaultRunner
  const checks: GateCheck[] = []
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "legion-learning-gate-"))
  try {
    const tasks = await checkSuite(tasksPath, fixtureRoot, runner, root, checks)
    if (tasks.length > 0) {
      try {
        await checkLearning(root, checks)
      } catch (err) {
        record(checks, "gate-runtime", false, `learning checks failed: ${message(err)}`)
      }
    }
  } catch (err) {
    record(checks, "gate-runtime", false, message(err))
  } finally {
    await cleanup(root).catch((err) => console.error("learning gate cleanup failed:", err))
  }
  return { passed: checks.length > 0 && checks.every((item) => item.passed), checks }
}

async function main(): Promise<void> {
  const tasks = arg("tasks")
  const fixtures = arg("fixtures")
  const result = await runLearningGate({
    ...(tasks ? { tasksPath: path.resolve(tasks) } : {}),
    ...(fixtures ? { fixtureRoot: path.resolve(fixtures) } : {}),
  })
  if (process.argv.includes("--json")) {
    console.log(JSON.stringify(result, null, 2))
  } else {
    for (const check of result.checks) {
      console.log(`${check.passed ? "PASS" : "FAIL"} ${check.name}: ${check.detail}`)
    }
    const failed = result.checks.filter((item) => !item.passed).length
    console.log(result.passed ? "Learning gate passed." : `Learning gate failed (${failed} failed checks).`)
  }
  if (!result.passed) process.exitCode = 1
}

if (import.meta.main) await main()

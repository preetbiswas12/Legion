// kilocode_change - new file
import { Database } from "bun:sqlite"
import * as fs from "fs/promises"
import * as os from "os"
import * as path from "path"

export type BenchTask = {
  id: string
  family: string
  repo: string
  prompt: string
  setup?: string[]
  verify: string[]
}

export type CommandResult = {
  exitCode: number
  stdout: string
  stderr: string
}

export type CommandInput = {
  command: string[]
  cwd: string
  env: Record<string, string>
}

export type CommandRunner = (input: CommandInput) => Promise<CommandResult>

export type TaskResult = {
  task: string
  family: string
  run: number
  passed: boolean
  setupPassed: boolean
  agentExit: number
  verifyExit: number
  durationMs: number
  toolCalls: number
  toolErrors: number
  learnedNodes: number
  verifyOutput: string
}

export type SuiteResult = {
  suite: string
  mode: "cold" | "warm"
  model: string
  runs: number
  passed: number
  passRate: number
  results: TaskResult[]
}

export type SuiteSummary = Pick<SuiteResult, "suite" | "mode" | "model" | "runs" | "passed" | "passRate">

export type SuiteBaseline = {
  passRate: number
  suite?: string
  mode?: "cold" | "warm"
}

export type SuiteGate = {
  minPassRate?: number
  baseline?: SuiteBaseline
  tolerance?: number
}

export type SuiteVerdict = {
  passed: boolean
  reasons: string[]
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
}

export function shellArgs(command: string): string[] {
  return process.platform === "win32" ? ["cmd", "/c", command] : ["sh", "-c", command]
}

export const defaultRunner: CommandRunner = async (input) => {
  try {
    const proc = Bun.spawn(input.command, {
      cwd: input.cwd,
      env: { ...process.env, ...input.env },
      stdout: "pipe",
      stderr: "pipe",
      windowsHide: true,
    })
    const [stdout, stderr, exitCode] = await Promise.all([
      new Response(proc.stdout).text(),
      new Response(proc.stderr).text(),
      proc.exited,
    ])
    return { exitCode, stdout, stderr }
  } catch (err) {
    return {
      exitCode: 1,
      stdout: "",
      stderr: err instanceof Error ? err.message : String(err),
    }
  }
}

export function benchmarkEnv(home: string): Record<string, string> {
  return {
    HOME: home,
    USERPROFILE: home,
    KILO_TEST_HOME: home,
    XDG_DATA_HOME: path.join(home, "data"),
    XDG_CONFIG_HOME: path.join(home, "config"),
    XDG_STATE_HOME: path.join(home, "state"),
    XDG_CACHE_HOME: path.join(home, "cache"),
  }
}

async function learnedNodes(home: string): Promise<number> {
  const dir = path.join(home, ".legion", "learning")
  let total = 0
  const dbFile = path.join(dir, "learning.db")
  let hasDb = false
  try {
    await fs.access(dbFile)
    hasDb = true
  } catch (err) {
    if ((err as NodeJS.ErrnoException)?.code !== "ENOENT") void err
  }
  if (hasDb) {
    const db = new Database(dbFile)
    try {
      const row = db.query("SELECT COUNT(*) as count FROM nodes").get() as { count: number } | null
      total += Number(row?.count ?? 0) || 0
    } catch (err) {
      // A graph database without a nodes table simply has nothing learned yet.
      void err
    } finally {
      db.close()
    }
  }
  let files: string[] = []
  try {
    files = await fs.readdir(dir)
  } catch (err) {
    if ((err as NodeJS.ErrnoException)?.code === "ENOENT") return total
    throw err
  }
  for (const file of files) {
    if (!file.endsWith(".json")) continue
    try {
      const parsed = JSON.parse(await fs.readFile(path.join(dir, file), "utf-8")) as unknown
      if (isRecord(parsed) && isRecord(parsed.nodes)) total += Object.keys(parsed.nodes).length
    } catch (err) {
      // A malformed legacy graph file should not fail the benchmark.
      void err
    }
  }
  return total
}

export function parseRunEvents(stdout: string): { toolCalls: number; toolErrors: number } {
  let toolCalls = 0
  let toolErrors = 0
  const seen = new Set<string>()
  for (const line of stdout.split(/\r?\n/)) {
    const trimmed = line.trim()
    if (!trimmed.startsWith("{")) continue
    let event: unknown
    try {
      event = JSON.parse(trimmed)
    } catch (err) {
      // Non-JSON lines are expected from CLI banners/logs; skip them.
      void err
      continue
    }
    if (!isRecord(event)) continue
    if (event.type !== "message.part.updated") continue
    const props = event.properties
    if (!isRecord(props) || !isRecord(props.part)) continue
    const part = props.part
    if (part.type !== "tool" || typeof part.id !== "string" || !isRecord(part.state)) continue
    const status = part.state.status
    if (status !== "completed" && status !== "error") continue
    const key = `${part.id}:${status}`
    if (seen.has(key)) continue
    seen.add(key)
    toolCalls += 1
    if (status === "error") toolErrors += 1
  }
  return { toolCalls, toolErrors }
}

export async function loadTasks(file: string): Promise<BenchTask[]> {
  const parsed = JSON.parse(await fs.readFile(file, "utf-8")) as unknown
  if (!Array.isArray(parsed)) throw new Error(`Benchmark task file must be an array: ${file}`)
  return parsed.map((item, index) => {
    if (!isRecord(item)) throw new Error(`Invalid task at index ${index}: expected object`)
    if (typeof item.id !== "string" || typeof item.family !== "string" || typeof item.repo !== "string") {
      throw new Error(`Invalid task at index ${index}: missing id/family/repo`)
    }
    if (typeof item.prompt !== "string" || !Array.isArray(item.verify) || item.verify.some((v) => typeof v !== "string")) {
      throw new Error(`Invalid task ${item.id}: missing prompt/verify`)
    }
    const setup = Array.isArray(item.setup) ? item.setup.filter((v): v is string => typeof v === "string") : []
    return {
      id: item.id,
      family: item.family,
      repo: item.repo,
      prompt: item.prompt,
      setup,
      verify: item.verify as string[],
    }
  })
}

export async function runTask(input: {
  task: BenchTask
  run: number
  model: string
  fixtureRoot: string
  workRoot: string
  home: string
  workdir?: string
  cliCwd?: string
  cli?: string[]
  runner?: CommandRunner
}): Promise<TaskResult> {
  const runner = input.runner ?? defaultRunner
  const started = Date.now()
  const workdir = input.workdir ?? path.join(input.workRoot, `${input.task.id}-${input.run}`)
  await fs.rm(workdir, { recursive: true, force: true })
  await fs.mkdir(workdir, { recursive: true })
  await fs.cp(path.join(input.fixtureRoot, input.task.repo), workdir, { recursive: true })
  await fs.mkdir(input.home, { recursive: true })
  const env = benchmarkEnv(input.home)

  let setupPassed = true
  for (const command of input.task.setup ?? []) {
    const result = await runner({ command: shellArgs(command), cwd: workdir, env })
    if (result.exitCode !== 0) {
      setupPassed = false
      break
    }
  }

  if (!setupPassed) {
    return {
      task: input.task.id,
      family: input.task.family,
      run: input.run,
      passed: false,
      setupPassed: false,
      agentExit: -1,
      verifyExit: -1,
      durationMs: Date.now() - started,
      toolCalls: 0,
      toolErrors: 0,
      learnedNodes: 0,
      verifyOutput: "setup failed",
    }
  }

  const cli = input.cli ?? ["bun", "--conditions=browser", "src/index.ts", "run"]
  const cliCwd = input.cliCwd ?? path.resolve(import.meta.dir, "..", "..")
  const agent = await runner({
    command: [...cli, "--format", "json", "--dir", workdir, "--model", input.model, input.task.prompt],
    cwd: cliCwd,
    env,
  })
  const events = parseRunEvents(agent.stdout)

  let verifyExit = 0
  const output: string[] = []
  for (const command of input.task.verify) {
    const result = await runner({ command: shellArgs(command), cwd: workdir, env })
    output.push(`${command}: exit ${result.exitCode}\n${result.stdout}\n${result.stderr}`)
    if (result.exitCode !== 0) verifyExit = result.exitCode || 1
  }

  return {
    task: input.task.id,
    family: input.task.family,
    run: input.run,
    passed: agent.exitCode === 0 && verifyExit === 0,
    setupPassed: true,
    agentExit: agent.exitCode,
    verifyExit,
    durationMs: Date.now() - started,
    toolCalls: events.toolCalls,
    toolErrors: events.toolErrors,
    learnedNodes: await learnedNodes(input.home),
    verifyOutput: output.join("\n").slice(0, 2000),
  }
}

export async function runSuite(input: {
  suite: string
  tasks: BenchTask[]
  runs: number
  mode: "cold" | "warm"
  model: string
  fixtureRoot: string
  workRoot: string
  homeRoot: string
  cliCwd?: string
  cli?: string[]
  runner?: CommandRunner
}): Promise<SuiteResult> {
  const results: TaskResult[] = []
  for (const task of input.tasks) {
    const warmHome = path.join(input.homeRoot, "warm", task.family)
    for (let run = 1; run <= input.runs; run += 1) {
      const home =
        input.mode === "warm" ? warmHome : path.join(input.homeRoot, "cold", task.family, `run-${run}`)
      // Warm runs reuse one project directory so project-scoped learning in the
      // shared warm home is retrieved across runs; cold runs stay isolated.
      const workdir =
        input.mode === "warm" ? path.join(input.workRoot, "warm", task.id) : undefined
      results.push(
        await runTask({
          task,
          run,
          model: input.model,
          fixtureRoot: input.fixtureRoot,
          workRoot: input.workRoot,
          home,
          workdir,
          cliCwd: input.cliCwd,
          cli: input.cli,
          runner: input.runner,
        }),
      )
    }
  }
  const passed = results.filter((item) => item.passed).length
  return {
    suite: input.suite,
    mode: input.mode,
    model: input.model,
    runs: results.length,
    passed,
    passRate: results.length > 0 ? passed / results.length : 0,
    results,
  }
}

export function checkSuiteVerdict(summary: SuiteSummary, gate: SuiteGate): SuiteVerdict {
  const reasons: string[] = []
  const epsilon = 1e-9

  if (gate.minPassRate !== undefined && summary.passRate + epsilon < gate.minPassRate) {
    reasons.push(`pass rate ${summary.passRate.toFixed(4)} is below minimum ${gate.minPassRate.toFixed(4)}`)
  }

  if (gate.baseline) {
    const baseline = gate.baseline
    if (baseline.suite && baseline.suite !== summary.suite) {
      reasons.push(`suite mismatch: expected ${baseline.suite}, got ${summary.suite}`)
    }
    if (baseline.mode && baseline.mode !== summary.mode) {
      reasons.push(`mode mismatch: expected ${baseline.mode}, got ${summary.mode}`)
    }
    const tolerance = Math.max(0, gate.tolerance ?? 0)
    const floor = baseline.passRate - tolerance
    if (summary.passRate + epsilon < floor) {
      reasons.push(
        `pass rate ${summary.passRate.toFixed(4)} regressed below baseline ${baseline.passRate.toFixed(4)} (tolerance ${tolerance.toFixed(4)})`,
      )
    }
  }

  return { passed: reasons.length === 0, reasons }
}

export async function makeTempRoot(prefix = "legion-learning-bench-"): Promise<string> {
  return fs.mkdtemp(path.join(os.tmpdir(), prefix))
}

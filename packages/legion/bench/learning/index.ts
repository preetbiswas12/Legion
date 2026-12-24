// kilocode_change - new file
import * as fs from "fs/promises"
import * as path from "path"
import {
  checkSuiteVerdict,
  loadTasks,
  makeTempRoot,
  runSuite,
  type SuiteBaseline,
} from "./runner"

function arg(name: string): string | undefined {
  const index = process.argv.indexOf(`--${name}`)
  if (index === -1) return undefined
  return process.argv[index + 1]
}

function flag(name: string): boolean {
  return process.argv.includes(`--${name}`)
}

async function readBaseline(file: string): Promise<SuiteBaseline> {
  const parsed = JSON.parse(await fs.readFile(path.resolve(file), "utf-8")) as unknown
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
    throw new Error(`Invalid baseline file: ${file}`)
  }
  const record = parsed as Record<string, unknown>
  if (typeof record.passRate !== "number" || !Number.isFinite(record.passRate)) {
    throw new Error(`Baseline file missing numeric passRate: ${file}`)
  }
  const baseline: SuiteBaseline = { passRate: record.passRate }
  if (typeof record.suite === "string") baseline.suite = record.suite
  if (record.mode === "cold" || record.mode === "warm") baseline.mode = record.mode
  return baseline
}

async function main() {
  const tasksPath = path.resolve(arg("tasks") ?? path.join(import.meta.dir, "tasks", "learn-repeat.json"))
  const tasks = await loadTasks(tasksPath)
  if (flag("list")) {
    console.log(JSON.stringify(tasks.map((task) => ({ id: task.id, family: task.family, repo: task.repo })), null, 2))
    return
  }
  const model = arg("model")
  if (!model) {
    console.error(
      "Usage: bun run bench/learning/index.ts --model provider/model [--mode cold|warm] [--runs N] [--tasks path] [--out path] [--min-pass-rate 0..1] [--baseline path] [--tolerance 0..1] [--keep] | --list [--tasks path]",
    )
    process.exitCode = 1
    return
  }
  const minRaw = arg("min-pass-rate")
  const minPassRate = minRaw === undefined ? undefined : Number(minRaw)
  if (minPassRate !== undefined && (!Number.isFinite(minPassRate) || minPassRate < 0 || minPassRate > 1)) {
    console.error(`Invalid --min-pass-rate: ${minRaw}`)
    process.exitCode = 1
    return
  }
  const toleranceRaw = arg("tolerance")
  const tolerance = toleranceRaw === undefined ? undefined : Number(toleranceRaw)
  if (tolerance !== undefined && (!Number.isFinite(tolerance) || tolerance < 0 || tolerance > 1)) {
    console.error(`Invalid --tolerance: ${toleranceRaw}`)
    process.exitCode = 1
    return
  }
  const baselineFile = arg("baseline")
  let baseline: SuiteBaseline | undefined
  if (baselineFile) {
    try {
      baseline = await readBaseline(baselineFile)
    } catch (err) {
      console.error(err instanceof Error ? err.message : String(err))
      process.exitCode = 1
      return
    }
  }
  const mode = arg("mode") === "warm" ? "warm" : "cold"
  const runs = Math.max(1, Number(arg("runs") ?? "1"))
  const root = await makeTempRoot()
  const fixtureRoot = path.join(import.meta.dir, "fixtures")
  const suite = path.basename(tasksPath, ".json")
  const result = await runSuite({
    suite,
    tasks,
    runs,
    mode,
    model,
    fixtureRoot,
    workRoot: path.join(root, "work"),
    homeRoot: path.join(root, "homes"),
  })
  const gate = checkSuiteVerdict(result, { minPassRate, baseline, tolerance })

  const summary = {
    suite: result.suite,
    mode: result.mode,
    model: result.model,
    runs: result.runs,
    passed: result.passed,
    passRate: result.passRate,
    gate,
    results: result.results,
  }
  const out = arg("out")
  if (out) await fs.writeFile(path.resolve(out), JSON.stringify(summary, null, 2), "utf-8")
  console.log(JSON.stringify(summary, null, 2))
  if (!gate.passed) {
    console.error(`Benchmark gate failed:\n${gate.reasons.map((reason) => `- ${reason}`).join("\n")}`)
    process.exitCode = 1
  }
  if (!flag("keep")) await fs.rm(root, { recursive: true, force: true })
}

await main()

// kilocode_change - new file
import * as Log from "@opencode-ai/core/util/log"
import { formatMemoryContext } from "@/kilocode/memory"
import { LearningGraph } from "./graph"
import { extractTurnInsights, maybeRunLlmDistiller, type ToolTrace, type TurnTrace } from "./distiller"
import type { LearningStats } from "./types"

const log = Log.create({ service: "learning.harness" })

export class AgentHarness {
  private readonly graphs = new Map<string, LearningGraph>()
  private readonly turns = new Map<string, TurnTrace>()
  private readonly root?: string

  constructor(root?: string) {
    this.root = root
  }

  async graph(dir: string): Promise<LearningGraph> {
    const key = dir.toLowerCase()
    const existing = this.graphs.get(key)
    if (existing) {
      await existing.load()
      return existing
    }
    const created = new LearningGraph(dir, this.root)
    await created.load()
    this.graphs.set(key, created)
    return created
  }

  openTurn(session: string, dir: string): void {
    this.turns.set(session, {
      session,
      dir,
      started: Date.now(),
      prompt: "",
      files: [],
      tools: [],
    })
  }

  recordPrompt(session: string, text: string, files?: string[]): void {
    const trace = this.turns.get(session)
    if (!trace) return
    if (text.trim().length > 0) trace.prompt = text.trim()
    if (files) {
      for (const file of files) {
        if (!trace.files.includes(file)) trace.files.push(file)
      }
    }
  }

  recordTool(session: string, tool: ToolTrace): void {
    const trace = this.turns.get(session)
    if (!trace) return
    trace.tools.push(tool)
    if (tool.file && !trace.files.includes(tool.file)) {
      trace.files.push(tool.file)
    }
  }

  async closeTurn(session: string): Promise<number> {
    const trace = this.turns.get(session)
    if (!trace) return 0
    this.turns.delete(session)

    const graph = await this.graph(trace.dir)
    const deterministic = extractTurnInsights(graph, trace)
    const distilled = await maybeRunLlmDistiller(graph, trace)
    await graph.save().catch((err) => log.warn("failed saving learning graph", { err }))
    return deterministic + distilled
  }

  async context(input: {
    dir: string
    session?: string
    prompt?: string
    files?: string[]
  }): Promise<string> {
    const graph = await this.graph(input.dir)
    const query = graph.query({
      prompt: input.prompt,
      files: input.files,
      session: input.session,
      limit: 8,
    })
    const memory = await formatMemoryContext(input.dir).catch(() => "")

    const sections: string[] = []
    if (query.summary) sections.push(query.summary)
    if (memory.trim().length > 0) sections.push(memory.trim().slice(0, 1200))
    if (sections.length === 0) return ""

    return ["<legion_learning>", ...sections, "</legion_learning>"].join("\n\n")
  }

  async stats(dir: string, session?: string): Promise<LearningStats> {
    const graph = await this.graph(dir)
    return graph.stats(session)
  }

  async clear(dir: string): Promise<void> {
    const graph = await this.graph(dir)
    await graph.clear()
  }
}

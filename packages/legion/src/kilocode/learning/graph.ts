// kilocode_change - new file
import { createHash } from "crypto"
import * as fs from "fs/promises"
import * as path from "path"
import * as Log from "@opencode-ai/core/util/log"
import type {
  EdgeKind,
  GraphEdge,
  GraphNode,
  LearningGraphData,
  LearningStats,
  NodeKind,
  QueryInput,
  QueryResult,
  Scope,
  ScoredNode,
  ToolStat,
} from "./types"

const log = Log.create({ service: "learning.graph" })

const VERSION = 1
const MAX_NODES = 400
const MAX_EDGES = 1200
const HALF_LIFE_MS = 14 * 24 * 60 * 60 * 1000
const STOPWORDS = new Set([
  "the",
  "and",
  "for",
  "with",
  "that",
  "this",
  "from",
  "into",
  "your",
  "have",
  "what",
  "when",
  "where",
  "how",
  "can",
  "use",
  "file",
  "code",
  "make",
  "want",
  "add",
  "fix",
])

function defaultRoot(): string {
  const home = process.env.HOME || process.env.USERPROFILE || process.cwd()
  return path.join(home, ".legion", "learning")
}

export function projectKey(dir: string): string {
  const norm = path.resolve(dir).toLowerCase()
  return createHash("sha256").update(norm).digest("hex").slice(0, 16)
}

export function tokenize(text: string): string[] {
  const raw = text
    .toLowerCase()
    .split(/[^a-z0-9_./-]+/)
    .filter((token) => token.length >= 3 && !STOPWORDS.has(token))
  return Array.from(new Set(raw))
}

export function nodeId(kind: NodeKind, label: string, scope: Scope, session?: string): string {
  const base = scope === "session" && session ? `${kind}:${session}:${label}` : `${kind}:${label}`
  return createHash("sha256").update(base).digest("hex").slice(0, 16)
}

function emptyData(project: string): LearningGraphData {
  return {
    version: VERSION,
    project,
    nodes: {},
    edges: [],
    tools: {},
    updated: Date.now(),
  }
}

export class LearningGraph {
  private readonly dir: string
  private readonly root: string
  private data: LearningGraphData
  private loaded = false
  private dirty = false

  constructor(dir: string, root?: string) {
    this.dir = path.resolve(dir)
    this.root = root ?? defaultRoot()
    this.data = emptyData(this.dir)
  }

  filePath(): string {
    return path.join(this.root, `${projectKey(this.dir)}.json`)
  }

  async load(): Promise<LearningGraphData> {
    if (this.loaded) return this.data
    try {
      const raw = await fs.readFile(this.filePath(), "utf-8")
      const parsed = JSON.parse(raw) as Partial<LearningGraphData>
      if (parsed && typeof parsed === "object" && parsed.nodes && parsed.edges) {
        this.data = {
          version: parsed.version ?? VERSION,
          project: parsed.project ?? this.dir,
          nodes: parsed.nodes,
          edges: parsed.edges,
          tools: parsed.tools ?? {},
          updated: parsed.updated ?? Date.now(),
        }
      }
    } catch {
      this.data = emptyData(this.dir)
    }
    this.loaded = true
    return this.data
  }

  async save(): Promise<void> {
    if (!this.dirty && this.loaded) return
    this.prune()
    this.data.updated = Date.now()
    await fs.mkdir(this.root, { recursive: true })
    const file = this.filePath()
    const temp = `${file}.${process.pid}.${Date.now()}.tmp`
    await fs.writeFile(temp, JSON.stringify(this.data, null, 2), "utf-8")
    await fs.rename(temp, file)
    this.dirty = false
    log.debug("saved learning graph", { file, nodes: Object.keys(this.data.nodes).length })
  }

  upsertNode(input: {
    kind: NodeKind
    label: string
    summary: string
    scope?: Scope
    session?: string
    weight?: number
    meta?: Record<string, string | number | boolean>
  }): GraphNode {
    const scope = input.scope ?? "project"
    const id = nodeId(input.kind, input.label, scope, input.session)
    const now = Date.now()
    const prev = this.data.nodes[id]
    const boost = input.weight ?? 1

    if (prev) {
      const next: GraphNode = {
        ...prev,
        summary: input.summary.length >= prev.summary.length ? input.summary : prev.summary,
        weight: Math.min(20, prev.weight + boost * 0.5),
        hits: prev.hits + 1,
        updated: now,
        meta: input.meta ? { ...prev.meta, ...input.meta } : prev.meta,
      }
      this.data.nodes[id] = next
      this.dirty = true
      return next
    }

    const node: GraphNode = {
      id,
      kind: input.kind,
      label: input.label,
      summary: input.summary,
      scope,
      session: scope === "session" ? input.session : undefined,
      weight: Math.min(20, boost),
      hits: 1,
      created: now,
      updated: now,
      meta: input.meta,
    }
    this.data.nodes[id] = node
    this.dirty = true
    return node
  }

  addEdge(input: { from: string; to: string; kind: EdgeKind; weight?: number; session?: string }): GraphEdge | undefined {
    if (input.from === input.to) return undefined
    if (!this.data.nodes[input.from] || !this.data.nodes[input.to]) return undefined
    const now = Date.now()
    const boost = input.weight ?? 1
    const prev = this.data.edges.find(
      (edge) => edge.from === input.from && edge.to === input.to && edge.kind === input.kind,
    )
    if (prev) {
      prev.weight = Math.min(20, prev.weight + boost * 0.5)
      prev.hits += 1
      prev.updated = now
      this.dirty = true
      return prev
    }

    const edge: GraphEdge = {
      from: input.from,
      to: input.to,
      kind: input.kind,
      weight: Math.min(20, boost),
      hits: 1,
      updated: now,
      session: input.session,
    }
    this.data.edges.push(edge)
    this.dirty = true
    return edge
  }

  recordTool(input: { name: string; ok: boolean; durationMs?: number; error?: string }): ToolStat {
    const prev = this.data.tools[input.name] ?? {
      name: input.name,
      calls: 0,
      successes: 0,
      failures: 0,
      totalMs: 0,
    }
    const next: ToolStat = {
      name: input.name,
      calls: prev.calls + 1,
      successes: prev.successes + (input.ok ? 1 : 0),
      failures: prev.failures + (input.ok ? 0 : 1),
      totalMs: prev.totalMs + Math.max(0, input.durationMs ?? 0),
      lastError: input.ok ? prev.lastError : (input.error ?? prev.lastError),
    }
    this.data.tools[input.name] = next
    this.dirty = true
    return next
  }

  query(input: QueryInput): QueryResult {
    const now = Date.now()
    const limit = input.limit ?? 8
    const terms = new Set([
      ...tokenize(input.prompt ?? ""),
      ...(input.files ?? []).flatMap((file) => tokenize(file)),
    ])
    const fileSet = new Set((input.files ?? []).map((file) => file.toLowerCase()))

    const scores = new Map<string, number>()

    for (const node of Object.values(this.data.nodes)) {
      if (node.scope === "session" && input.session && node.session !== input.session) continue

      const age = Math.max(0, now - node.updated)
      const recency = Math.pow(0.5, age / HALF_LIFE_MS)
      const base = Math.log1p(node.weight) * recency
      const sessionBoost = node.scope === "session" && node.session === input.session ? 1.5 : 1

      let match = 0
      const hay = `${node.label} ${node.summary}`.toLowerCase()
      for (const term of terms) {
        if (hay.includes(term)) match += 1.2
      }
      if (node.kind === "file" && fileSet.has(node.label.toLowerCase())) {
        match += 3.0
      }
      if (node.kind === "preference" || node.kind === "pattern") {
        match += 0.8
      }

      const score = (base + match) * sessionBoost
      if (score > 0.2) scores.set(node.id, score)
    }

    // Spreading activation along graph edges (1-hop) so matching files/errors surface linked fixes & co-edits
    const initial = Array.from(scores.entries())
    for (const [id, parentScore] of initial) {
      for (const edge of this.data.edges) {
        if (edge.from !== id && edge.to !== id) continue
        const neighborId = edge.from === id ? edge.to : edge.from
        const neighbor = this.data.nodes[neighborId]
        if (!neighbor) continue
        if (neighbor.scope === "session" && input.session && neighbor.session !== input.session) continue

        const edgeBoost = edge.kind === "FIXED_BY" ? 0.85 : edge.kind === "CO_MODIFIED" ? 0.55 : 0.45
        const propagated = parentScore * edgeBoost * Math.min(1.5, Math.log1p(edge.weight))
        const prev = scores.get(neighborId) ?? 0
        if (propagated > prev) scores.set(neighborId, propagated)
      }
    }

    const ranked: ScoredNode[] = Array.from(scores.entries())
      .map(([id, score]) => ({ node: this.data.nodes[id], score }))
      .filter((item) => Boolean(item.node))
      .sort((a, b) => b.score - a.score)
      .slice(0, limit)

    const weakTools = Object.values(this.data.tools)
      .filter((tool) => tool.calls >= 2 && tool.failures / tool.calls >= 0.3)
      .sort((a, b) => b.failures / b.calls - a.failures / a.calls)
      .slice(0, 4)

    return {
      nodes: ranked,
      tools: weakTools,
      summary: formatQuerySummary(ranked, weakTools),
    }
  }

  stats(session?: string): LearningStats {
    const all = Object.values(this.data.nodes)
    const sessionNodes = session ? all.filter((node) => node.scope === "session" && node.session === session).length : 0
    const topNodes = [...all].sort((a, b) => b.weight * b.hits - a.weight * a.hits).slice(0, 6)
    const weakTools = Object.values(this.data.tools)
      .filter((tool) => tool.failures > 0)
      .sort((a, b) => b.failures - a.failures)
      .slice(0, 5)

    return {
      project: this.dir,
      totalNodes: all.length,
      sessionNodes,
      totalEdges: this.data.edges.length,
      toolCount: Object.keys(this.data.tools).length,
      topNodes,
      weakTools,
      updated: this.data.updated,
    }
  }

  async clear(): Promise<void> {
    this.data = emptyData(this.dir)
    this.loaded = true
    this.dirty = true
    await this.save()
  }

  private prune(): void {
    const keys = Object.keys(this.data.nodes)
    if (keys.length > MAX_NODES) {
      const keep = Object.values(this.data.nodes)
        .sort((a, b) => b.weight * 10 + b.updated / 1e12 - (a.weight * 10 + a.updated / 1e12))
        .slice(0, MAX_NODES)
      const next: Record<string, GraphNode> = {}
      for (const node of keep) next[node.id] = node
      this.data.nodes = next
    }

    this.data.edges = this.data.edges
      .filter((edge) => Boolean(this.data.nodes[edge.from] && this.data.nodes[edge.to]))
      .sort((a, b) => b.weight * 10 + b.updated / 1e12 - (a.weight * 10 + a.updated / 1e12))
      .slice(0, MAX_EDGES)
  }
}

function formatQuerySummary(nodes: ScoredNode[], tools: ToolStat[]): string {
  if (nodes.length === 0 && tools.length === 0) return ""
  const lines: string[] = []
  if (nodes.length > 0) {
    lines.push("## Learned Project & Session Insights")
    for (const item of nodes) {
      const tag = item.node.scope === "session" ? "session" : "project"
      lines.push(`- [${item.node.kind}/${tag}] ${item.node.label}: ${item.node.summary}`)
    }
  }
  if (tools.length > 0) {
    lines.push("## Tool Reliability Notes")
    for (const tool of tools) {
      const pct = Math.round((tool.failures / tool.calls) * 100)
      const err = tool.lastError ? ` (last: ${tool.lastError.slice(0, 120)})` : ""
      lines.push(`- ${tool.name}: ${pct}% failure rate across ${tool.calls} calls${err}`)
    }
  }
  return lines.join("\n").slice(0, 1600)
}

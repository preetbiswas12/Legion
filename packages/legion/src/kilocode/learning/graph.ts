// kilocode_change - new file
import { createHash } from "crypto"
import * as fs from "fs/promises"
import * as path from "path"
import * as Log from "@opencode-ai/core/util/log"
import type {
  ArtifactKind,
  ArtifactStatus,
  ArtifactSummary,
  ConsolidationResult,
  EdgeKind,
  GraphEdge,
  GraphNode,
  LearningGraphData,
  LearningStats,
  LearnedArtifact,
  NodeKind,
  OutcomeRecord,
  OutcomeStatus,
  OutcomeSummary,
  QueryInput,
  QueryResult,
  Scope,
  ScoredNode,
  ToolStat,
  VerifyResult,
} from "./types"
import { mergeGraphData } from "./merge"
import { dbPath, readGraph, updateGraph, writeGraph } from "./store"

const log = Log.create({ service: "learning.graph" })

const VERSION = 4
const MAX_NODES = 400
const MAX_EDGES = 1200
const MAX_OUTCOMES = 200
const MAX_ARTIFACTS = 400
const HALF_LIFE_MS = 14 * 24 * 60 * 60 * 1000
const VERIFY_INTERVAL_MS = 5 * 60 * 1000
const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000
const STALE_PRUNE_WEIGHT = 0.4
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
    outcomes: [],
    artifacts: {},
    verifiedAt: 0,
    updated: Date.now(),
  }
}

function snapshot(data: LearningGraphData): LearningGraphData {
  return structuredClone(data)
}

function round(value: number): number {
  return Math.round(value * 10000) / 10000
}

function normalizeLabel(label: string): string {
  return label
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
}

function normalizeFile(file: string): string {
  return file.replace(/\\/g, "/").replace(/^\.\//, "").toLowerCase()
}

function fileMatches(label: string, files: string[]): boolean {
  const target = normalizeFile(label)
  if (!target) return false
  for (const file of files) {
    const candidate = normalizeFile(file)
    if (!candidate) continue
    if (candidate === target) return true
    if (candidate.endsWith(`/${target}`) || target.endsWith(`/${candidate}`)) return true
  }
  return false
}

export class LearningGraph {
  private readonly dir: string
  private readonly root: string
  private data: LearningGraphData
  private base: LearningGraphData | undefined
  private loaded = false
  private dirty = false
  private loading: Promise<LearningGraphData> | undefined

  constructor(dir: string, root?: string) {
    this.dir = path.resolve(dir)
    this.root = root ?? defaultRoot()
    this.data = emptyData(this.dir)
  }

  filePath(): string {
    return dbPath(this.root)
  }

  async load(): Promise<LearningGraphData> {
    if (this.loaded) return this.data
    if (!this.loading) this.loading = this.read()
    return this.loading
  }

  private async read(): Promise<LearningGraphData> {
    try {
      const data = await readGraph(this.root, projectKey(this.dir), this.dir)
      this.data = data ?? emptyData(this.dir)
    } catch (err) {
      log.warn("failed loading learning graph", { file: this.filePath(), err })
      this.data = emptyData(this.dir)
    }
    this.base = snapshot(this.data)
    this.loaded = true
    return this.data
  }

  async save(): Promise<void> {
    if (!this.loaded) await this.load()
    if (!this.dirty) return
    const key = projectKey(this.dir)
    const base = this.base ?? emptyData(this.dir)
    const local = snapshot(this.data)
    local.updated = Math.max(local.updated, Date.now())
    const result = await updateGraph(this.root, key, (remote) => {
      if (!remote) return pruneData(local)
      return pruneData(mergeGraphData(base, local, remote))
    })
    this.data = result
    this.base = snapshot(result)
    this.dirty = false
    log.debug("saved learning graph", { file: this.filePath(), nodes: Object.keys(result.nodes).length })
  }

  async refresh(): Promise<void> {
    if (!this.loaded) {
      await this.load()
      return
    }
    const key = projectKey(this.dir)
    try {
      const remote = await readGraph(this.root, key, this.dir)
      if (!remote) return
      const base = this.base ?? emptyData(this.dir)
      this.data = mergeGraphData(base, snapshot(this.data), remote)
      this.base = snapshot(remote)
    } catch (err) {
      log.warn("failed refreshing learning graph", { err })
    }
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
        summary: input.summary.length > 0 ? input.summary : prev.summary,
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

  recordOutcome(input: {
    session: string
    status: OutcomeStatus
    retrieved?: string[]
    toolCalls?: number
    toolErrors?: number
    reason?: string
  }): OutcomeRecord {
    const now = Date.now()
    const retrieved = Array.from(new Set(input.retrieved ?? [])).filter((id) => Boolean(this.data.nodes[id]))
    for (const id of retrieved) {
      const node = this.data.nodes[id]
      if (!node) continue
      node.uses = (node.uses ?? 0) + 1
      if (input.status === "success") {
        node.wins = (node.wins ?? 0) + 1
        node.weight = Math.min(20, round(node.weight * 1.05 + 0.1))
      } else if (input.status === "failure") {
        node.losses = (node.losses ?? 0) + 1
        node.weight = Math.max(0.1, round(node.weight * 0.92))
      }
    }
    const record: OutcomeRecord = {
      session: input.session,
      at: now,
      status: input.status,
      reason: input.reason,
      retrieved,
      toolCalls: input.toolCalls ?? 0,
      toolErrors: input.toolErrors ?? 0,
    }
    this.data.outcomes.push(record)
    if (this.data.outcomes.length > MAX_OUTCOMES) this.data.outcomes = this.data.outcomes.slice(-MAX_OUTCOMES)
    this.dirty = true
    return record
  }

  proposeArtifact(input: {
    kind: ArtifactKind
    title: string
    body: string
    files?: string[]
    session?: string
    evidence?: string
  }): LearnedArtifact {
    const title = input.title.trim().slice(0, 160) || "Untitled artifact"
    const body = input.body.trim().slice(0, 4000)
    const files = Array.from(new Set((input.files ?? []).map((file) => file.trim().replace(/\\/g, "/")).filter(Boolean)))
    const key = normalizeLabel(title) || title.toLowerCase()
    const id = createHash("sha256").update(`${input.kind}:${key}`).digest("hex").slice(0, 16)
    const now = Date.now()
    const prev = this.data.artifacts[id]
    if (prev) {
      if (prev.status !== "pending") return prev
      const next: LearnedArtifact = {
        ...prev,
        title,
        body: body.length > 0 ? body : prev.body,
        files: files.length > 0 ? Array.from(new Set([...prev.files, ...files])) : prev.files,
        updated: now,
      }
      if (input.session) next.session = input.session
      if (input.evidence) next.evidence = input.evidence
      this.data.artifacts[id] = next
      this.dirty = true
      return next
    }

    const artifact: LearnedArtifact = {
      id,
      kind: input.kind,
      title,
      body,
      files,
      status: "pending",
      created: now,
      updated: now,
    }
    if (input.session) artifact.session = input.session
    if (input.evidence) artifact.evidence = input.evidence
    this.data.artifacts[id] = artifact
    this.dirty = true
    return artifact
  }

  listArtifacts(filter?: { status?: ArtifactStatus; kind?: ArtifactKind }): LearnedArtifact[] {
    const order: Record<ArtifactStatus, number> = { pending: 0, approved: 1, rejected: 2 }
    return Object.values(this.data.artifacts ?? {})
      .filter((item) => (!filter?.status || item.status === filter.status) && (!filter?.kind || item.kind === filter.kind))
      .sort((a, b) => order[a.status] - order[b.status] || b.updated - a.updated)
  }

  getArtifact(id: string): LearnedArtifact | undefined {
    return this.data.artifacts[id]
  }

  decideArtifact(
    id: string,
    status: "approved" | "rejected",
    input?: { actor?: string; now?: number },
  ): LearnedArtifact | undefined {
    const artifact = this.data.artifacts[id]
    if (!artifact) return undefined
    if (artifact.status !== "pending") return artifact
    const now = input?.now ?? Date.now()
    artifact.status = status
    artifact.decidedAt = now
    artifact.decidedBy = input?.actor ?? "user"
    artifact.updated = now
    this.dirty = true
    return artifact
  }

  queryArtifacts(input: { prompt?: string; files?: string[]; limit?: number }): LearnedArtifact[] {
    const limit = input.limit ?? 3
    const terms = new Set([
      ...tokenize(input.prompt ?? ""),
      ...(input.files ?? []).flatMap((file) => tokenize(file)),
    ])
    const files = input.files ?? []
    if (terms.size === 0 && files.length === 0) return []
    const scored: Array<{ artifact: LearnedArtifact; score: number }> = []
    for (const artifact of Object.values(this.data.artifacts ?? {})) {
      if (artifact.status !== "approved") continue
      let score = 0
      const hay = `${artifact.title} ${artifact.body}`.toLowerCase()
      for (const term of terms) {
        if (hay.includes(term)) score += 1.2
      }
      if (artifact.files.some((file) => fileMatches(file, files))) score += 3
      if (score > 0) scored.push({ artifact, score })
    }
    return scored
      .sort((a, b) => b.score - a.score || b.artifact.updated - a.artifact.updated)
      .slice(0, limit)
      .map((item) => item.artifact)
  }

  async verify(input?: { force?: boolean; now?: number }): Promise<VerifyResult | undefined> {
    const now = input?.now ?? Date.now()
    if (!input?.force && now - this.data.verifiedAt < VERIFY_INTERVAL_MS) return undefined
    let checked = 0
    let present = 0
    let missing = 0
    for (const node of Object.values(this.data.nodes)) {
      if (node.kind !== "file" || node.scope !== "project") continue
      const file = path.isAbsolute(node.label) ? node.label : path.join(this.dir, node.label)
      checked += 1
      const exists = await fs
        .access(file)
        .then(() => true)
        .catch((err) => {
          if ((err as NodeJS.ErrnoException)?.code === "ENOENT") return false
          log.debug("learning verify access failed", { file, err })
          return true
        })
      if (exists) {
        present += 1
        if (node.meta?.exists !== true) {
          node.meta = { ...node.meta, exists: true }
          this.dirty = true
        }
        continue
      }
      missing += 1
      node.weight = Math.max(0.1, round(node.weight * 0.7))
      node.meta = { ...node.meta, exists: false }
      this.dirty = true
    }
    this.data.verifiedAt = now
    this.dirty = true
    return { checked, present, missing }
  }

  consolidate(input?: { now?: number }): ConsolidationResult {
    const now = input?.now ?? Date.now()
    const redirect = new Map<string, string>()
    let merged = 0
    let pruned = 0
    let edgesDeduped = 0

    const groups = new Map<string, GraphNode[]>()
    for (const node of Object.values(this.data.nodes)) {
      const key = `${node.kind}|${node.scope}|${node.session ?? ""}|${normalizeLabel(node.label)}`
      const list = groups.get(key)
      if (list) list.push(node)
      else groups.set(key, [node])
    }

    for (const list of groups.values()) {
      if (list.length < 2) continue
      const sorted = [...list].sort((a, b) => b.weight - a.weight || b.hits - a.hits || a.created - b.created)
      const survivor = sorted[0]
      if (!survivor) continue
      for (const other of sorted.slice(1)) {
        survivor.hits += other.hits
        const uses = (survivor.uses ?? 0) + (other.uses ?? 0)
        if (uses > 0) survivor.uses = uses
        const wins = (survivor.wins ?? 0) + (other.wins ?? 0)
        if (wins > 0) survivor.wins = wins
        const losses = (survivor.losses ?? 0) + (other.losses ?? 0)
        if (losses > 0) survivor.losses = losses
        survivor.weight = Math.max(survivor.weight, other.weight)
        survivor.created = Math.min(survivor.created, other.created)
        survivor.updated = Math.max(survivor.updated, other.updated)
        if (other.meta) survivor.meta = { ...other.meta, ...survivor.meta }
        redirect.set(other.id, survivor.id)
        delete this.data.nodes[other.id]
        merged += 1
      }
      this.dirty = true
    }

    for (const node of Object.values(this.data.nodes)) {
      const expired = node.scope === "session" && now - node.updated > SESSION_TTL_MS
      const stale = node.kind === "file" && node.meta?.exists === false && node.weight < STALE_PRUNE_WEIGHT
      if (!expired && !stale) continue
      delete this.data.nodes[node.id]
      pruned += 1
      this.dirty = true
    }

    const edges = new Map<string, GraphEdge>()
    for (const edge of this.data.edges) {
      const from = redirect.get(edge.from) ?? edge.from
      const to = redirect.get(edge.to) ?? edge.to
      if (from === to || !this.data.nodes[from] || !this.data.nodes[to]) {
        edgesDeduped += 1
        this.dirty = true
        continue
      }
      const key = `${from}|${to}|${edge.kind}`
      const prev = edges.get(key)
      if (!prev) {
        const next = from === edge.from && to === edge.to ? edge : { ...edge, from, to }
        if (next !== edge) this.dirty = true
        edges.set(key, next)
        continue
      }
      prev.weight = Math.min(20, Math.max(prev.weight, edge.weight))
      prev.hits += edge.hits
      prev.updated = Math.max(prev.updated, edge.updated)
      prev.session = prev.session ?? edge.session
      edgesDeduped += 1
      this.dirty = true
    }
    this.data.edges = Array.from(edges.values())

    for (const outcome of this.data.outcomes) {
      const next = Array.from(new Set(outcome.retrieved.map((id) => redirect.get(id) ?? id))).filter((id) =>
        Boolean(this.data.nodes[id]),
      )
      if (next.length === outcome.retrieved.length && next.every((id, index) => id === outcome.retrieved[index])) continue
      outcome.retrieved = next
      this.dirty = true
    }

    return { merged, pruned, edgesDeduped }
  }

  query(input: QueryInput): QueryResult {
    const now = Date.now()
    const limit = input.limit ?? 8
    const terms = new Set([
      ...tokenize(input.prompt ?? ""),
      ...(input.files ?? []).flatMap((file) => tokenize(file)),
    ])

    const scores = new Map<string, number>()

    for (const node of Object.values(this.data.nodes)) {
      if (node.scope === "session" && input.session && node.session !== input.session) continue

      const age = Math.max(0, now - node.updated)
      const recency = Math.pow(0.5, age / HALF_LIFE_MS)
      const sessionBoost = node.scope === "session" && node.session === input.session ? 1.5 : 1

      let match = 0
      const hay = `${node.label} ${node.summary}`.toLowerCase()
      for (const term of terms) {
        if (hay.includes(term)) match += 1.2
      }
      if (node.kind === "file" && fileMatches(node.label, input.files ?? [])) {
        match += 3.0
      }

      // Only memories with an actual query/file hit enter retrieval. The old
      // base-score-only path made nearly every node pass the threshold.
      if (match <= 0) continue

      // Laplace-smoothed reliability: neutral (0.5) until outcomes accumulate,
      // so confidence multiplies to 1.0 for fresh nodes.
      const wins = node.wins ?? 0
      const losses = node.losses ?? 0
      const reliability = (wins + 1) / (wins + losses + 2)
      const confidence = 0.6 + reliability * 0.8
      const score = (match * confidence + Math.log1p(node.weight) * recency * 0.25) * sessionBoost
      scores.set(node.id, score)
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

    const outcomes = this.data.outcomes ?? []
    const summary: OutcomeSummary = {
      total: outcomes.length,
      success: outcomes.filter((item) => item.status === "success").length,
      failure: outcomes.filter((item) => item.status === "failure").length,
      partial: outcomes.filter((item) => item.status === "partial").length,
      successRate: 0,
      credited: outcomes.filter((item) => item.retrieved.length > 0).length,
    }
    summary.successRate = outcomes.length > 0 ? round(summary.success / outcomes.length) : 0

    const artifacts = Object.values(this.data.artifacts ?? {})
    const artifactSummary: ArtifactSummary = {
      pending: artifacts.filter((item) => item.status === "pending").length,
      approved: artifacts.filter((item) => item.status === "approved").length,
      rejected: artifacts.filter((item) => item.status === "rejected").length,
    }

    return {
      project: this.dir,
      totalNodes: all.length,
      sessionNodes,
      totalEdges: this.data.edges.length,
      toolCount: Object.keys(this.data.tools).length,
      topNodes,
      weakTools,
      outcomes: summary,
      artifacts: artifactSummary,
      staleNodes: all.filter((node) => node.meta?.exists === false).length,
      updated: this.data.updated,
    }
  }

  async clear(): Promise<void> {
    const data = emptyData(this.dir)
    await writeGraph(this.root, projectKey(this.dir), data)
    this.data = data
    this.base = snapshot(data)
    this.loaded = true
    this.dirty = false
  }
}

function pruneData(data: LearningGraphData): LearningGraphData {
  const keys = Object.keys(data.nodes)
  if (keys.length > MAX_NODES) {
    const keep = Object.values(data.nodes)
      .sort((a, b) => b.weight * 10 + b.updated / 1e12 - (a.weight * 10 + a.updated / 1e12))
      .slice(0, MAX_NODES)
    const next: Record<string, GraphNode> = {}
    for (const node of keep) next[node.id] = node
    data.nodes = next
  }

  data.edges = data.edges
    .filter((edge) => Boolean(data.nodes[edge.from] && data.nodes[edge.to]))
    .sort((a, b) => b.weight * 10 + b.updated / 1e12 - (a.weight * 10 + a.updated / 1e12))
    .slice(0, MAX_EDGES)

  const artifacts = Object.values(data.artifacts ?? {})
  if (artifacts.length > MAX_ARTIFACTS) {
    const rank = (item: LearnedArtifact) => (item.status === "approved" ? 2 : item.status === "pending" ? 1 : 0)
    const keep = artifacts.sort((a, b) => rank(b) - rank(a) || b.updated - a.updated).slice(0, MAX_ARTIFACTS)
    const next: Record<string, LearnedArtifact> = {}
    for (const artifact of keep) next[artifact.id] = artifact
    data.artifacts = next
  }
  return data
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

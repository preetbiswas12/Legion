// kilocode_change - new file
import type {
  GraphEdge,
  GraphNode,
  LearningGraphData,
  LearnedArtifact,
  OutcomeRecord,
  ToolStat,
} from "./types"

const MAX_WEIGHT = 20
const MIN_WEIGHT = 0.1
const MAX_OUTCOMES = 200

function round(value: number): number {
  return Math.round(value * 10000) / 10000
}

function json(value: unknown): string {
  return JSON.stringify(value ?? null)
}

function edgeKey(edge: GraphEdge): string {
  return `${edge.from}\u0000${edge.to}\u0000${edge.kind}`
}

function sameList(a: string[], b: string[]): boolean {
  return a.length === b.length && a.every((item, index) => item === b[index])
}

function sameNode(a: GraphNode, b: GraphNode): boolean {
  return (
    a.kind === b.kind &&
    a.label === b.label &&
    a.summary === b.summary &&
    a.scope === b.scope &&
    a.session === b.session &&
    a.weight === b.weight &&
    a.hits === b.hits &&
    a.created === b.created &&
    a.updated === b.updated &&
    (a.uses ?? 0) === (b.uses ?? 0) &&
    (a.wins ?? 0) === (b.wins ?? 0) &&
    (a.losses ?? 0) === (b.losses ?? 0) &&
    json(a.meta) === json(b.meta)
  )
}

function sameEdge(a: GraphEdge, b: GraphEdge): boolean {
  return (
    a.from === b.from &&
    a.to === b.to &&
    a.kind === b.kind &&
    a.weight === b.weight &&
    a.hits === b.hits &&
    a.updated === b.updated &&
    a.session === b.session
  )
}

function sameTool(a: ToolStat, b: ToolStat): boolean {
  return (
    a.name === b.name &&
    a.calls === b.calls &&
    a.successes === b.successes &&
    a.failures === b.failures &&
    a.totalMs === b.totalMs &&
    a.lastError === b.lastError
  )
}

function sameArtifact(a: LearnedArtifact, b: LearnedArtifact): boolean {
  return (
    a.kind === b.kind &&
    a.title === b.title &&
    a.body === b.body &&
    sameList(a.files, b.files) &&
    a.status === b.status &&
    a.session === b.session &&
    a.evidence === b.evidence &&
    a.decidedBy === b.decidedBy &&
    a.created === b.created &&
    a.updated === b.updated &&
    a.decidedAt === b.decidedAt
  )
}

function counts(node: GraphNode, uses: number, wins: number, losses: number): GraphNode {
  if (uses > 0) node.uses = uses
  else delete node.uses
  if (wins > 0) node.wins = wins
  else delete node.wins
  if (losses > 0) node.losses = losses
  else delete node.losses
  return node
}

function mergeNode(base: GraphNode | undefined, local: GraphNode, remote: GraphNode): GraphNode {
  if (!base) {
    const newer = local.updated >= remote.updated ? local : remote
    const node: GraphNode = {
      ...newer,
      weight: round(Math.min(MAX_WEIGHT, Math.max(local.weight, remote.weight))),
      hits: Math.max(1, local.hits + remote.hits - 1),
      created: Math.min(local.created, remote.created),
      updated: Math.max(local.updated, remote.updated),
    }
    return counts(
      node,
      (local.uses ?? 0) + (remote.uses ?? 0),
      (local.wins ?? 0) + (remote.wins ?? 0),
      (local.losses ?? 0) + (remote.losses ?? 0),
    )
  }

  const meta = json(local.meta) !== json(base.meta) ? local.meta : remote.meta
  const node: GraphNode = {
    ...remote,
    label: local.label !== base.label ? local.label : remote.label,
    summary: local.summary !== base.summary ? local.summary : remote.summary,
    weight: round(Math.min(MAX_WEIGHT, Math.max(MIN_WEIGHT, remote.weight + (local.weight - base.weight)))),
    hits: Math.max(0, remote.hits + (local.hits - base.hits)),
    created: Math.min(remote.created, local.created),
    updated: Math.max(remote.updated, local.updated),
  }
  if (local.session !== base.session) {
    if (local.session) node.session = local.session
    else delete node.session
  }
  if (meta === undefined) delete node.meta
  else node.meta = meta
  return counts(
    node,
    Math.max(0, (remote.uses ?? 0) + ((local.uses ?? 0) - (base.uses ?? 0))),
    Math.max(0, (remote.wins ?? 0) + ((local.wins ?? 0) - (base.wins ?? 0))),
    Math.max(0, (remote.losses ?? 0) + ((local.losses ?? 0) - (base.losses ?? 0))),
  )
}

function mergeEdge(base: GraphEdge | undefined, local: GraphEdge, remote: GraphEdge): GraphEdge {
  if (!base) {
    const newer = local.updated >= remote.updated ? local : remote
    return {
      ...newer,
      weight: round(Math.min(MAX_WEIGHT, Math.max(local.weight, remote.weight))),
      hits: Math.max(1, local.hits + remote.hits - 1),
      updated: Math.max(local.updated, remote.updated),
    }
  }
  const edge: GraphEdge = {
    ...remote,
    weight: round(Math.min(MAX_WEIGHT, Math.max(0, remote.weight + (local.weight - base.weight)))),
    hits: Math.max(0, remote.hits + (local.hits - base.hits)),
    updated: Math.max(remote.updated, local.updated),
  }
  if (local.session !== base.session) {
    if (local.session) edge.session = local.session
    else delete edge.session
  }
  return edge
}

function mergeTool(base: ToolStat | undefined, local: ToolStat, remote: ToolStat): ToolStat {
  if (!base) {
    const tool: ToolStat = {
      name: local.name,
      calls: local.calls + remote.calls,
      successes: local.successes + remote.successes,
      failures: local.failures + remote.failures,
      totalMs: local.totalMs + remote.totalMs,
    }
    const err = local.lastError ?? remote.lastError
    if (err) tool.lastError = err
    return tool
  }
  const tool: ToolStat = {
    name: remote.name,
    calls: Math.max(0, remote.calls + (local.calls - base.calls)),
    successes: Math.max(0, remote.successes + (local.successes - base.successes)),
    failures: Math.max(0, remote.failures + (local.failures - base.failures)),
    totalMs: Math.max(0, remote.totalMs + (local.totalMs - base.totalMs)),
  }
  const err = local.lastError !== base.lastError ? local.lastError : remote.lastError
  if (err) tool.lastError = err
  return tool
}

function identity(outcome: OutcomeRecord): string {
  return `${outcome.session}\u0000${outcome.at}\u0000${outcome.status}\u0000${outcome.reason ?? ""}\u0000${outcome.toolCalls}\u0000${outcome.toolErrors}`
}

function mergeOutcomes(base: OutcomeRecord[], local: OutcomeRecord[], remote: OutcomeRecord[]): OutcomeRecord[] {
  const ids = base.map(identity)
  const used = new Array(base.length).fill(false)
  const matched: Array<{ local: OutcomeRecord; base: OutcomeRecord; ordinal: number }> = []
  const added: OutcomeRecord[] = []

  for (const item of local) {
    const id = identity(item)
    let index = -1
    for (let i = 0; i < base.length; i += 1) {
      if (!used[i] && ids[i] === id) {
        index = i
        break
      }
    }
    if (index === -1) {
      added.push(item)
      continue
    }
    used[index] = true
    let ordinal = 0
    for (let i = 0; i < index; i += 1) {
      if (ids[i] === id) ordinal += 1
    }
    const baseItem = base[index]
    if (baseItem) matched.push({ local: item, base: baseItem, ordinal })
  }

  const out = remote.map((item) => ({ ...item, retrieved: [...item.retrieved] }))
  const remoteIds = new Map<string, number[]>()
  for (let i = 0; i < out.length; i += 1) {
    const item = out[i]
    if (!item) continue
    const id = identity(item)
    const list = remoteIds.get(id)
    if (list) list.push(i)
    else remoteIds.set(id, [i])
  }
  for (const pair of matched) {
    if (sameList(pair.local.retrieved, pair.base.retrieved)) continue
    const target = remoteIds.get(identity(pair.local))?.[pair.ordinal]
    if (target === undefined) continue
    const current = out[target]
    if (current) out[target] = { ...current, retrieved: [...pair.local.retrieved] }
  }
  for (const item of added) out.push({ ...item, retrieved: [...item.retrieved] })
  return out.length > MAX_OUTCOMES ? out.slice(-MAX_OUTCOMES) : out
}

function mergeArtifact(base: LearnedArtifact | undefined, local: LearnedArtifact, remote: LearnedArtifact): LearnedArtifact {
  if (!base) {
    const newer = local.updated >= remote.updated ? local : remote
    return {
      ...newer,
      files: Array.from(new Set([...local.files, ...remote.files])),
      created: Math.min(local.created, remote.created),
      updated: Math.max(local.updated, remote.updated),
    }
  }

  const localDecided = local.status !== base.status && local.status !== "pending"
  const remoteDecided = remote.status !== base.status && remote.status !== "pending"
  const content = local.updated > base.updated && local.status === "pending" ? local : remote

  if (remoteDecided) {
    return {
      ...remote,
      title: content.title,
      body: content.body,
      files: Array.from(new Set([...remote.files, ...content.files])),
      updated: Math.max(remote.updated, local.updated),
    }
  }

  if (localDecided) {
    const next: LearnedArtifact = {
      ...remote,
      status: local.status,
      updated: Math.max(remote.updated, local.updated),
    }
    if (local.decidedBy) next.decidedBy = local.decidedBy
    if (local.decidedAt !== undefined) next.decidedAt = local.decidedAt
    if (local.title !== base.title) next.title = local.title
    if (local.body !== base.body) next.body = local.body
    if (!sameList(local.files, base.files)) next.files = [...local.files]
    if (local.session !== base.session) {
      if (local.session) next.session = local.session
      else delete next.session
    }
    if (local.evidence !== base.evidence) {
      if (local.evidence) next.evidence = local.evidence
      else delete next.evidence
    }
    return next
  }

  const newer = local.updated > remote.updated ? local : remote
  return {
    ...newer,
    files: Array.from(new Set([...remote.files, ...newer.files])),
    created: Math.min(local.created, remote.created),
    updated: Math.max(local.updated, remote.updated),
  }
}

export function mergeGraphData(
  baseline: LearningGraphData,
  local: LearningGraphData,
  remote: LearningGraphData,
): LearningGraphData {
  const nodes: Record<string, GraphNode> = {}
  const nodeIds = new Set([...Object.keys(baseline.nodes), ...Object.keys(local.nodes), ...Object.keys(remote.nodes)])
  for (const id of nodeIds) {
    const base = baseline.nodes[id]
    const mine = local.nodes[id]
    const theirs = remote.nodes[id]
    if (mine && theirs) nodes[id] = mergeNode(base, mine, theirs)
    else if (mine) {
      if (!base || !sameNode(mine, base)) nodes[id] = mine
    } else if (theirs) {
      if (!base || !sameNode(theirs, base)) nodes[id] = theirs
    }
  }

  const baseEdges = new Map(baseline.edges.map((edge) => [edgeKey(edge), edge]))
  const localEdges = new Map(local.edges.map((edge) => [edgeKey(edge), edge]))
  const remoteEdges = new Map(remote.edges.map((edge) => [edgeKey(edge), edge]))
  const edges: GraphEdge[] = []
  const edgeKeys = new Set([...baseEdges.keys(), ...localEdges.keys(), ...remoteEdges.keys()])
  for (const key of Array.from(edgeKeys).sort()) {
    const base = baseEdges.get(key)
    const mine = localEdges.get(key)
    const theirs = remoteEdges.get(key)
    if (mine && theirs) edges.push(mergeEdge(base, mine, theirs))
    else if (mine) {
      if (!base || !sameEdge(mine, base)) edges.push(mine)
    } else if (theirs) {
      if (!base || !sameEdge(theirs, base)) edges.push(theirs)
    }
  }

  const tools: Record<string, ToolStat> = {}
  const names = new Set([...Object.keys(baseline.tools), ...Object.keys(local.tools), ...Object.keys(remote.tools)])
  for (const name of Array.from(names).sort()) {
    const base = baseline.tools[name]
    const mine = local.tools[name]
    const theirs = remote.tools[name]
    if (mine && theirs) tools[name] = mergeTool(base, mine, theirs)
    else if (mine) {
      if (!base || !sameTool(mine, base)) tools[name] = mine
    } else if (theirs) {
      if (!base || !sameTool(theirs, base)) tools[name] = theirs
    }
  }

  const artifacts: Record<string, LearnedArtifact> = {}
  const artifactIds = new Set([
    ...Object.keys(baseline.artifacts ?? {}),
    ...Object.keys(local.artifacts ?? {}),
    ...Object.keys(remote.artifacts ?? {}),
  ])
  for (const id of Array.from(artifactIds).sort()) {
    const base = baseline.artifacts?.[id]
    const mine = local.artifacts?.[id]
    const theirs = remote.artifacts?.[id]
    if (mine && theirs) artifacts[id] = mergeArtifact(base, mine, theirs)
    else if (mine) {
      if (!base || !sameArtifact(mine, base)) artifacts[id] = mine
    } else if (theirs) {
      if (!base || !sameArtifact(theirs, base)) artifacts[id] = theirs
    }
  }

  return {
    version: Math.max(baseline.version, local.version, remote.version),
    project: local.project || remote.project,
    nodes,
    edges,
    tools,
    outcomes: mergeOutcomes(baseline.outcomes, local.outcomes, remote.outcomes),
    artifacts,
    verifiedAt: Math.max(remote.verifiedAt, local.verifiedAt),
    updated: Math.max(remote.updated, local.updated),
  }
}

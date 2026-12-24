// kilocode_change - new file
import { Database } from "bun:sqlite"
import * as fs from "fs/promises"
import * as path from "path"
import * as Log from "@opencode-ai/core/util/log"
import type {
  ArtifactKind,
  ArtifactStatus,
  EdgeKind,
  GraphEdge,
  GraphNode,
  LearningGraphData,
  LearnedArtifact,
  NodeKind,
  OutcomeRecord,
  OutcomeStatus,
  Scope,
  ToolStat,
} from "./types"

const log = Log.create({ service: "learning.store" })

export function dbPath(root: string): string {
  return path.join(root, "learning.db")
}

const SCHEMA = `
CREATE TABLE IF NOT EXISTS projects (
  project_key TEXT PRIMARY KEY,
  project TEXT NOT NULL,
  version INTEGER NOT NULL,
  verified_at INTEGER NOT NULL DEFAULT 0,
  updated INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS nodes (
  project_key TEXT NOT NULL,
  id TEXT NOT NULL,
  kind TEXT NOT NULL,
  label TEXT NOT NULL,
  summary TEXT NOT NULL,
  scope TEXT NOT NULL,
  session TEXT,
  weight REAL NOT NULL,
  hits INTEGER NOT NULL,
  created INTEGER NOT NULL,
  updated INTEGER NOT NULL,
  meta TEXT,
  uses INTEGER NOT NULL DEFAULT 0,
  wins INTEGER NOT NULL DEFAULT 0,
  losses INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (project_key, id)
);
CREATE TABLE IF NOT EXISTS edges (
  project_key TEXT NOT NULL,
  from_id TEXT NOT NULL,
  to_id TEXT NOT NULL,
  kind TEXT NOT NULL,
  weight REAL NOT NULL,
  hits INTEGER NOT NULL,
  updated INTEGER NOT NULL,
  session TEXT,
  PRIMARY KEY (project_key, from_id, to_id, kind)
);
CREATE TABLE IF NOT EXISTS tools (
  project_key TEXT NOT NULL,
  name TEXT NOT NULL,
  calls INTEGER NOT NULL,
  successes INTEGER NOT NULL,
  failures INTEGER NOT NULL,
  total_ms REAL NOT NULL,
  last_error TEXT,
  PRIMARY KEY (project_key, name)
);
CREATE TABLE IF NOT EXISTS outcomes (
  seq INTEGER PRIMARY KEY AUTOINCREMENT,
  project_key TEXT NOT NULL,
  session TEXT NOT NULL,
  at INTEGER NOT NULL,
  status TEXT NOT NULL,
  reason TEXT,
  retrieved TEXT NOT NULL,
  tool_calls INTEGER NOT NULL,
  tool_errors INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS artifacts (
  project_key TEXT NOT NULL,
  id TEXT NOT NULL,
  kind TEXT NOT NULL,
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  files TEXT NOT NULL,
  status TEXT NOT NULL,
  session TEXT,
  evidence TEXT,
  decided_by TEXT,
  created INTEGER NOT NULL,
  updated INTEGER NOT NULL,
  decided_at INTEGER,
  PRIMARY KEY (project_key, id)
);
CREATE INDEX IF NOT EXISTS idx_outcomes_project ON outcomes(project_key, seq);
CREATE INDEX IF NOT EXISTS idx_nodes_project ON nodes(project_key);
CREATE INDEX IF NOT EXISTS idx_edges_project ON edges(project_key);
CREATE INDEX IF NOT EXISTS idx_tools_project ON tools(project_key);
CREATE INDEX IF NOT EXISTS idx_artifacts_project ON artifacts(project_key, status);
`

type ProjectRow = { project: string; version: number; verified_at: number; updated: number }
type NodeRow = {
  id: string
  kind: string
  label: string
  summary: string
  scope: string
  session: string | null
  weight: number
  hits: number
  created: number
  updated: number
  meta: string | null
  uses: number
  wins: number
  losses: number
}
type EdgeRow = {
  from_id: string
  to_id: string
  kind: string
  weight: number
  hits: number
  updated: number
  session: string | null
}
type ToolRow = {
  name: string
  calls: number
  successes: number
  failures: number
  total_ms: number
  last_error: string | null
}
type OutcomeRow = {
  session: string
  at: number
  status: string
  reason: string | null
  retrieved: string
  tool_calls: number
  tool_errors: number
}
type ArtifactRow = {
  id: string
  kind: string
  title: string
  body: string
  files: string
  status: string
  session: string | null
  evidence: string | null
  decided_by: string | null
  created: number
  updated: number
  decided_at: number | null
}

function open(root: string): Database {
  const db = new Database(dbPath(root), { create: true })
  db.exec("PRAGMA journal_mode = WAL;")
  db.exec("PRAGMA busy_timeout = 5000;")
  db.exec(SCHEMA)
  return db
}

function parseMeta(key: string, id: string, raw: string): Record<string, string | number | boolean> | undefined {
  try {
    const parsed = JSON.parse(raw) as unknown
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      return parsed as Record<string, string | number | boolean>
    }
  } catch (err) {
    log.warn("invalid learning node meta", { key, id, err })
  }
  return undefined
}

function readArtifactRows(db: Database, key: string): Record<string, LearnedArtifact> {
  const artifacts: Record<string, LearnedArtifact> = {}
  const rows = db
    .query(
      "SELECT id, kind, title, body, files, status, session, evidence, decided_by, created, updated, decided_at FROM artifacts WHERE project_key = ?",
    )
    .all(key) as ArtifactRow[]
  for (const row of rows) {
    const artifact: LearnedArtifact = {
      id: row.id,
      kind: row.kind as ArtifactKind,
      title: row.title,
      body: row.body,
      files: [],
      status: row.status as ArtifactStatus,
      created: row.created,
      updated: row.updated,
    }
    try {
      const parsed = JSON.parse(row.files) as unknown
      if (Array.isArray(parsed)) artifact.files = parsed.filter((item): item is string => typeof item === "string")
    } catch (err) {
      log.warn("invalid learning artifact files list", { key, id: row.id, err })
    }
    if (row.session) artifact.session = row.session
    if (row.evidence) artifact.evidence = row.evidence
    if (row.decided_by) artifact.decidedBy = row.decided_by
    if (row.decided_at !== null) artifact.decidedAt = row.decided_at
    artifacts[artifact.id] = artifact
  }
  return artifacts
}

function read(db: Database, key: string): LearningGraphData | undefined {
  const project = db
    .query("SELECT project, version, verified_at, updated FROM projects WHERE project_key = ?")
    .get(key) as ProjectRow | null
  if (!project) return undefined

  const nodes: Record<string, GraphNode> = {}
  const nodeRows = db
    .query(
      "SELECT id, kind, label, summary, scope, session, weight, hits, created, updated, meta, uses, wins, losses FROM nodes WHERE project_key = ?",
    )
    .all(key) as NodeRow[]
  for (const row of nodeRows) {
    const node: GraphNode = {
      id: row.id,
      kind: row.kind as NodeKind,
      label: row.label,
      summary: row.summary,
      scope: row.scope as Scope,
      weight: row.weight,
      hits: row.hits,
      created: row.created,
      updated: row.updated,
    }
    if (row.session) node.session = row.session
    if (row.meta) {
      const meta = parseMeta(key, row.id, row.meta)
      if (meta) node.meta = meta
    }
    if (row.uses > 0) node.uses = row.uses
    if (row.wins > 0) node.wins = row.wins
    if (row.losses > 0) node.losses = row.losses
    nodes[node.id] = node
  }

  const edges: GraphEdge[] = []
  const edgeRows = db
    .query("SELECT from_id, to_id, kind, weight, hits, updated, session FROM edges WHERE project_key = ?")
    .all(key) as EdgeRow[]
  for (const row of edgeRows) {
    const edge: GraphEdge = {
      from: row.from_id,
      to: row.to_id,
      kind: row.kind as EdgeKind,
      weight: row.weight,
      hits: row.hits,
      updated: row.updated,
    }
    if (row.session) edge.session = row.session
    edges.push(edge)
  }

  const tools: Record<string, ToolStat> = {}
  const toolRows = db
    .query("SELECT name, calls, successes, failures, total_ms, last_error FROM tools WHERE project_key = ?")
    .all(key) as ToolRow[]
  for (const row of toolRows) {
    const tool: ToolStat = {
      name: row.name,
      calls: row.calls,
      successes: row.successes,
      failures: row.failures,
      totalMs: row.total_ms,
    }
    if (row.last_error) tool.lastError = row.last_error
    tools[tool.name] = tool
  }

  const outcomes: OutcomeRecord[] = []
  const outcomeRows = db
    .query(
      "SELECT session, at, status, reason, retrieved, tool_calls, tool_errors FROM outcomes WHERE project_key = ? ORDER BY seq ASC",
    )
    .all(key) as OutcomeRow[]
  for (const row of outcomeRows) {
    const outcome: OutcomeRecord = {
      session: row.session,
      at: row.at,
      status: row.status as OutcomeStatus,
      retrieved: [],
      toolCalls: row.tool_calls,
      toolErrors: row.tool_errors,
    }
    if (row.reason) outcome.reason = row.reason
    try {
      const parsed = JSON.parse(row.retrieved) as unknown
      if (Array.isArray(parsed)) outcome.retrieved = parsed.filter((item): item is string => typeof item === "string")
    } catch (err) {
      log.warn("invalid learning outcome retrieved list", { key, err })
    }
    outcomes.push(outcome)
  }

  const artifacts = readArtifactRows(db, key)

  return {
    version: project.version,
    project: project.project,
    nodes,
    edges,
    tools,
    outcomes,
    artifacts,
    verifiedAt: project.verified_at,
    updated: project.updated,
  }
}

export async function writeGraph(root: string, key: string, data: LearningGraphData): Promise<void> {
  await fs.mkdir(root, { recursive: true })
  const db = open(root)
  try {
    db.transaction(() => writeRows(db, key, data))()
  } finally {
    db.close()
  }
}

function writeRows(db: Database, key: string, data: LearningGraphData): void {
  const upsertProject = db.query(
    "INSERT INTO projects (project_key, project, version, verified_at, updated) VALUES (?, ?, ?, ?, ?) ON CONFLICT(project_key) DO UPDATE SET project = excluded.project, version = excluded.version, verified_at = excluded.verified_at, updated = excluded.updated",
  )
  const deleteNodes = db.query("DELETE FROM nodes WHERE project_key = ?")
  const insertNode = db.query(
    "INSERT INTO nodes (project_key, id, kind, label, summary, scope, session, weight, hits, created, updated, meta, uses, wins, losses) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
  )
  const deleteEdges = db.query("DELETE FROM edges WHERE project_key = ?")
  const insertEdge = db.query(
    "INSERT INTO edges (project_key, from_id, to_id, kind, weight, hits, updated, session) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
  )
  const deleteTools = db.query("DELETE FROM tools WHERE project_key = ?")
  const insertTool = db.query(
    "INSERT INTO tools (project_key, name, calls, successes, failures, total_ms, last_error) VALUES (?, ?, ?, ?, ?, ?, ?)",
  )
  const deleteOutcomes = db.query("DELETE FROM outcomes WHERE project_key = ?")
  const insertOutcome = db.query(
    "INSERT INTO outcomes (project_key, session, at, status, reason, retrieved, tool_calls, tool_errors) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
  )
  const deleteArtifacts = db.query("DELETE FROM artifacts WHERE project_key = ?")
  const insertArtifact = db.query(
    "INSERT INTO artifacts (project_key, id, kind, title, body, files, status, session, evidence, decided_by, created, updated, decided_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
  )

  upsertProject.run(key, data.project, data.version, data.verifiedAt, data.updated)
  deleteNodes.run(key)
  for (const node of Object.values(data.nodes)) {
    insertNode.run(
      key,
      node.id,
      node.kind,
      node.label,
      node.summary,
      node.scope,
      node.session ?? null,
      node.weight,
      node.hits,
      node.created,
      node.updated,
      node.meta ? JSON.stringify(node.meta) : null,
      node.uses ?? 0,
      node.wins ?? 0,
      node.losses ?? 0,
    )
  }
  deleteEdges.run(key)
  for (const edge of data.edges) {
    insertEdge.run(key, edge.from, edge.to, edge.kind, edge.weight, edge.hits, edge.updated, edge.session ?? null)
  }
  deleteTools.run(key)
  for (const tool of Object.values(data.tools)) {
    insertTool.run(key, tool.name, tool.calls, tool.successes, tool.failures, tool.totalMs, tool.lastError ?? null)
  }
  deleteOutcomes.run(key)
  for (const outcome of data.outcomes) {
    insertOutcome.run(
      key,
      outcome.session,
      outcome.at,
      outcome.status,
      outcome.reason ?? null,
      JSON.stringify(outcome.retrieved),
      outcome.toolCalls,
      outcome.toolErrors,
    )
  }
  deleteArtifacts.run(key)
  for (const artifact of Object.values(data.artifacts ?? {})) {
    insertArtifact.run(
      key,
      artifact.id,
      artifact.kind,
      artifact.title,
      artifact.body,
      JSON.stringify(artifact.files),
      artifact.status,
      artifact.session ?? null,
      artifact.evidence ?? null,
      artifact.decidedBy ?? null,
      artifact.created,
      artifact.updated,
      artifact.decidedAt ?? null,
    )
  }
}

// Atomic read-merge-write under an immediate SQLite transaction so concurrent
// Legion processes (sessions, CLI approvals) never clobber each other's changes.
export async function updateGraph(
  root: string,
  key: string,
  merge: (remote: LearningGraphData | undefined) => LearningGraphData,
): Promise<LearningGraphData> {
  await fs.mkdir(root, { recursive: true })
  const db = open(root)
  try {
    const apply = db.transaction(() => {
      const remote = read(db, key)
      const next = merge(remote)
      writeRows(db, key, next)
      return next
    })
    return apply.immediate()
  } finally {
    db.close()
  }
}

function isArtifactMap(value: unknown): value is Record<string, LearnedArtifact> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value)
}

export async function readArtifacts(root: string, key: string): Promise<Record<string, LearnedArtifact>> {
  await fs.mkdir(root, { recursive: true })
  const db = open(root)
  try {
    return readArtifactRows(db, key)
  } finally {
    db.close()
  }
}

async function readLegacy(root: string, key: string): Promise<LearningGraphData | undefined> {
  try {
    const raw = await fs.readFile(path.join(root, `${key}.json`), "utf-8")
    const parsed = JSON.parse(raw) as Partial<LearningGraphData>
    if (!parsed || typeof parsed !== "object" || !parsed.nodes || !parsed.edges) return undefined
    return {
      version: parsed.version ?? 4,
      project: parsed.project ?? "",
      nodes: parsed.nodes,
      edges: parsed.edges,
      tools: parsed.tools ?? {},
      outcomes: Array.isArray(parsed.outcomes) ? parsed.outcomes : [],
      artifacts: isArtifactMap(parsed.artifacts) ? parsed.artifacts : {},
      verifiedAt: typeof parsed.verifiedAt === "number" ? parsed.verifiedAt : 0,
      updated: parsed.updated ?? Date.now(),
    }
  } catch (err) {
    if ((err as NodeJS.ErrnoException)?.code !== "ENOENT") {
      log.warn("failed reading legacy learning graph", { key, err })
    }
    return undefined
  }
}

export async function readGraph(root: string, key: string, project: string): Promise<LearningGraphData | undefined> {
  await fs.mkdir(root, { recursive: true })
  const db = open(root)
  let data: LearningGraphData | undefined
  try {
    data = read(db, key)
  } finally {
    db.close()
  }
  if (data) return data

  const legacy = await readLegacy(root, key)
  if (!legacy) return undefined
  if (!legacy.project) legacy.project = project
  log.info("migrating legacy learning graph to sqlite", { key })
  return updateGraph(root, key, (remote) => remote ?? legacy)
}

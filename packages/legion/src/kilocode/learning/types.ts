// kilocode_change - new file
export type NodeKind = "file" | "error" | "fix" | "pattern" | "tool" | "preference" | "session"

export type EdgeKind =
  | "CAUSED_BY"
  | "FIXED_BY"
  | "CO_MODIFIED"
  | "FAILED_WITH"
  | "SUCCEEDED_WITH"
  | "PREFERS"
  | "RELATES_TO"

export type Scope = "project" | "session"

export type OutcomeStatus = "success" | "failure" | "partial"

export interface GraphNode {
  id: string
  kind: NodeKind
  label: string
  summary: string
  scope: Scope
  session?: string
  weight: number
  hits: number
  created: number
  updated: number
  meta?: Record<string, string | number | boolean>
  uses?: number
  wins?: number
  losses?: number
}

export interface GraphEdge {
  from: string
  to: string
  kind: EdgeKind
  weight: number
  hits: number
  updated: number
  session?: string
}

export interface ToolStat {
  name: string
  calls: number
  successes: number
  failures: number
  totalMs: number
  lastError?: string
}

export type ArtifactKind = "memory" | "skill" | "fix"

export type ArtifactStatus = "pending" | "approved" | "rejected"

export interface LearnedArtifact {
  id: string
  kind: ArtifactKind
  title: string
  body: string
  files: string[]
  status: ArtifactStatus
  session?: string
  evidence?: string
  decidedBy?: string
  created: number
  updated: number
  decidedAt?: number
}

export interface ArtifactSummary {
  pending: number
  approved: number
  rejected: number
}

export interface LearningGraphData {
  version: number
  project: string
  nodes: Record<string, GraphNode>
  edges: GraphEdge[]
  tools: Record<string, ToolStat>
  outcomes: OutcomeRecord[]
  artifacts: Record<string, LearnedArtifact>
  verifiedAt: number
  updated: number
}

export interface VerifyResult {
  checked: number
  present: number
  missing: number
}

export interface ConsolidationResult {
  merged: number
  pruned: number
  edgesDeduped: number
}

export interface OutcomeRecord {
  session: string
  at: number
  status: OutcomeStatus
  reason?: string
  retrieved: string[]
  toolCalls: number
  toolErrors: number
}

export interface OutcomeSummary {
  total: number
  success: number
  failure: number
  partial: number
  successRate: number
  credited: number
}

export interface ScoredNode {
  node: GraphNode
  score: number
}

export interface QueryInput {
  prompt?: string
  files?: string[]
  session?: string
  limit?: number
}

export interface QueryResult {
  nodes: ScoredNode[]
  tools: ToolStat[]
  summary: string
}

export interface LearningStats {
  project: string
  totalNodes: number
  sessionNodes: number
  totalEdges: number
  toolCount: number
  topNodes: GraphNode[]
  weakTools: ToolStat[]
  outcomes: OutcomeSummary
  artifacts: ArtifactSummary
  staleNodes: number
  updated: number
}

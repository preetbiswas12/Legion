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

export interface LearningGraphData {
  version: number
  project: string
  nodes: Record<string, GraphNode>
  edges: GraphEdge[]
  tools: Record<string, ToolStat>
  updated: number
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
  updated: number
}

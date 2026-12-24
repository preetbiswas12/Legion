// kilocode_change - new file
import * as Log from "@opencode-ai/core/util/log"
import * as path from "path"
import { detectEmotions } from "@/kilocode/emotion"
import type { LearningGraph } from "./graph"

const log = Log.create({ service: "learning.distiller" })

export interface ToolTrace {
  name: string
  status: "completed" | "error"
  file?: string
  command?: string
  error?: string
  durationMs?: number
}

export interface TurnTrace {
  session: string
  dir: string
  started: number
  prompt: string
  files: string[]
  tools: ToolTrace[]
}

export type LlmDistiller = (input: {
  dir: string
  session: string
  prompt: string
  tools: ToolTrace[]
}) => Promise<
  Array<{ kind: "pattern" | "fix" | "preference"; label: string; summary: string; files?: string[] }>
>

let llmDistiller: LlmDistiller | undefined

export function registerLlmDistiller(fn: LlmDistiller | undefined): void {
  llmDistiller = fn
}

const PREF_PATTERNS = [
  /\b(?:always|please)\s+(?:use|prefer|keep|follow|write)\s+([^.!?\n]{4,90})/i,
  /\b(?:never|don'?t|do not|stop)\s+(?:use|using|add|adding|edit|editing)\s+([^.!?\n]{4,90})/i,
  /\bno,\s*(?:use|do|try|make)\s+([^.!?\n]{4,90})/i,
]

function shortFile(dir: string, file: string): string {
  const rel = path.relative(dir, file)
  return rel && !rel.startsWith("..") ? rel.replace(/\\/g, "/") : file.replace(/\\/g, "/")
}

function normalizeError(err: string): string {
  const line = err.split(/\r?\n/).find((item) => item.trim().length > 0) ?? err
  return line.trim().slice(0, 140)
}

export function extractPreferences(prompt: string): string[] {
  const found: string[] = []
  for (const pattern of PREF_PATTERNS) {
    const match = prompt.match(pattern)
    if (match?.[0]) found.push(match[0].trim())
  }
  return found
}

export function extractTurnInsights(graph: LearningGraph, trace: TurnTrace): number {
  let count = 0
  const edited: string[] = []
  const errors: Array<{ id: string; tool: ToolTrace }> = []

  // 1. Extract user preferences & correction signals (emotion-aware, provider-agnostic)
  if (trace.prompt.trim().length > 0) {
    const emotions = detectEmotions(trace.prompt)
    const primary = emotions[0]?.emotion
    const prefs = extractPreferences(trace.prompt)
    for (const pref of prefs) {
      graph.upsertNode({
        kind: "preference",
        label: pref.slice(0, 64),
        summary: pref,
        scope: "project",
        weight: primary === "frustration" || primary === "anger" ? 2.5 : 1.5,
      })
      graph.proposeArtifact({
        kind: "memory",
        title: pref.slice(0, 120),
        body: `User preference observed in a previous session: ${pref}`,
        session: trace.session,
        evidence: "preference",
      })
      count += 1
    }
  }

  // 2. Record tool stats, file nodes, and error -> fix loops
  for (const tool of trace.tools) {
    const ok = tool.status === "completed"
    graph.recordTool({
      name: tool.name,
      ok,
      durationMs: tool.durationMs,
      error: tool.error,
    })

    const file = tool.file ? shortFile(trace.dir, tool.file) : undefined
    const fileNode = file
      ? graph.upsertNode({
          kind: "file",
          label: file,
          summary: `Active in ${ok ? "successful" : "failing"} ${tool.name} step`,
          scope: "project",
          weight: ok ? 1 : 0.75,
        })
      : undefined

    if (file && (tool.name === "edit" || tool.name === "write" || tool.name === "apply_patch")) {
      if (!edited.includes(file)) edited.push(file)
    }

    if (!ok && tool.error) {
      const errLabel = normalizeError(tool.error)
      const errNode = graph.upsertNode({
        kind: "error",
        label: errLabel,
        summary: `${tool.name} failed${file ? ` on ${file}` : ""}: ${errLabel}`,
        scope: "session",
        session: trace.session,
        weight: 1.5,
      })
      errors.push({ id: errNode.id, tool })
      if (fileNode) {
        graph.addEdge({
          from: errNode.id,
          to: fileNode.id,
          kind: "CAUSED_BY",
          session: trace.session,
        })
      }
      count += 1
      continue
    }

    // If an earlier error in this turn was followed by a successful edit/command, link Error -> Fix
    if (ok && errors.length > 0 && (file || tool.command)) {
      const fixLabel = file ? `Updated ${file}` : `Ran ${tool.command?.slice(0, 60)}`
      const errorSummary = errors
        .map((item) => normalizeError(item.tool.error ?? ""))
        .filter((item) => item.length > 0)
        .slice(0, 2)
        .join("; ")
      const fixNode = graph.upsertNode({
        kind: "fix",
        label: fixLabel,
        summary: errorSummary
          ? `Resolved "${errorSummary}" via ${tool.name}${file ? ` in ${file}` : ""}`
          : `Resolved prior error via ${tool.name}${file ? ` in ${file}` : ""}`,
        scope: "project",
        weight: 1.8,
      })
      for (const item of errors) {
        graph.addEdge({
          from: item.id,
          to: fixNode.id,
          kind: "FIXED_BY",
          weight: 1.5,
          session: trace.session,
        })
      }
      if (fileNode) {
        graph.addEdge({
          from: fixNode.id,
          to: fileNode.id,
          kind: "RELATES_TO",
          session: trace.session,
        })
      }
      const action = file ? `${tool.name} updated ${file}` : `ran ${tool.command?.slice(0, 120) ?? tool.name}`
      graph.proposeArtifact({
        kind: "fix",
        title: `Fix: ${(errorSummary || fixLabel).slice(0, 120)}`,
        body: `Observed resolution: "${errorSummary || "prior error"}" was resolved by ${action}. This is a suggestion only and is never applied automatically.`,
        files: file ? [file] : [],
        session: trace.session,
        evidence: "error->fix",
      })
      errors.length = 0
      count += 1
    }
  }

  // 3. Link co-modified files so future edits surface related files via spreading activation
  for (let i = 0; i < edited.length; i += 1) {
    for (let j = i + 1; j < edited.length; j += 1) {
      const a = graph.upsertNode({
        kind: "file",
        label: edited[i],
        summary: `Co-edited with ${edited[j]}`,
        scope: "project",
        weight: 0.5,
      })
      const b = graph.upsertNode({
        kind: "file",
        label: edited[j],
        summary: `Co-edited with ${edited[i]}`,
        scope: "project",
        weight: 0.5,
      })
      graph.addEdge({ from: a.id, to: b.id, kind: "CO_MODIFIED", session: trace.session })
      count += 1
    }
  }

  return count
}

export async function maybeRunLlmDistiller(graph: LearningGraph, trace: TurnTrace): Promise<number> {
  if (!llmDistiller) return 0
  if (trace.tools.length < 2) return 0
  const items = await llmDistiller({
    dir: trace.dir,
    session: trace.session,
    prompt: trace.prompt,
    tools: trace.tools,
  }).catch((err) => {
    log.warn("llm distiller failed", { err, session: trace.session })
    return []
  })

  for (const item of items) {
    graph.upsertNode({
      kind: item.kind,
      label: item.label,
      summary: item.summary,
      scope: "project",
      weight: 1.6,
    })
    graph.proposeArtifact({
      kind: item.kind === "fix" ? "fix" : "memory",
      title: item.label,
      body: item.summary,
      files: item.files?.map((file) => shortFile(trace.dir, file)).filter(Boolean),
      session: trace.session,
      evidence: "llm-distiller",
    })
  }
  return items.length
}

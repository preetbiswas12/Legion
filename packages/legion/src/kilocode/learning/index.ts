// kilocode_change - new file
import * as Log from "@opencode-ai/core/util/log"
import * as path from "path"
import { registerDisposer } from "@/effect/instance-registry"
import { isRecord } from "@/util/record"
import { AgentHarness } from "./harness"
import type { LearningStats } from "./types"

const log = Log.create({ service: "learning" })

export type {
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
export { LearningGraph, nodeId, projectKey, tokenize } from "./graph"
export { extractPreferences, extractTurnInsights, registerLlmDistiller } from "./distiller"
export { AgentHarness, classifyOutcome } from "./harness"

type SubscribeAll = (cb: (event: { type: string; properties: unknown }) => void) => () => void

type PendingPrompt = {
  id: string
  texts: Map<string, string>
  files: Set<string>
}

let shared = new AgentHarness()

function joinTexts(entry: PendingPrompt): string {
  return Array.from(entry.texts.values()).join("\n").trim()
}

function pruneRoles(roles: Map<string, "user" | "assistant">) {
  if (roles.size <= 2000) return
  const first = roles.keys().next().value
  if (first) roles.delete(first)
}

function extractToolFile(input: unknown): string | undefined {
  if (!isRecord(input)) return undefined
  const candidates = [input.filePath, input.path, input.targetFile, input.file]
  for (const item of candidates) {
    if (typeof item === "string" && item.trim().length > 0) return item
  }
  return undefined
}

function extractToolCommand(input: unknown): string | undefined {
  if (!isRecord(input)) return undefined
  if (typeof input.command === "string" && input.command.trim().length > 0) return input.command
  return undefined
}

export namespace LegionLearning {
  export function reset(root?: string): void {
    shared = new AgentHarness(root)
  }

  export function harness(): AgentHarness {
    return shared
  }

  export function init(
    subscribeAll: SubscribeAll,
    resolveDir: (session: string) => string,
    directory?: string,
  ): () => void {
    const roles = new Map<string, "user" | "assistant">()
    const pending = new Map<string, PendingPrompt[]>()
    const pendingByMessage = new Map<string, PendingPrompt>()
    const active = new Map<string, PendingPrompt>()

    const pendingFor = (session: string, messageID: string) => {
      const existing = pendingByMessage.get(messageID)
      if (existing) return existing
      const entry: PendingPrompt = { id: messageID, texts: new Map(), files: new Set() }
      pendingByMessage.set(messageID, entry)
      const list = pending.get(session)
      if (list) list.push(entry)
      else pending.set(session, [entry])
      return entry
    }

    const handle = (event: { type: string; properties: unknown }) => {
      const props = event.properties
      if (!isRecord(props)) return

      if (event.type === "message.updated" && isRecord(props.info)) {
        const info = props.info
        if (typeof info.id !== "string" || typeof info.sessionID !== "string") return
        if (info.role !== "user" && info.role !== "assistant") return
        roles.set(info.id, info.role)
        pruneRoles(roles)
        // User parts are published before session.turn.open (createUserMessage
        // runs first), so register the pending prompt as soon as the message exists.
        if (info.role === "user") pendingFor(info.sessionID, info.id)
        return
      }

      if (event.type === "session.turn.open" && typeof props.sessionID === "string") {
        let dir = directory ?? process.cwd()
        try {
          dir = resolveDir(props.sessionID) || dir
        } catch (err) {
          log.warn("learning resolveDir failed", { err, sessionID: props.sessionID })
        }
        const list = pending.get(props.sessionID)
        const entry = list?.shift()
        if (list && list.length === 0) pending.delete(props.sessionID)
        shared.openTurn(props.sessionID, dir)
        if (entry) {
          pendingByMessage.delete(entry.id)
          active.set(props.sessionID, entry)
          const prompt = joinTexts(entry)
          if (prompt.length > 0 || entry.files.size > 0) {
            shared.recordPrompt(props.sessionID, prompt, Array.from(entry.files))
          }
        }
        return
      }

      if (event.type === "session.turn.close" && typeof props.sessionID === "string") {
        const entry = active.get(props.sessionID)
        if (entry) roles.delete(entry.id)
        active.delete(props.sessionID)
        const reason =
          props.reason === "completed" || props.reason === "error" || props.reason === "interrupted"
            ? props.reason
            : undefined
        void shared.closeTurn(props.sessionID, { reason }).catch((err) => {
          log.warn("learning turn close failed", { err, sessionID: props.sessionID })
        })
        return
      }

      if (event.type === "message.part.updated" && isRecord(props.part)) {
        const part = props.part
        if (typeof part.sessionID !== "string" || typeof part.messageID !== "string") return
        const role = roles.get(part.messageID)

        if (part.type === "text" && role === "user" && typeof part.text === "string" && part.synthetic !== true) {
          if (typeof part.id !== "string") return
          const current = active.get(part.sessionID)
          if (current && current.id === part.messageID) {
            current.texts.set(part.id, part.text)
            shared.recordPrompt(part.sessionID, joinTexts(current))
            return
          }
          pendingFor(part.sessionID, part.messageID).texts.set(part.id, part.text)
          return
        }

        if (part.type === "file" && role === "user") {
          const file =
            typeof part.filename === "string" && part.filename.length > 0
              ? part.filename
              : typeof part.url === "string" && part.url.length > 0
                ? part.url
                : undefined
          if (!file) return
          const current = active.get(part.sessionID)
          if (current && current.id === part.messageID) {
            current.files.add(file)
            shared.recordPrompt(part.sessionID, "", Array.from(current.files))
            return
          }
          pendingFor(part.sessionID, part.messageID).files.add(file)
          return
        }

        if (part.type === "tool" && typeof part.tool === "string" && isRecord(part.state)) {
          const status = part.state.status
          if (status !== "completed" && status !== "error") return
          const start = isRecord(part.state.time) && typeof part.state.time.start === "number" ? part.state.time.start : 0
          const end = isRecord(part.state.time) && typeof part.state.time.end === "number" ? part.state.time.end : 0
          shared.recordTool(part.sessionID, {
            name: part.tool,
            status,
            file: extractToolFile(part.state.input),
            command: extractToolCommand(part.state.input),
            error: typeof part.state.error === "string" ? part.state.error : undefined,
            durationMs: start > 0 && end >= start ? end - start : undefined,
          })
        }
      }
    }

    const unsubscribe = subscribeAll(handle)
    let live = true
    let off = () => {}
    const cleanup = () => {
      if (!live) return
      live = false
      unsubscribe()
      off()
      roles.clear()
      pending.clear()
      pendingByMessage.clear()
      active.clear()
    }

    if (directory) {
      const target = path.resolve(directory).toLowerCase()
      off = registerDisposer(async (dir) => {
        if (path.resolve(dir).toLowerCase() === target) cleanup()
      })
    }

    return cleanup
  }

  export async function context(input: {
    dir: string
    session?: string
    prompt?: string
    files?: string[]
  }): Promise<string> {
    return shared.context(input)
  }

  export async function stats(dir: string, session?: string): Promise<LearningStats> {
    return shared.stats(dir, session)
  }

  export async function clear(dir: string): Promise<void> {
    return shared.clear(dir)
  }
}

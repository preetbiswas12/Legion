// kilocode_change - new file
import * as Log from "@opencode-ai/core/util/log"
import { isRecord } from "@/util/record"
import { AgentHarness } from "./harness"
import type { LearningStats } from "./types"

const log = Log.create({ service: "learning" })

export type {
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
export { LearningGraph, nodeId, projectKey, tokenize } from "./graph"
export { extractPreferences, extractTurnInsights, registerLlmDistiller } from "./distiller"
export { AgentHarness } from "./harness"

type SubscribeAll = (cb: (event: { type: string; properties: unknown }) => void) => () => void

const shared = new AgentHarness()
let wired = false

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
  export function harness(): AgentHarness {
    return shared
  }

  export function init(subscribeAll: SubscribeAll, resolveDir: (session: string) => string): () => void {
    if (wired) return () => {}
    wired = true

    return subscribeAll((event) => {
      const props = event.properties
      if (!isRecord(props)) return

      if (event.type === "session.turn.open" && typeof props.sessionID === "string") {
        let dir = process.cwd()
        try {
          dir = resolveDir(props.sessionID) || dir
        } catch {
          // fallback to cwd if instance context is unavailable
        }
        shared.openTurn(props.sessionID, dir)
        return
      }

      if (event.type === "session.turn.close" && typeof props.sessionID === "string") {
        void shared.closeTurn(props.sessionID).catch((err) => {
          log.warn("learning turn close failed", { err, sessionID: props.sessionID })
        })
        return
      }

      if (event.type === "message.part.updated" && isRecord(props.part)) {
        const part = props.part
        if (typeof part.sessionID !== "string") return

        if (part.type === "text" && typeof part.text === "string" && part.synthetic !== true) {
          shared.recordPrompt(part.sessionID, part.text)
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
    })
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

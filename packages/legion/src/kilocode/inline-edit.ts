// kilocode_change - new file

import { Schema } from "effect"

export namespace InlineEdit {
  export type Proposal = {
    id: string
    file: string
    range: {
      start: { line: number; character: number }
      end: { line: number; character: number }
    }
    oldText: string
    newText: string
    description: string
    diff?: string
  }

  export type FileDiff = { path: string; additions: number; deletions: number; hunks: Array<{ oldStart: number; oldLines: number; newStart: number; newLines: number; lines: string[] }> }

  export type ApplyResult = {
    applied: boolean
    error?: string
    diff?: string
    fileDiff?: FileDiff
    content?: {
      before: string
      after: string
    }
  }

  export type Result = {
    applied: boolean
    error?: string
    diff?: string
    fileDiff?: FileDiff
    metadata?: {
      file: string
      path: string
      oldLines: number
      newLines: number
      additions: number
      deletions: number
    }
  }

  export type Status = "pending" | "applied" | "rejected" | "error"

  export type EditRequest = {
    proposal: Proposal
    requestID: string
    sessionID: string
    context?: {
      file?: string
      range?: {
        start: { line: number; character: number }
        end: { line: number; character: number }
      }
      selection?: string
    }
  }

  export type EditResponse = {
    status: Status
    requestID: string
    sessionID: string
    result?: Result
    error?: string
    timestamp: string
  }

  export type ServerMessage = {
    type: "edit_proposal"
    data: EditRequest
  } | {
    type: "edit_response"
    data: EditResponse
  } | {
    type: "edit_status"
    data: {
      requestID: string
      sessionID: string
      status: Status
      error?: string
    }
  }

  export type ClientMessage = {
    type: "edit_apply"
    data: {
      requestID: string
      sessionID: string
      apply: boolean
      rejectionReason?: string
    }
  } | {
    type: "edit_cancel"
    data: {
      requestID: string
      sessionID: string
      reason: string
    }
  }
}

export function createProposal(
  file: string,
  range: InlineEdit.Proposal["range"],
  oldText: string,
  newText: string,
  description: string,
  diff?: string,
): InlineEdit.Proposal {
  return {
    id: `edit-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    file,
    range,
    oldText,
    newText,
    description,
    ...(diff !== undefined ? { diff } : {}),
  }
}

export function formatDiff(diff: string): string {
  const lines = diff.split("\n")
  const formatted: string[] = []

  for (const line of lines) {
    if (line.startsWith("+") && !line.startsWith("++")) {
      formatted.push(`+ ${line.slice(1)}`)
    } else if (line.startsWith("-")) {
      formatted.push(`- ${line.slice(1)}`)
    } else if (line.startsWith(" ")) {
      formatted.push(`  ${line.slice(1)}`)
    } else {
      formatted.push(line)
    }
  }

  return formatted.join("\n")
}

export function parseEditDiff(diff: string): {
  added: number
  removed: number
  hunks: number
} {
  const lines = diff.split("\n")
  let added = 0
  let removed = 0
  let hunks = 0

  for (const line of lines) {
    if (line.startsWith("@@")) {
      hunks += 1
    } else if (line.startsWith("+") && !line.startsWith("++")) {
      added += 1
    } else if (line.startsWith("-")) {
      removed += 1
    }
  }

  return { added, removed, hunks }
}

const Parameters = Schema.Struct({
  filePath: Schema.String,
  range: Schema.Struct({
    start: Schema.Struct({
      line: Schema.Number,
      character: Schema.Number,
    }),
    end: Schema.Struct({
      line: Schema.Number,
      character: Schema.Number,
    }),
  }),
  oldText: Schema.String,
  newText: Schema.String,
  description: Schema.String,
})

export function createInlineEditTool(
  apply: (proposal: InlineEdit.Proposal) => Promise<InlineEdit.ApplyResult>,
  onApply?: (proposal: InlineEdit.Proposal, result: InlineEdit.ApplyResult) => void,
  onCancel?: (proposal: InlineEdit.Proposal, reason: string) => void,
): {
  description: string
  parameters: typeof Parameters
  execute: (params: any, ctx: any) => Promise<any>
} {
  return {
    description: "Apply an inline edit to a file",
    parameters: Parameters,
    execute: async (params, ctx) => {
      const proposal = createProposal(
        params.filePath,
        params.range,
        params.oldText,
        params.newText,
        params.description,
      )

      try {
        const result = await apply(proposal)
        onApply?.(proposal, result)
        return {
          metadata: {
            requestID: proposal.id,
            status: result.applied ? "applied" : "error",
            error: result.error,
            file: proposal.file,
            range: proposal.range,
          },
          output: result.applied
            ? "Inline edit applied successfully"
            : `Inline edit failed: ${result.error}`,
          proposal,
          result,
        }
      } catch (error) {
        const errorMessage = error instanceof Error ? error.message : String(error)
        onCancel?.(proposal, errorMessage)
        return {
          metadata: {
            requestID: proposal.id,
            status: "error",
            error: errorMessage,
            file: proposal.file,
            range: proposal.range,
          },
          output: `Inline edit error: ${errorMessage}`,
          proposal,
          error: errorMessage,
        }
      }
    },
  }
}
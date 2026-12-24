// kilocode_change - new file
// ELC (Everything Legion Code) commands bundled as built-in slash commands.

import { ELC_COMMANDS } from "../elc/commands"
import type { Info as CommandInfo } from "@/command"

const LEARNING_COMMAND = `Inspect Legion's self-learning project and session knowledge graph using the \`learning\` tool.
Learned artifacts are proposals only and cannot be approved by the model; users approve or reject them from a terminal with \`legion learning approve <id>\` or \`legion learning reject <id>\`.
If the user passed arguments ($ARGUMENTS), interpret them:
- "artifacts", "pending", or "proposals": call \`learning\` with action "artifacts", summarize pending/approved/rejected artifacts, and remind the user of the terminal approve/reject commands
- "propose ...": call \`learning\` with action "propose" using the user's requested title, kind, body, and any mentioned files
- "consolidate": call \`learning\` with action "consolidate"
- "clear": call \`learning\` with action "clear"
- "stats" or empty: call \`learning\` with action "stats" and summarize the learned nodes, artifacts, edges, and tool reliability
- otherwise: call \`learning\` with action "query" and query "$ARGUMENTS"`

export function elcCommands(opts?: { enabled?: boolean }): Record<string, CommandInfo> {
  if (opts?.enabled === false) return {}
  const result: Record<string, CommandInfo> = {
    learning: {
      name: "learning",
      description: "Inspect or manage Legion's project & session self-learning graph",
      source: "command",
      template: LEARNING_COMMAND,
      hints: ["$ARGUMENTS"],
    },
  }
  for (const cmd of ELC_COMMANDS) {
    result[cmd.name] = {
      name: cmd.name,
      description: cmd.description,
      source: "command",
      template: cmd.content,
      hints: cmd.content.includes("$ARGUMENTS") ? ["$ARGUMENTS"] : [],
    }
  }
  return result
}

// kilocode_change - new file
// ELC (Everything Legion Code) commands bundled as built-in slash commands.

import { ELC_COMMANDS } from "../elc/commands"
import type { Info as CommandInfo } from "@/command"

const LEARNING_COMMAND = `Inspect Legion's self-learning project and session knowledge graph using the \`learning\` tool.
If the user passed arguments ($ARGUMENTS), interpret them:
- "clear": call \`learning\` with action "clear"
- "stats" or empty: call \`learning\` with action "stats" and summarize the learned nodes, edges, and tool reliability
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

// kilocode_change - new file
import { Effect, Schema } from "effect"
import * as Tool from "../../tool/tool"
import { LegionLearning } from "@/kilocode/learning"

export const LearningTool = Tool.define(
  "learning",
  Effect.succeed({
    description:
      "Query, record, or inspect Legion's self-learning project and session knowledge graph (provider-agnostic).",
    parameters: Schema.Struct({
      action: Schema.Literals(["query", "record", "stats", "clear"]).annotate({
        description: "Action: query relevant insights, record a new pattern/preference, view stats, or clear graph",
      }),
      query: Schema.optional(Schema.String).annotate({ description: "Search prompt or topic for 'query'" }),
      kind: Schema.optional(Schema.Literals(["pattern", "fix", "preference"])).annotate({
        description: "Node kind for 'record'",
      }),
      label: Schema.optional(Schema.String).annotate({ description: "Short title for 'record'" }),
      summary: Schema.optional(Schema.String).annotate({ description: "Detailed insight for 'record'" }),
    }),
    execute: (
      args: {
        action: "query" | "record" | "stats" | "clear"
        query?: string
        kind?: "pattern" | "fix" | "preference"
        label?: string
        summary?: string
      },
      ctx: Tool.Context,
    ) =>
      Effect.tryPromise(async () => {
        const dir = process.cwd()

        if (args.action === "clear") {
          await LegionLearning.clear(dir)
          return {
            title: "Learning graph cleared",
            metadata: {} as Record<string, unknown>,
            output: "Cleared project learning graph.",
          }
        }

        if (args.action === "stats") {
          const info = await LegionLearning.stats(dir, ctx.sessionID)
          return {
            title: "Learning stats",
            metadata: { nodes: info.totalNodes, edges: info.totalEdges } as Record<string, unknown>,
            output: JSON.stringify(info, null, 2),
          }
        }

        if (args.action === "record") {
          const label = args.label?.trim() || "Project insight"
          const summary = args.summary?.trim() || args.query?.trim() || label
          const graph = await LegionLearning.harness().graph(dir)
          const node = graph.upsertNode({
            kind: args.kind ?? "pattern",
            label,
            summary,
            scope: "project",
            weight: 2,
          })
          await graph.save()
          return {
            title: `Recorded ${node.kind}: ${node.label}`,
            metadata: { id: node.id } as Record<string, unknown>,
            output: `Recorded [${node.kind}] ${node.label}: ${node.summary}`,
          }
        }

        const context = await LegionLearning.context({
          dir,
          session: ctx.sessionID,
          prompt: args.query,
        })
        return {
          title: "Learning query",
          metadata: {} as Record<string, unknown>,
          output: context || "No learned insights match this query yet.",
        }
      }),
  }),
)

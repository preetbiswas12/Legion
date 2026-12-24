// kilocode_change - new file
import { Effect, Schema } from "effect"
import * as Tool from "../../tool/tool"
import { LegionLearning } from "@/kilocode/learning"
import { capture } from "@/kilocode/instance"

export const LearningTool = Tool.define(
  "learning",
  Effect.succeed({
    description:
      "Query, record, inspect, consolidate, or propose Legion's self-learning project and session knowledge graph (provider-agnostic). Learned artifacts are proposals only; users approve or reject them outside the agent via `legion learning approve|reject <id>`.",
    parameters: Schema.Struct({
      action: Schema.Literals(["query", "record", "stats", "consolidate", "artifacts", "propose", "clear"]).annotate({
        description:
          "Action: query insights, record a pattern/preference, view stats, consolidate (verify files, merge duplicates, prune stale), list artifacts, propose an approval-gated artifact, or clear the graph",
      }),
      query: Schema.optional(Schema.String).annotate({ description: "Search prompt or topic for 'query'" }),
      kind: Schema.optional(Schema.Literals(["pattern", "fix", "preference", "memory", "skill"])).annotate({
        description: "Node kind for 'record' (pattern/fix/preference) or artifact kind for 'propose' (memory/skill/fix)",
      }),
      label: Schema.optional(Schema.String).annotate({ description: "Short title for 'record'" }),
      summary: Schema.optional(Schema.String).annotate({ description: "Detailed insight for 'record'" }),
      title: Schema.optional(Schema.String).annotate({ description: "Artifact title for 'propose'" }),
      body: Schema.optional(Schema.String).annotate({ description: "Artifact content for 'propose'" }),
      files: Schema.optional(Schema.Array(Schema.String)).annotate({
        description: "Related repo-relative file paths for 'propose'",
      }),
    }),
    execute: (
      args: {
        action: "query" | "record" | "stats" | "consolidate" | "artifacts" | "propose" | "clear"
        query?: string
        kind?: "pattern" | "fix" | "preference" | "memory" | "skill"
        label?: string
        summary?: string
        title?: string
        body?: string
        files?: string[]
      },
      ctx: Tool.Context,
    ) =>
      Effect.tryPromise(async () => {
        const instance = capture()
        const dir = instance?.worktree ?? instance?.directory ?? process.cwd()

        if (args.action === "artifacts") {
          const graph = await LegionLearning.harness().graph(dir)
          const artifacts = graph.listArtifacts()
          const pending = artifacts.filter((item) => item.status === "pending").length
          return {
            title: `Learned artifacts (${pending} pending)`,
            metadata: { pending, total: artifacts.length } as Record<string, unknown>,
            output:
              artifacts.length === 0
                ? "No learned artifacts yet."
                : `${JSON.stringify(artifacts, null, 2)}\n\nApproval is user-only: run \`legion learning approve <id>\` or \`legion learning reject <id>\`.`,
          }
        }

        if (args.action === "propose") {
          const kind = args.kind === "skill" || args.kind === "fix" ? args.kind : "memory"
          const title = args.title?.trim() || args.label?.trim() || "Untitled artifact"
          const body = args.body?.trim() || args.summary?.trim() || args.query?.trim() || title
          const files = (args.files ?? []).map((file) => file.trim()).filter(Boolean)
          const graph = await LegionLearning.harness().graph(dir)
          const artifact = graph.proposeArtifact({
            kind,
            title,
            body,
            files,
            session: ctx.sessionID,
            evidence: "tool-proposal",
          })
          await graph.save()
          return {
            title: `Proposed ${artifact.kind} artifact: ${artifact.title}`,
            metadata: { id: artifact.id, status: artifact.status } as Record<string, unknown>,
            output:
              `Proposed pending ${artifact.kind} artifact ${artifact.id}: ${artifact.title}\n` +
              `It is not active until the user explicitly runs \`legion learning approve ${artifact.id}\` (or rejects it with \`legion learning reject ${artifact.id}\`).`,
          }
        }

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

        if (args.action === "consolidate") {
          const graph = await LegionLearning.harness().graph(dir)
          const verified = await graph.verify({ force: true })
          const consolidated = graph.consolidate()
          await graph.save()
          const info = await LegionLearning.stats(dir, ctx.sessionID)
          return {
            title: "Learning graph consolidated",
            metadata: { merged: consolidated.merged, pruned: consolidated.pruned } as Record<string, unknown>,
            output: JSON.stringify({ verified, consolidated, stats: info }, null, 2),
          }
        }

        if (args.action === "record") {
          const label = args.label?.trim() || "Project insight"
          const summary = args.summary?.trim() || args.query?.trim() || label
          const graph = await LegionLearning.harness().graph(dir)
          const node = graph.upsertNode({
            kind: args.kind === "fix" || args.kind === "preference" ? args.kind : "pattern",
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

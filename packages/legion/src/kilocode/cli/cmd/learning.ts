// kilocode_change - new file
import * as path from "path"
import type { Argv } from "yargs"
import { cmd } from "@/cli/cmd/cmd"
import { AgentHarness, type ArtifactKind, type ArtifactStatus, type LearnedArtifact } from "@/kilocode/learning"

export interface LearningCliArgs {
  action?: string
  id?: string
  dir?: string
  status?: string
  kind?: string
  json?: boolean
}

export interface LearningCliResult {
  code: number
  output: string
}

function isStatus(value: string | undefined): value is ArtifactStatus {
  return value === "pending" || value === "approved" || value === "rejected"
}

function isKind(value: string | undefined): value is ArtifactKind {
  return value === "memory" || value === "skill" || value === "fix"
}

function detail(artifact: LearnedArtifact): string {
  const lines = [
    `[${artifact.status}] ${artifact.kind} ${artifact.id}`,
    `Title: ${artifact.title}`,
    `Files: ${artifact.files.length > 0 ? artifact.files.join(", ") : "(none)"}`,
    `Evidence: ${artifact.evidence ?? "(none)"}`,
    `Session: ${artifact.session ?? "(none)"}`,
    `Created: ${new Date(artifact.created).toISOString()}`,
    artifact.decidedAt
      ? `Decided: ${new Date(artifact.decidedAt).toISOString()} by ${artifact.decidedBy ?? "user"}`
      : "Decided: pending",
    "",
    artifact.body,
  ]
  return lines.join("\n")
}

// Approval/rejection is intentionally exposed only through this human CLI
// command, never through the model-facing learning tool.
export async function runLearningCli(
  args: LearningCliArgs,
  opts?: { root?: string; cwd?: string },
): Promise<LearningCliResult> {
  const action = args.action ?? "list"
  if (args.status !== undefined && !isStatus(args.status)) {
    return { code: 1, output: `Invalid status '${args.status}'. Use pending, approved, or rejected.` }
  }
  if (args.kind !== undefined && !isKind(args.kind)) {
    return { code: 1, output: `Invalid kind '${args.kind}'. Use memory, skill, or fix.` }
  }

  const dir = path.resolve(args.dir ?? opts?.cwd ?? process.cwd())
  const harness = new AgentHarness(opts?.root)
  const graph = await harness.graph(dir)

  if (action === "list") {
    const artifacts = graph.listArtifacts({ status: args.status, kind: args.kind })
    if (args.json) return { code: 0, output: JSON.stringify(artifacts, null, 2) }
    if (artifacts.length === 0) return { code: 0, output: "No learned artifacts found." }
    const lines = artifacts.map((artifact) => {
      const files = artifact.files.length > 0 ? ` (${artifact.files.join(", ")})` : ""
      return `- [${artifact.status}/${artifact.kind}] ${artifact.id} ${artifact.title}${files}`
    })
    if (artifacts.some((artifact) => artifact.status === "pending")) {
      lines.push(
        "",
        "Approve or reject pending artifacts with `legion learning approve <id>` or `legion learning reject <id>`.",
      )
    }
    return { code: 0, output: lines.join("\n") }
  }

  if (action === "show" || action === "approve" || action === "reject") {
    const id = args.id?.trim()
    if (!id) return { code: 1, output: `Missing artifact id for '${action}'.` }

    if (action === "show") {
      const artifact = graph.getArtifact(id)
      if (!artifact) return { code: 1, output: `Artifact not found: ${id}` }
      if (args.json) return { code: 0, output: JSON.stringify(artifact, null, 2) }
      return { code: 0, output: detail(artifact) }
    }

    const target = action === "approve" ? "approved" : "rejected"
    const artifact = graph.decideArtifact(id, target, { actor: "user" })
    if (!artifact) return { code: 1, output: `Artifact not found: ${id}` }
    if (artifact.status !== target) {
      return { code: 1, output: `Artifact ${id} is already ${artifact.status}.` }
    }
    await graph.save()
    if (args.json) return { code: 0, output: JSON.stringify(artifact, null, 2) }
    const notice =
      target === "approved" && artifact.kind === "fix"
        ? "\nFix artifacts are never applied automatically; review and apply changes through normal edit approvals."
        : ""
    const verb = target === "approved" ? "Approved" : "Rejected"
    return { code: 0, output: `${verb} artifact ${artifact.id} (${artifact.kind}): ${artifact.title}${notice}` }
  }

  return { code: 1, output: `Unknown action '${action}'. Use list, show, approve, or reject.` }
}

export const LearningCommand = cmd({
  command: "learning [action] [id]",
  describe: "inspect and approve or reject Legion's learned artifacts",
  builder: (yargs: Argv) =>
    yargs
      .positional("action", {
        type: "string",
        choices: ["list", "show", "approve", "reject"] as const,
        default: "list",
        describe: "Artifact action (default: list)",
      })
      .positional("id", {
        type: "string",
        describe: "Artifact id for show, approve, or reject",
      })
      .option("dir", {
        type: "string",
        describe: "Project directory (default: current directory)",
      })
      .option("status", {
        type: "string",
        choices: ["pending", "approved", "rejected"] as const,
        describe: "Filter list by status",
      })
      .option("kind", {
        type: "string",
        choices: ["memory", "skill", "fix"] as const,
        describe: "Filter list by kind",
      })
      .option("json", {
        type: "boolean",
        default: false,
        describe: "Output JSON",
      }),
  handler: async (args) => {
    const result = await runLearningCli(args)
    if (result.code === 0) console.log(result.output)
    else console.error(result.output)
    if (result.code !== 0) process.exitCode = result.code
  },
})

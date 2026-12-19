// kilocode_change - new file
// Built-in skills that ship inside the CLI binary.
// Content is inlined at compile time via Bun's static import of .md files.
// Registered before all discovery phases so user skills with the same name override.

import LEGION_CONFIG from "./kilo-config.md"
import HUMANIZER from "./humanizer.md"
import HYPERFRAMES from "./hyperframes/hyperframes.md"
import HYPERFRAMES_CLI from "./hyperframes/hyperframes-cli.md"
import HYPERFRAMES_REGISTRY from "./hyperframes/hyperframes-registry.md"
import MEDIA_USE from "./hyperframes/media-use.md"
import REVERSE_ANY_VIDEO from "./hyperframes/reverse-any-video.md"
import STYLE_SAMPLING from "./hyperframes/style-sampling.md"
import { ELC_SKILLS } from "../elc/skills"
import { CONTEXT_SKILLS } from "../context/skills"

export interface BuiltinSkill {
  name: string
  description: string
  content: string
}

const LEGION_SKILLS: BuiltinSkill[] = [
  {
    name: "legion-config",
    description:
      "Guide for Legion configuration: config paths, legion.json fields, commands, agents, skills, permissions, MCPs, providers, TUI settings, plus Agent Manager worktree setup/run scripts, workflows, and state. Use for Legion config questions, locating loaded config, changing settings, or Agent Manager questions about run/setup scripts, worktree setup/workflows, apply/merge/PR/conflicts, missing sessions/worktrees, and agent-manager.json recovery.",
    content: LEGION_CONFIG,
  },
  {
    name: "humanizer",
    description:
      "Rewrite AI-sounding text so it reads naturally without changing what it says. Use when editing or reviewing prose for inflated claims, sales language, vague sources, repetitive structure, stock AI words, passive voice, filler, or chatbot artifacts. Based on Wikipedia's \"Signs of AI writing.\"",
    content: HUMANIZER,
  },
  {
    name: "hyperframes",
    description: "Create, edit, animate, and render HTML-to-video projects with HyperFrames.",
    content: HYPERFRAMES,
  },
  {
    name: "hyperframes-cli",
    description: "HyperFrames CLI: scaffold, check frames, edit timelines, preview, and render.",
    content: HYPERFRAMES_CLI,
  },
  {
    name: "hyperframes-registry",
    description: "Browse and install ~450 HyperFrames blocks, transitions, titles, and charts.",
    content: HYPERFRAMES_REGISTRY,
  },
  {
    name: "media-use",
    description: "Source or create music, SFX, voiceover, images, cutouts, and color grades for video.",
    content: MEDIA_USE,
  },
  {
    name: "reverse-any-video",
    description: "Rebuild any video file as an editable HyperFrames project, verified frame by frame.",
    content: REVERSE_ANY_VIDEO,
  },
  {
    name: "style-sampling",
    description: "Produce a new episode in a proven explainer or motion video style.",
    content: STYLE_SAMPLING,
  },
]

export const BUILTIN_SKILLS: BuiltinSkill[] = [
  ...LEGION_SKILLS,
  ...ELC_SKILLS.map((s) => ({
    name: s.name,
    description: s.description,
    content: s.content,
  })),
  ...CONTEXT_SKILLS.map((s) => ({
    name: s.name,
    description: s.description,
    content: s.content,
  })),
]

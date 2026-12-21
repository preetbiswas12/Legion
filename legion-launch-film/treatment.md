# Treatment: Legion CLI Launch Film (30s, 16:9)

**Selected Direction:** Direction A — Dark Obsidian + Phosphor Amber/Emerald Terminal Aesthetic  
**Message Shape:** Mechanism (execution harness) × Energetical × Premium × Technical × New  
**Personality Sentence:** Precise, energetic, premium, technical, new — mechanism-like  
**Tempo:** 124 BPM  
**Route:** Hybrid (continuous spine broken open by montage bursts at the turn and peak)  

---

## 1. Rhythm Sheet & Beat Map

**Tempo:** 124 BPM (BPM = 124, beat = 0.484 s)  
**Route:** Hybrid — continuous spine with montage bursts at turns and peak  

### Energy Curve

| Stretch | Time | Energy | Description |
|---|---|---|---|
| Hook | 0.0 – 3.0 s | Rising | Fast terminal boot, kinetic typography, shockwave |
| Transition | 3.0 – 5.0 s | Climb | From hook to harness visualization |
| Harness | 5.0 – 11.0 s | Steady | State graph, node-and-edge loops, glowing pulses |
| Turn | 11.0 – 13.0 s | Peak | Transition to self-enhancement engine |
| Self-Enhancement | 13.0 – 19.0 s | High | Agent auditing output, recursive feedback ring |
| Token Optimization | 19.0 – 25.0 s | Climbing | Bloated context → pruned AST, token counter |
| Peak / Burst | 25.0 – 27.0 s | Maximum | Hero moment, token reduction climax |
| Resolution | 27.0 – 30.0 s | Landing | Clean prompt, logo lockup, tagline |

### Events per Bar (at 124 BPM, 4 beats per bar ≈ 1.94 s)

| Bar | Time | Event | Sound |
|---|---|---|---|
| 1 | 0.0 s | Hook opens — terminal boots | `OM.sfx('whoosh', 0)` |
| 2 | 1.94 s | Kinetic type enters | `OM.sfx('click', 1.94)` |
| 3 | 3.88 s | Shockwave peak | `OM.sfx('thud', 3.88)` |
| 4 | 5.82 s | Harness node lights | `OM.sfx('pop', 5.82)` |
| 5 | 7.76 s | Loop resolution | `OM.sfx('chime', 7.76)` |
| 6 | 9.70 s | Turn transition | `OM.sfx('whoosh', 9.70)` |
| 7 | 11.64 s | Self-enhancement starts | `OM.sfx('click', 11.64)` |
| 8 | 13.58 s | Feedback ring activates | `OM.sfx('riser', 13.58)` |
| 9 | 15.52 s | Prompt mutation | `OM.sfx('pop', 15.52)` |
| 10 | 17.46 s | Tool trajectory | `OM.sfx('click', 17.46)` |
| 11 | 19.40 s | Token optimization begins | `OM.sfx('whoosh', 19.40)` |
| 12 | 21.34 s | AST pruning peak | `OM.sfx('thud', 21.34)` |
| 13 | 23.28 s | Counter drops | `OM.sfx('pop', 23.28)` |
| 14 | 25.22 s | Hero finale begins | `OM.sfx('chime', 25.22)` |
| 15 | 27.16 s | Tagline lands | `OM.sfx('sparkle', 27.16)` |
| 16 | 29.10 s | End card hold | — |

### Burst (30–60% of length, ≈ 9–18s)

A burst of 5–8 cuts inside the first 5s and another burst near the peak (25–30s). Beats land on downbeats.

### Hero Moment

The hero moment (token optimization climax, "70% reduction") lands on the **drop** at **24.8 s** (near bar 14, the strongest musical point).

### Peak

The biggest reveal sits on the **strongest musical point** — the first downbeat after a build, at **26.0 s** (bar 16).

### End Card

The end card lands on the track's **own ending** — the real closing stretch of the music, variable length.

---

## 2. Four Stills (key frames)

Render with: `om still legion-launch-film --at 0.5,3.5,13.0,27.5`

1. **Hook still (0.5s):** Poster frame with terminal boot, "LEGION" kinetic type entering, shockwave ripple. The real terminal font and colours.

2. **Hero still (3.5s):** State graph node "Plan" lit up, glowing signal pulses to "Execute" node. Accent colour #ff6b35 on active node. Dark ground #0a0a0f.

3. **Densest still (13.0s):** Self-enhancement engine in full swing — agent auditing output, recursive feedback ring active, prompt mutation visible, tool trajectory refining. Peak density of visual information.

4. **End still (27.5s):** Clean terminal prompt `npx @legioncli/cli`, crisp logo lockup in #ff6b35, tagline "Built for loops. Tuned for zero waste." Clear corner for signature.

---

## 3. Continuity Chain

| From | To | Carried Element |
|---|---|---|
| Poster → Hook | Shockwave ripple carries eye from rest to motion | Visual escalation |
| Hook → Harness | "LEGION" text transitions into node graph | Shared typography |
| Harness → Turn | Glowing pulse carries to next section | Continuing colour |
| Turn → Self-Enhancement | Whoosh carries eye forward | Motion transition |
| Self-Enhancement → Token | Feedback ring spiral → AST comparison | Shape continuity |
| Token → Hero | Counter → pruned AST → clean prompt | Number → visual → state |
| Hero → End | Logo → tagline → signature | Brand continuity |

**Notes:** Every transition either carries a visual element or is motivated by a cut on the beat. No scene replaces another with nothing carried across.

---

## 4. Sound Track

**Real track:** To be selected from music sources (user's own, environment tool, `om music` default library, or synthesized fallback).

**Temperament:** `forward-drive` / `grand-reveal` (for launches)  
**BPM:** 124  
**Key musical landmarks:**
- **Hook onset:** 0.0 s (first cut / beat)
- **First burst:** ~3.0 s (bar 2–3)
- **Turn:** ~11.0 s (bar 7)
- **Peak / hero moment:** ~24.8 s (bar 14, drop)
- **End card:** track's real ending

**Effects (one per cut at most):**
- Mechanical keystroke on text entries
- Node lock / thud on harness node activations
- Whoosh on transitions and cuts
- Chime on hero moments and end card
- Subdrop under the final drop

**Levels:**
- Music at −18 LUFS (alone)
- Master at −14 LUFS integrated
- Effects 8 dB lighter than music bed

**Fitting:** Track cut to film using the rhythm sheet bar map; cuts follow beats within 80 ms tolerance.

---

## 5. Variables for Studio Control

```json
[
  {"id": "endHold", "type": "number", "value": 3, "label": "End hold duration (s)"},
  {"id": "signature", "type": "boolean", "value": true, "label": "Show 'Made with huashu-motion' signature"}
]
```

Bind with `data-composition-variables='[…]'` on `<html>` and `data-var-text="id"` on containers.

---

*This treatment must exist before the full build. No film should be built until treatment.md is written and reviewed.*
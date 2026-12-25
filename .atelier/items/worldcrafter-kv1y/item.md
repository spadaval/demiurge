---
schema: atelier.item
schema_version: 3
id: worldcrafter-kv1y
title: Trim co-author prompt and write schema, anchor composer at foot, add inline model picker
status: open
mission: worldcrafter-4jvf
labels: []
priority: high
blocked_by:
- worldcrafter-4c92
- worldcrafter-o645
- worldcrafter-1tm3
implementers: []
ready: null
trivial: null
caused_by: null
created_at: 2026-12-25T22:39:00.193Z
---

## Goal

Cut Co-author prompt and tool bloat without losing atomic multi-record `write` reliability—running strictly after `worldcrafter-1tm3` so `write-schema.ts` edits are serialized—and fix the sidebar's daily UX friction (landing void, jumping composer, hidden model selector, hidden tool-schema size).

Owes mission criteria 5 and 8:
- Re-measure pre-diet `N = 5` eval baseline on post-`worldcrafter-1tm3` `master`.
- Move the 4,111-char `CRAFT_GUIDANCE` (`craft.md`) out of `defaultSystemPrompt` (`app/src/agent/prompt.ts`) into an opt-in `"Story Sketch / Brainstorm"` prompt preset and update `prompt.test.ts`.
- Dedupe `kind:id` and clearing instructions across `TOOL_MECHANICS` and `write`; compact and tier `write` (`app/src/story/write-schema.ts`, `app/src/agent/co-author-tools.ts`) toward `~11k–12k` total prompt + tool chars while preserving one atomic `write` tool.
- **Honest local-model rule:** Measure compact encoding against `DEMIURGE_EVAL_LOCAL_URL` (`llama.cpp`) **only** if a reachable endpoint is available and tested; build an automatic local grammar fallback **only** if measured to be needed. If no `llama.cpp` endpoint is reachable, ship the single hosted-validated encoding and file a follow-up Atelier item for local grammar verification (never ship an unmeasured fallback).
- Re-run `worldcrafter-4c92`'s `N = 5` real-model eval harness across all cases including every tiered kind (`counts`, `versions`, `candidates`, `readerQuestions`, `deliberateGaps`, containers): mean pass rate is non-inferior to baseline (within `-2 percentage points` / observed spread) with zero deterministic schema regressions; report exact before/after sizes and spreads.
- Expose **Tool schemas** (with exact character count) inside `"What is sent"` (`context-viewer.tsx`).
- Fix Co-author landing state (`co-author-view.tsx`, `co-author.css`) so opening the sidebar lands directly in the active page's latest conversation (or a ready fresh thread targeting it) with the **composer permanently anchored at the foot**, while keeping open/closed state, active conversation persistence, the header toggle to the full conversation list, and `Unfinished` leaving-the-world guards intact. Update `DESIGN.md` accordingly (coordinating with `worldcrafter-9t1b`'s `worldcrafter-kdz0` and `worldcrafter-swgq`).
- Add a quiet inline model selector driven by the existing **`480px` message-box container query** (`app/src/app/co-author.css:646`): inline in the composer bar at `>= 480px` (4K desktop), folded cleanly into the composer action menu below `480px` (Galaxy Z Fold 7, where the column is `376px`) so the `Following` / `Pinned` / `Whole World` chip never truncates.

## Ready for review

The lead refines the checkable list once `worldcrafter-4c92`, `worldcrafter-o645`, and `worldcrafter-1tm3` land. It must verify `N = 5` eval non-inferiority across all cases including tiered kinds, honest local fallback handling, `"What is sent"` tool schema row, foot-anchored composer & `480px` model selector on 4K and Fold (including keyboard open), `DESIGN.md` update, `cd app && bun run check`, `bun run build`, `bun run check:co-author <dir>`, and `bun run shots <dir>`.

## Scope

In: `prompt.ts`, `prompt.test.ts`, `co-author-tools.ts`, `write-schema.ts`, `context-viewer.tsx`, `co-author-view.tsx`, `co-author.css`, prompt preset selection, and `DESIGN.md` Co-author section updates.
Out: Folding Scratchpad `Process` and bookkeeping into Co-author messages & deleting staged review (already owned by `worldcrafter-qltf` in `worldcrafter-9t1b`), and Schema v2 `write` fields (`worldcrafter-nxmx`).

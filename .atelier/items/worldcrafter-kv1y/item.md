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

Cut Co-author prompt and tool bloat without losing atomic multi-record `write` reliability, and fix the sidebar's daily UX friction (landing void, jumping composer, hidden model picker, hidden tool-schema size).

Owes mission criteria 5 and 8:
- Move the 4,111-char `CRAFT_GUIDANCE` (`craft.md`) out of `defaultSystemPrompt` (`app/src/agent/prompt.ts`) into an opt-in `"Story Sketch / Brainstorm"` prompt preset and update `prompt.test.ts`.
- Dedupe `kind:id` and clearing instructions across `TOOL_MECHANICS` and `write`; compact and tier `write` (`app/src/story/write-schema.ts`, `app/src/agent/co-author-tools.ts`) toward `~11k–12k` total prompt + tool chars while preserving one atomic `write` tool, with an automatic full-schema fallback for grammar-constrained local profiles (`llama.cpp`) if compact encoding degrades them.
- Re-run `worldcrafter-4c92`'s real-model eval harness and prove pass rate is at or above baseline, reporting exact before/after prompt + tool schema sizes.
- Expose **Tool schemas** (with exact character count) inside `"What is sent"` (`context-viewer.tsx`).
- Fix Co-author landing state (`co-author-view.tsx`, `co-author.css`) so opening the sidebar lands directly in the active page's latest conversation (or a ready fresh thread targeting it) with the **composer permanently anchored at the foot**, keeping the thread list behind the existing header toggle.
- Add a quiet inline model selector inside the composer bar at `376px+` width (folded into the composer menu on narrow/Fold widths so the `Following` / `Pinned` / `Whole World` subject chip never truncates).

## Ready for review

The lead refines the checkable list once `worldcrafter-4c92` and `worldcrafter-o645` land. It must verify real-model eval pass rate >= baseline with transparent size report, local grammar fallback behavior, `"What is sent"` tool schema row, foot-anchored composer & inline model picker on 4K and Z Fold (including keyboard open), `bun run check`, `bun run build`, `bun run check:co-author <dir>`, and `bun run shots <dir>`.

## Scope

In: `prompt.ts`, `prompt.test.ts`, `co-author-tools.ts`, `write-schema.ts`, `context-viewer.tsx`, `co-author-view.tsx`, `co-author.css`, and prompt preset selection.
Out: Folding Scratchpad `Process` and bookkeeping into Co-author messages & deleting staged review (already owned by `worldcrafter-qltf` in `worldcrafter-9t1b`; coordinate cleanly without duplicating or breaking it), and Schema v2 `write` fields (`worldcrafter-jpmc`).

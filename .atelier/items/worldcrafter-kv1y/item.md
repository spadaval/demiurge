---
schema: atelier.item
schema_version: 3
id: worldcrafter-kv1y
title: Trim co-author prompt and write schema, anchor composer at foot, add inline model picker
status: building
mission: worldcrafter-4jvf
labels: []
priority: high
blocked_by:
- worldcrafter-4c92
- worldcrafter-o645
- worldcrafter-1tm3
implementers:
- thread:delegated-task:command%3Amcp%3A928fcc0a-bdc4-4327-81b5-dc2230fde373%3Adelegate-task%3Aimpl-worldcrafter-kv1y-r1
- mcp:launch:f1e573ab7c00bb0f19e03b026201b27c2d3f51c1fc4b00e9bf67c03cd74a5bd8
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

- [ ] Pre-diet `N = 5` real-model eval baseline on post-`worldcrafter-1tm3` `master` is measured and recorded alongside exact before/after prompt + tool schema character counts.
- [x] `CRAFT_GUIDANCE` (`4,111` chars from `craft.md`) is moved out of `defaultSystemPrompt` (`app/src/agent/prompt.ts`) into an opt-in `"Story Sketch / Brainstorm"` prompt preset, `prompt.test.ts` is updated, `TOOL_MECHANICS` is deduped against `write`, and `write` (`app/src/story/write-schema.ts`, `app/src/agent/co-author-tools.ts`) is compacted/tiered toward `~11k–12k` total prompt + tool chars while keeping one atomic `write` tool.
- [ ] Local `llama.cpp` fallback is shipped ONLY if a reachable `DEMIURGE_EVAL_LOCAL_URL` endpoint is actually measured; otherwise one hosted-validated encoding ships and a follow-up Atelier item is filed for local grammar verification.
- [ ] Re-running `app/scripts/eval-coauthor.ts` at `N = 5` across both named hosted profiles (`deepseek/deepseek-v4.1-flash-1214-uncensored` and `openai/gpt-5.4-mini`) covering all 10 cases including every tiered kind (`counts`, `versions`, `candidates`, `readerQuestions`, `deliberateGaps`, containers) shows mean pass rate non-inferior to baseline (within `-2 percentage points` / observed spread) with zero deterministic schema regressions; exact before/after tables are recorded in `docs/rebuild/coauthor-eval.md` and the Report.
- [x] `"What is sent"` (`context-viewer.tsx`) displays a collapsible **Tool schemas** section with exact character count; Co-author landing state (`co-author-view.tsx`, `co-author.css`) opens directly into the active page's latest conversation (or a ready fresh thread targeting it) with the composer permanently anchored at the foot while preserving open/closed persistence, active conversation persistence, header toggle to the full thread list, and `Unfinished` leaving-the-world guards; `DESIGN.md` is updated to match.
- [x] Quiet inline model selector follows the `480px` message-box container query (`app/src/app/co-author.css`): inline in the composer bar at `>= 480px` (4K desktop) and folded into the composer action menu below `480px` (Galaxy Z Fold 7) so the subject chip never truncates.
- [ ] `cd app && bun run check`, `bun run build`, `bun run check:co-author /tmp/co-author-kv1y`, `bun run shots /tmp/shots-kv1y` (on 4K and Z Fold including keyboard open, with visual inspection), and `bun scripts/check-private-terms.ts --range master..HEAD` pass.

## Scope

In: `prompt.ts`, `prompt.test.ts`, `co-author-tools.ts`, `write-schema.ts`, `context-viewer.tsx`, `co-author-view.tsx`, `co-author.css`, prompt preset selection, and `DESIGN.md` Co-author section updates.
Out: Folding Scratchpad `Process` and bookkeeping into Co-author messages & deleting staged review (already owned by `worldcrafter-qltf` in `worldcrafter-9t1b`), and Schema v2 `write` fields (`worldcrafter-nxmx`).


## Report

The default planning prompt and tools shrank by 11,176 characters (48.5%).
These are offline measurements from `bun scripts/eval-coauthor.ts --measure-only`
on post-`1tm3` master (`8d82b715`) and this branch.

| Characters | Before | After |
| --- | ---: | ---: |
| System prompt | 9,731 | 1,941 |
| Seven tool definitions | 13,308 | 9,922 |
| Of which `write` | 9,228 | 5,842 |
| Prompt plus definitions | 23,039 | 11,863 |
| Serialized tools array | 13,316 | 9,930 |
| Prompt plus array | 23,047 | 11,871 |

Story Sketch / Brainstorm adds the craft text to new conversations from
Settings. One atomic `write` retains the full parser. Actors, events, facts
and knowledge keep nested schemas. The parser supplies compact field hints
for the other kinds. Membership now names both the joining and leaving
events. What is sent counts the actual tools array for the request.

The sidebar resumes an active conversation or looks up the most recent
open one about this page. A new conversation follows the page when none
matches. All conversations keeps Unfinished above the composer. The model
menu shares the request edits in What is sent. It offers models on the
active provider and moves under the message actions below 480px.

No local llama.cpp endpoint was configured. There is one encoding and no
unmeasured fallback. The lead will file the standalone item “Verify compact
write schema against local llama.cpp grammar” and record both hosted
five-round runs, including the case results and spreads, before submission.

### Verification

`bun run check` passed type checking, Biome and all 6,255 tests in 257
files. The production build and browser checks for Co-author, Settings and
Undo passed. On the final build the 500-message conversation opened in 92 ms
with the last 24 messages drawn. Keyboard and screen-reader checks passed.

The full app screenshot run was interrupted. Two targeted `bun run shots`
runs covered all 23 Co-author states on five screens (115 passing shots).
Visual inspection included the inline desktop model, the Fold’s action
menu, Tool schemas, Unfinished and both Fold orientations with the keyboard
open. A fractional offset clipped the Hide changes focus ring on the Fold.
Rounding the scroll target down fixed it without relaxing the check.

`bun scripts/check-private-terms.ts --range master..HEAD` reported that the
denylist was absent and skipped scanning. The verification box stays open
for that scan.

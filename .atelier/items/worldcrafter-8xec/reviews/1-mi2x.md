---
schema: atelier.review
schema_version: 3
round: 1
commit: bda143c1bb956aaba5b50d8d8e2f1994a8fc19a7
reviewers:
- thread:delegated-task:command%3Amcp%3A40835e18-f9df-432e-8161-d827917a69d2%3Adelegate-task%3A9210d475-8cb2-424b-8745-a86f3d1c1aa7
model: gemini-4-neon
verdict: approve
created_at: 2026-12-28T07:49:17.976Z
---

## Summary

- **Complexity:** medium, because five additive fields touch parsing, commands, cascades, Trash, folding, Undo, sync, proposals, queries, CLI, and the cross-build trial, while keeping each field optional and local to existing record kinds.
- **Value:** high, because mission `worldcrafter-whvh` needs `TimeEvent.tags`, `TimeEvent.location`, `TimeEvent.canon`, `Scene.reliesOn`, and `Etude.trajectory` in place before the Beat migration and simulation work, without breaking untouched worlds on `d2b622d0`.
- **Risk of merging it:** low, because untouched worlds and Scratchpad proposals stay byte-identical to `d2b622d0`, clearing any field removes it from storage again, and `d2b622d0` fails closed cleanly with local edits preserved once any new field is written.

The value is worth the complexity and risk.

### What I checked and how

- Inspected the full diff `master...bda143c1bb956aaba5b50d8d8e2f1994a8fc19a7` and cross-checked every registration point in the item brief and mission architecture: `app/src/time/timeline.ts`, `app/src/story/ref.ts`, `app/src/story/story.ts`, `app/src/story/store.ts`, `app/src/story/commands.ts`, `app/src/story/trash.ts`, `app/src/story/wiki.ts`, `app/src/story/queries.ts`, `app/src/story/render.ts`, `app/src/story/touches.ts`, `app/src/story/scenes.ts`, `app/src/story/edit-report.ts`, `app/src/story/tools.ts`, `app/src/story/write.ts`, `app/src/app/etudes-model.ts`, `app/src/app/planning-etudes.tsx`, `app/src/app/story-words.ts`, `app/src/undo/references.ts`, `app/src/undo/describe.ts`, `app/src/sync/combine/merge.ts`, `app/src/agent/proposal-plan.ts`, `app/src/agent/proposals.ts`, `app/src/agent/inspect.ts`, `app/scripts/story.ts`, and `app/scripts/sync-builds-trial.ts`.
- Verified that every path saving a whole `Etude` (`story/write.ts`, `app/etudes-model.ts` via `planning-etudes.tsx`), moving or deleting events (`time/hierarchy.ts`, `commands.ts`), and folding articles (`wiki.ts` via `redirectArticle`) preserves or rewrites the new fields without adding them to untouched records.
- Ran `cd app && bun run check`: `tsc --noEmit` clean, Biome checked 845 files with no issues, and `bun test` passed 6587 tests across 270 files (0 failures).
- Ran `cd app && bun run build`: succeeded cleanly.
- Archived and built both `d2b622d0` and `405ec020` in a scratch directory and ran `bun scripts/sync-builds-trial.ts` in headless Chrome against each:
  - `--base d2b622d0`: passed two-way interop, verified `d2b622d0` opened and accepted a Scratchpad review staged by this build, and confirmed all 5 new fields triggered the reload prompt on `d2b622d0` with lossless recovery after updating.
  - `--base 405ec020`: passed two-way interop and all 4 retained `405ec020` boundaries.
- Nothing in the item's checklist went unchecked.

## Finding 1: Useful: `setEventDetails` does not trigger stale-dependent tracing in `editReport`

Recommendation: defer
Dropped by mcp:launch:082053e945cb760035cddc90ec128ed8eeb2aee0a3c8191b2808ba558886520f: Written into worldcrafter-zdud, which owns edit-report and trace wiring

In `app/src/story/edit-report.ts` (`changedRef`, lines 68-73), `setPosition`, `setEventParent`, and `describeEvent` return `{ kind: "event", id }` so `editReport` runs `traceDependents` when an event changes, but `setEventDetails` is missing from the switch. Changing an event's `location`, `tags`, or `canon` via `setEventDetails` (currently CLI and commands only, and planned for Co-author `write` in `worldcrafter-zdud`) therefore skips stale-record and stale-prose suspect reporting. Because `setEventDetails` does not lose or corrupt data and is not yet exposed to the Co-author, this is safe to defer and pick up when `worldcrafter-zdud` wires these fields into Co-author tools.

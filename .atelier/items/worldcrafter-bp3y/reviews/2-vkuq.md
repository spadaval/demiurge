---
schema: atelier.review
schema_version: 3
round: 2
commit: 98adfbe90e32c75cf102dce8090e9f62ddffa6f5
reviewers:
- thread:delegated-task:command%3Amcp%3A4177f3f3-45d2-4246-bdcb-851c31d58397%3Adelegate-task%3Aa7e4afa3-3707-4a3a-92da-3e82b0589f01
model: null
verdict: approve
created_at: 2026-12-21T17:27:24.621Z
---

## Summary

Reviewed `master...98adfbe90e32c75cf102dce8090e9f62ddffa6f5` (round 2) against review `1-no0x`, mission `worldcrafter-b62u` (`.atelier/missions/worldcrafter-b62u/decisions.md` §4), and item `worldcrafter-bp3y`.

Checked:
- Split-pane mirror navigation and focus preservation in `app/src/app/shell.tsx`, `app/src/app/scene-check.tsx`, `app/src/app/pages.tsx`, and `app/src/app/beside.tsx`.
- Opening selection (`during` constraints and depicted search), strict prior-event chronology, explicit `Knowledge` boundaries, conservative group-membership intervals, scoped uncertainty, inactive competing accounts, shared `shownEvidence`/`sceneLearning` parity, single-compilation/single-sort execution, and world-mutation isolation in `app/src/story/scene-check.ts`, `app/src/story/learning.ts`, `app/src/story/order.ts`, `app/src/story/refs.ts`, `app/src/time/chronology.ts`, and `app/src/story/trash.ts`.
- Read-only inspector/UI rendering, memoization, collision-free `refKey`/`viewpointTurnKey` React keys, Trash/restore handling, missing/unreadable prose and annotation recovery, and `PRODUCT.md`/`DESIGN.md` updates.
- Ran targeted `bun` probes exercising contradictory opening cycles, half-open intervals (`[1, 2)` vs `[2, 2]`), overlapping intervals (`[1, 3)` vs `[2, 2]`), membership boundaries (`since`/`until` at or before the evidence event), simultaneous depicted starts, `during` nesting in both directions, and pausing (`rate: 0`) frames.
- Ran `bun test src/story/ src/app/scene-check.app.test.tsx` (637/637 passed across 25 files), `bun test src/app/panes.app.test.tsx src/app/inspector.test.tsx` (47/47 passed across 2 files), `bun run lint` (Biome clean across 431 files), `NODE_OPTIONS=--max-old-space-size=4096 bunx tsc --noEmit` (clean), and `atelier check` (clean).

Could not check:
- The remaining test files outside `src/story/` and the three app suites above (relied on the author's full `bun run check` report alongside the 684 tests, Biome, and TypeScript run here).
- Live Chromium trials (native Tab/Enter, pointer sequences, 320/860/desktop widths, two-world trials, and Chromium timing), which remain with the mission lead.

## Finding 1: Important: Split-pane mirror unmounts its `At this point` link on `pointerdown` and `focus`
Recommendation: fix now
Was: 1-no0x.1
Response: fixed in a7f58c88d7dafd894998043a7e54f73c725e94ce
Now: fixed

Verified in `app/src/app/shell.tsx:729-739`, `app/src/app/scene-check.tsx:20-50`, and `app/src/app/scene-check.app.test.tsx:217-327`. `Pane`'s `focus` capture handler ignores targets matching `.document-mirror a[href]`, keeping the mirror link mounted and focused through `pointerdown`, `focus`, `mousedown`, `pointerup`, `mouseup`, and activation. Plain click and keyboard activation call `openBeside(..., true)` to focus and navigate the initiating pane, while Ctrl/Meta-click flows through `Panes.onClickCapture` to open beside it. Clicking `.mirror-prose` still transfers the single live editor and keeps the four-button toolbar unchanged.

## Finding 2: Important: Fallback viewpoint check violates the opening boundary and leaks manuscript order and alphabetical ties
Recommendation: fix now
Was: 1-no0x.2
Response: fixed in a7f58c88d7dafd894998043a7e54f73c725e94ce
Now: fixed

Verified in `app/src/story/learning.ts`, `app/src/story/scene-check.ts`, `app/src/story/order.ts`, `app/src/story/refs.ts`, and `app/src/story/scene-check.test.ts` (plus targeted probes). `shownEvidence` exposes typed participation and disclosure sources without changing `viewpointGap`/`viewpointTurns` semantics, and `sceneCheck` proves each source's event(s) finish strictly before `opens` using a single compiled chronology and event sort. Participation/tellings at `opens`, unplaced disclosure scenes (in either manuscript order), simultaneous equal-instant events under renamed labels, overlapping intervals, multi-event scenes, pausing-frame ties, and uncertain membership boundaries no longer claim a prior holding, while unrelated unplaced events do not erase established holdings. Deferred `1-no0x.3` (`during` nested openings without positions), structural `refKey`/`viewpointTurnKey` handling for colon-containing IDs, and one-compile/one-sort execution with component memoization are also verified.

## Finding 3: Useful: Events known to start before opening with an unconstrained end are omitted from both `happened` and `uncertainEvents`
Recommendation: defer
Dropped by mcp:8a68f758-f2c4-4115-a4b8-de1ef162f891: Fixed in 716e2c69 and verified in review 3-9gdk. Events that started earlier with an unknown end appear as uncertain. Local Chromium trials covered the storm at all three widths.

In `app/src/story/scene-check.ts:209-218`, `happened` filters by `compareEvents(chronology, e.id, opens) === "before"` (requiring `e.end < opens.start`), whereas `uncertainEvents` filters by `["unordered", "contradictory"].includes(startOrder(e.id, opens))` (checking only `e.start` against `opens.start`). If an event `e1` is constrained to start strictly before `opens` via an earlier nested event (`a before opens` and `a during e1`) without bounding `e1.end`, `compareEvents(chronology, "e1", opens)` is `"unordered"` while `startOrder("e1", opens)` is `"before"`. As a result, `e1` appears in neither `happened` nor `uncertainEvents` under "What happened before opening", even though it is unknown whether `e1` finished before opening or overlaps it. Viewpoint knowledge depending on `e1` still correctly reports `"Opening knowledge uncertain"`, so this is safe to defer.

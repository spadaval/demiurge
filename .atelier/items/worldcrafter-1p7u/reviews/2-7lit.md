---
schema: atelier.review
schema_version: 3
round: 2
commit: 269f9a9ae52a491f3aa91f5cba44dc890c48376e
reviewers:
- thread:delegated-task:command%3Amcp%3A38ab21ea-325e-404d-93cf-3df792442ee4%3Adelegate-task%3Af26fce64-306d-4ccf-97f9-23e954751589
model: null
verdict: changes
created_at: 2026-12-20T08:23:14.247Z
---

## Summary

Reviewed round 2 of `worldcrafter-1p7u` (`master...269f9a9ae52a491f3aa91f5cba44dc890c48376e`, focusing on `1789e0af9e7b9ea6a0b0e0e7fd456e46bd69c8c2` and the full production diff across `app/src/story/containers.ts`, `app/src/story/store.ts`, `app/src/app/manuscript.ts`, `app/src/app/manuscript-plan.tsx`, `app/src/app/rail.tsx`, `app/src/app/sidebar.ts`, `app/src/app/inspector.tsx`, `app/src/app/styles.css`, `PRODUCT.md`, `DESIGN.md`, and `docs/rebuild/manuscript-containers.md`).

Verified locally:
- Ran `cd app && bun run check`: `tsc --noEmit`, Biome (`346` files, no fixes), and `2,281` tests across `122` files passed with `0` failures.
- Ran `atelier check` and `git diff --check master...269f9a9ae52a491f3aa91f5cba44dc890c48376e`: both passed cleanly.
- Reproduced and verified all three scenarios from Finding 1 (`1-c0eo.1`) via `bun -e` with serialization round-trips: in-place assignment to a middle empty book or chapter now keeps preceding and following empty siblings on their respective sides (`[B1, B2, B3, B4]` and `[C1, C2, C3]`), and filling an empty book away from its old boundary leaves its former empty siblings behind (`[B2, B0, B1, B3]`).
- Verified the additional round-2 improvements: `manuscriptView` ungrouped fallback with notice when `containerProblem(story)` detects split runs or parent mismatches, outline-ordered Book/Chapter parent selects in `ManuscriptPlan`, `key={subject.id}` on `StartSceneProse`, and IME-safe Escape handling in `ManuscriptPlan`.
- Independently probed `preserveSiblingPlacement` via `bun -e` across in-place merges, empties, `moveChapter`, and empty-book chapter fills, uncovering two `Important` (`fix now`) ordering regressions/gaps (Findings 2 and 3).

Not verified: live rendered Chromium layout across narrow widths, physical mobile devices, or live cross-device sync.

## Finding 1: Important: `preserveSiblingPlacement` flips following empty siblings before an in-place filled container and drags preceding siblings across books when filled away from their boundary
Recommendation: fix now
Was: 1-c0eo.1
Response: fixed in 1789e0af9e7b9ea6a0b0e0e7fd456e46bd69c8c2
Now: fixed

## Finding 2: Important: `inPlace` anchor retention in `preserveSiblingPlacement` pulls emptied and sibling containers backward over earlier containers
Recommendation: fix now

In `app/src/story/containers.ts:478-484`, when `inPlace` is true, `preserveSiblingPlacement` allows `next` to match a `departed` scene without checking whether that scene is still a sibling boundary in `after` or whether `item` previously sat after the newly filled container. This regresses ordinary container moves that worked on `master` (where `!departed.has(s.id)` skipped the departing scene) and violates the placement contract in `docs/rebuild/manuscript-containers.md` ("Siblings keep their order even when a book or chapter loses its last scene" / "An in-place membership change retains a still-valid anchor") as well as the Report's claim that existing last-scene and placement protections still pass:

1. **Merging a scene (or chapter) into an earlier populated container pulls the emptied container and intervening empty siblings ahead of that earlier container:**
   - Chapters: with `[Ch1(s0), Ch2(s1), Ch3(s2)]` in Book `B`, editing `s1` in `ManuscriptPlan` and choosing `Chapter: Ch1` sets `Place: At the end of the chapter` (`moveScene({ id: "s1", index: 1, bookId: "B", chapterId: "Ch1" })`, so `inPlace` is true). `Ch2` (`lostLast`) gets `beforeSceneId: "s1"`. Because `s1` is now the second scene of `Ch1`, `siblingBoundary(after, 1, "B")` snaps `Ch2` to index `0` (start of `Ch1`), turning `[Ch1, Ch2, Ch3]` into `[Ch2, Ch1, Ch3]` and renumbering `s0, s1` from `1.1, 1.2` to `2.1, 2.2`.
   - Same with an intervening empty sibling: `[Ch1(s0), E1(empty), Ch2(s1)]` moving `s1` into `Ch1` flips to `[E1, Ch2, Ch1]`.
   - Books: `[B1(s0), B2(s1), B3(s2)]` moving `s1` into `B1` in place flips to `[B2, B1, B3]`; `[B1(s0), E1(empty), s1(unassigned)]` assigning `s1` to `B1` in place flips to `[E1, B1]`.
   - `moveChapter`: `[B1(s0), E1(empty), B2(C2(s1))]` with `moveChapter({ id: "C2", bookId: "B1", index: 1 })` flips books to `[E1, B2, B1]`.
2. **Moving a container's last scene in place into a preceding empty container flips the emptied container before the filled one:**
   - Chapters: with `[Ch1(empty), Ch2(s1)]` in Book `B`, editing `s1` and choosing `Chapter: Ch1` (`moveScene({ id: "s1", index: 0, bookId: "B", chapterId: "Ch1" })`) gives `Ch2` (`lostLast`) `beforeSceneId: "s1"`, flipping `[Ch1, Ch2]` to `[Ch2, Ch1]` and shifting `s1` from `1.1` to `2.1` (same for `[Ch1(empty), Ch2(empty), Ch3(s1)]` -> `[Ch3, Ch1, Ch2]`, and for books `[B1(empty), B2(s1)]` -> `[B2, B1]`).

All cases were reproduced directly against `269f9a9ae52a` via `bun -e` with serialization round-trips. Fix by only retaining a `departed` scene under `inPlace` when it remains at its own boundary in `after` (`siblingBoundary(after, i, item.bookId) === i`, i.e., not absorbed as an interior scene of an earlier container) and when `item` was not ordered after `filled` at the same boundary in `story` (an emptied container that followed `filled` at `boundary` should advance to `following`, just like empty peers after `filled`).

## Finding 3: Important: Filling an empty chapter inside an empty book away from the book's old boundary scrambles the book's empty chapters
Recommendation: fix now

In `app/src/story/containers.ts:436-461`, `anchors` only splits empty sibling chapters around a newly filled chapter when `insertion === original`, where `boundary = containerPosition(story, filled, "chapter")`. When `filled` is a chapter inside an empty book `B`, `containerPosition` inherits `B`'s old book-level boundary in `story`. If `B` receives its first scene in `filled` at a different manuscript index than `B`'s old boundary, `insertion !== original` skips `anchors` for `B`'s chapters even though all of `B`'s empty chapters move with `B`:

- With `B0(s0)` and an empty book `B` at boundary `1` containing empty chapters `[C1, C2, C3]`, creating a planned scene `s1` in `B / C2` with `Place: Before s0` (`moveScene({ id: "s1", index: 0, bookId: "B", chapterId: "C2" })`) moves `B` ahead of `B0` as expected, but leaves `C1.beforeSceneId` as `undefined`, scrambling `B`'s chapters from `[C1, C2, C3]` to `[C2, C1, C3]` and numbering `s1` as `1.1` instead of `2.1`.

Reproduced directly against `269f9a9ae52a` via `bun -e` with serialization round-trip. This breaks the Report's claim that filling the middle of three empty chapters keeps preceding empty siblings before the newly populated run and following siblings after it. Fix by also running the sibling split when `kind === "chapter"` and `target.bookId !== undefined` was empty in `story` (`!story.scenes.some((s) => s.bookId === target.bookId)`), since an empty book's chapters always move with it.

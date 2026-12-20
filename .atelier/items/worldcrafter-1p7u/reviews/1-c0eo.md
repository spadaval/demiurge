---
schema: atelier.review
schema_version: 3
round: 1
commit: 47d92e6a6a7df925d8e5c860b2b455ed32f17f9e
reviewers:
- thread:delegated-task:command%3Amcp%3A38ab21ea-325e-404d-93cf-3df792442ee4%3Adelegate-task%3A7426016d-0b68-41e3-bee9-d4b2104a5da2
model: null
verdict: changes
created_at: 2026-12-20T08:09:57.299Z
---

## Summary

Reviewed the full submitted diff (`master...47d92e6a6a7df925d8e5c860b2b455ed32f17f9e`, 18 files) against the Goal, Scope, all four Done when lines in `.atelier/items/worldcrafter-1p7u/item.md`, and the referenced overlap items (`worldcrafter-4uym`, `worldcrafter-zqqn`, `worldcrafter-m0mw`, and `worldcrafter-rlne/3-e00j.1`).

Verified locally:
- Ran `cd app && bun run check`: `tsc --noEmit`, Biome (`346` files, no fixes), and `2,277` tests across `122` files passed with `0` failures.
- Ran `git diff --check master...47d92e6a6a7df925d8e5c860b2b455ed32f17f9e` and `atelier check`: both passed cleanly.
- Audited `app/src/app/manuscript.ts`, `app/src/app/manuscript-plan.tsx`, `app/src/app/rail.tsx`, `app/src/app/sidebar.ts`, `app/src/app/inspector.tsx`, `app/src/app/styles.css`, `app/src/story/store.ts`, `app/src/story/containers.ts`, `PRODUCT.md`, `DESIGN.md`, and `docs/rebuild/manuscript-containers.md`.
- Verified persistent `container:<kind>:<id>` fold keys, safe dropping of ambiguous old title keys under `worldcrafter:<world>:sidebar` while retaining section folds, independent folding across `One`/`Two`/`One` with same-titled chapters after rename/insert/reload (`worldcrafter-4uym`), shared `manuscriptView` scene numbering across sidebar, tabs, margins, scene sheets, article backlinks, Timeline, and Reader-Order (`worldcrafter-zqqn`), serialized `startSceneDocument` + `manuscript.startProse` identity reservation/coalescing/retry/held-refresh handling (without touching article drafts for `worldcrafter-m0mw`), read-only guards, Escape handling inside the narrow-width drawer, and updated docs.
- Ran an independent `bun -e` reproduction and 500-trial / 6,000-command invariant check against `app/src/story/containers.ts`: `0` stale anchors, `0` foreign anchors, `0` reload mismatches, and `0` `containerProblem` violations, while reproducing two sibling-ordering bugs in the new `preserveSiblingPlacement` logic (Finding 1).

Not verified: live rendered browser layout at 375/600/860px (DOM harness and CSS inspection only), live cross-device sync, or post-wipe recovery.

## Size and Verdict

- **Complexity:** medium — adds the sidebar planning form, serialized first-prose start (`startSceneDocument` / `startProse`), shared scene numbering across manuscript and inspector, persistent container fold keys, and sibling-placement updates across 8 production files.
- **Value:** high — directly delivers offline empty-container outlining, planned scenes, first prose in place, and the demonstrated overlap for `worldcrafter-4uym` and `worldcrafter-zqqn`.
- **Risk of merging it:** medium — reaches writers directly in the sidebar, scene sheets, and placement commands; the placement bug in Finding 1 silently inverts empty outline siblings and shifts scene chapter numbers, though no prose is lost and it is reversible.

Value outweighs cost and scope stays within the mission boundary (no overview pages or navigation redesign). One `fix now` finding blocks merge.

## Finding 1: Important: `preserveSiblingPlacement` flips following empty siblings before an in-place filled container and drags preceding siblings across books when filled away from their boundary

Recommendation: fix now

In `app/src/story/containers.ts:439-445` and `app/src/story/containers.ts:487-514`, the new `inPlace` and `filled` logic breaks the stated placement contract in `docs/rebuild/manuscript-containers.md` ("When an empty container gains its first scene, preceding empty siblings at the same boundary stay before that new run; following siblings stay after it") and the Report's claim for filling the middle of three empty chapters or books (also cited to settle `worldcrafter-rlne/3-e00j.1`):

1. **In-place assignment flips following empty siblings before the newly populated container:**
   - Books: with `B1(s0)`, empty books `B2, B3, B4` anchored `beforeSceneId: "u0"` (orders `1, 2, 3`), and unassigned scene `u0` at index `1`, assigning `u0` to `B3` in place (`moveScene({ id: "u0", index: 1, bookId: "B3", chapterId: null })`, the exact command `ManuscriptPlan` emits when editing `u0` and choosing Book `B3`) keeps `B4.beforeSceneId = "u0"` via `inPlace && item.bookId === undefined` (`containers.ts:443-444`). Because `containersInOrder` sorts empty containers at a boundary before populated ones, `B4` jumps ahead of `B3`: `[B1, B2, B3, B4]` becomes `[B1, B2, B4, B3]`.
   - Chapters: in Book `B1` with empty chapters `C1, C2, C3` anchored `beforeSceneId: "s0"` (orders `1, 2, 3`) before book-direct `s0`, assigning `s0` to `C2` (`moveScene({ id: "s0", index: 0, bookId: "B1", chapterId: "C2" })`) leaves `C3.beforeSceneId = "s0"`, flipping `[C1, C2, C3]` to `[C1, C3, C2]` and shifting `s0`'s chapter number from `2.1` to `3.1`.
2. **Filling an empty container away from its old boundary drags preceding empty siblings across other containers:**
   - With `B0(s0)` followed by empty books `B1, B2, B3` at boundary `1`, adding a planned scene to `B2` at `index: 0` (`Place: Before s0`) runs `filled()` (`containers.ts:487-514`) without checking that `first` landed at `B2`'s pre-move boundary, re-anchoring `B1` to the new scene and moving `B1` across `B0` from the end of the manuscript to index `0`: `[B0, B1, B2, B3]` becomes `[B1, B2, B0, B3]`.

Reproduced directly against `47d92e6a6a7d` via `bun -e`. Fix by advancing following empty siblings that were previously anchored to the newly filled container's first scene past the newly populated run (to the next scene in their parent, or `undefined`), and only re-anchoring preceding empty siblings in `filled()` when the container was actually filled at its previous boundary.

## Finding 2: Useful: `StartSceneProse` keeps stale error and pending state across scene-to-scene navigation

Recommendation: defer
Dropped by mcp:8a68f758-f2c4-4115-a4b8-de1ef162f891: Fixed at 1789e0a and verified in c335476. Keying StartSceneProse by scene ID keeps an aborted first save on Quiet from showing an error on Arrival.

In `app/src/app/inspector.tsx:2023`, `<StartSceneProse sceneId={subject.id} />` is not keyed by `subject.id` (unlike `RecordEdits` at line 2040). Navigating directly from one planned scene whose `Start writing` failed (or is still pending) to another planned scene reuses the mounted component, leaving the previous scene's error alert or `"Opening…"` state visible on the new scene. Keying it by `subject.id` isolates per-scene state.

## Finding 3: Useful: `ManuscriptPlan` lists Book and Chapter parent options in storage order rather than outline order

Recommendation: defer
Dropped by mcp:8a68f758-f2c4-4115-a4b8-de1ef162f891: Fixed at 1789e0a and verified in c335476. Both destination menus follow the outline after reordering, with regression coverage in sidebar.app.test.tsx.

In `app/src/app/manuscript-plan.tsx:246-250` and `app/src/app/manuscript-plan.tsx:265-271`, the `Book` and `Chapter` selects iterate `story.books` and `story.chapters.filter(...)` in storage/creation order instead of `containersInOrder(...)` (already imported on line 4 and used for `peers` on line 99). After reordering books or chapters—especially with repeated titles—the `· 1` / `· 2` suffixes in the parent dropdowns can disagree with the order displayed in the sidebar.

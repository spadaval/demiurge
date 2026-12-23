---
schema: atelier.review
schema_version: 3
round: 1
commit: 17a68b8e0763c0fbe291abe8b09bb8545ee3e418
reviewers:
- thread:delegated-task:command%3Amcp%3A31e28896-dc37-4481-b49c-86397fd85774%3Adelegate-task%3A980e2b62-878d-4f34-b418-8f0e97b953b9
model: null
verdict: conditional
created_at: 2026-12-23T07:58:15.076Z
---

## Summary

Reviewed the full diff `master...17a68b8e0763` against every Done when line, the `worldcrafter-cele` mission decisions, and the `worldcrafter-yx9v` 2026-10-17 / 2026-10-18 lost-request notes.

**Checks run:**
- `cd app && bun run check`: `tsc --noEmit`, `biome check` (543 files), and `bun test` (4,886 pass, 0 fail across 191 files).
- `cd app && bun run build`, then `bun scripts/regenerate-trial.ts` at 320, 860 and 1,400 px (PASS) with visual inspection of the generated screenshots (`two`, `panel`, `accepted` across widths), and `bun run check:undo` (PASS).
- Targeted reproduction scripts against `createGenerator`, `PassagesController`, `DocumentSession`, and `undoChange` (open-editor history undo, mid-stream typing/stopping, empty withdrawal during a second regeneration, deleting an inactive version then undoing, and switching a regenerated segment inside an outer block branch).

**Sizing:**
- **Complexity:** medium — coordinates regeneration-backed alternatives, Slate undo/redo transitions, provenance persistence, caption version controls with focus restoration, and a new Chromium trial across existing modules without adding a new storage record type.
- **Value:** high — delivers the core goal of keeping earlier regenerated text one step away, stops all new writes to `ai_provenance_archived`, and closes the yx9v undo/redo provenance gaps.
- **Risk of merging it:** low — strong memory/IndexedDB and Chromium coverage, with one localized undo-scope defect after an empty withdrawn regeneration that has a narrow, deterministic fix.

The value easily justifies the change; the design reuses passage alternatives cleanly with no extra record type. Conditional approval is appropriate once Finding 1 is fixed and covered by a regression test.

## Finding 1: Important: Undoing an edit made during an empty failed or stopped regeneration detaches the existing alternatives

Recommendation: fix now

**Case:** A segment already belongs to a branch (e.g. `Version 1` and `Version 2`, or an outer block branch holding the segment). The writer clicks Regenerate (placing empty generating segment `s3`), types elsewhere in the document before any text arrives, and the regeneration is stopped, fails, or returns empty. Then the writer presses Ctrl+Z to undo their typing (or redoes it if they undid before the regeneration ended).

**What breaks:** `startGeneration().discard()` (`app/src/editor/ai-segment.ts`) splices `s3`'s undo step out of `editor.history.undos` and silently puts `s2` back, and `replaced.versions.withdraw()` (`app/src/app/passages-controller.ts`) resets `branch.scope.blockIds` to `[s2]`. However, `PassagePlugin.apply` (`app/src/editor/passage-plugin.ts`) already captured `SCOPES_KEY` (`before` and `after`) on the typing batch while `s3` was live, holding `blockIds: [s3]`. Pressing Ctrl+Z (or redo) calls `restoreScopes(...)` and overwrites `branch.scope.blockIds` with `[s3]`, which no longer exists in the document. Immediately:
- `branchOfSegment(branches, s2)` returns `undefined`, so the caption's version switch disappears;
- switching alternatives in Outline & versions fails with `anchor_not_found`;
- the next save persists the broken `blockIds: [s3]`, so reloading does not recover the earlier versions; and
- any outer block branch holding `s2` is likewise detached.

Reproduced directly: after generating `One.`, regenerating `Two.` (`s2`), starting a third regeneration (`s3`), inserting `"!"` into paragraph 0, cancelling before text arrives, and calling `session.editor.undo()`, `branch.scope.blockIds` changed from `[s2]` to `[s3]`, `branchOfSegment(..., s2)` became `false`, and `switchAlternative` failed with `anchor_not_found`.

**Required fix:** When `withdraw()` runs in `app/src/app/passages-controller.ts`, rewrite any `scopeSnapshots` entries on `editor.history.undos` and `editor.history.redos` (e.g., via a small helper in `app/src/editor/passage-plugin.ts` that visits each batch's `SCOPES_KEY` `before`/`after` snapshots) so `blockIds` referencing `resultId` are replaced back with `segmentId`. Add a regression test in `app/src/generate/regenerate.test.ts` covering a second regeneration stopped/failed empty after typing elsewhere, followed by `undo()` (and `redo()`), asserting the branch still anchors `s2` and can switch back to `Version 1`.

## Finding 2: Useful: Undoing a regeneration after discarding an earlier version leaves a single-version AI text branch

Recommendation: defer
Dropped by mcp:launch:3227361d8fced228a9d007786d0efd976c6938679018995372f3e39e786c6735: Fixed before merge in 08070f9f, checked by a second reviewer

**Case:** A segment has 3 versions (`Version 1`, `Version 2`, `Version 3`). The writer deletes inactive `Version 1` in Outline & versions (leaving `Version 2` and `Version 3`, without pushing a Slate undo step), then presses Ctrl+Z to undo `Version 3`.

**What breaks:** In `app/src/app/passages-controller.ts`, `takeOut()` computes `const closes = !known && versions.length === 1;`. Because `known` was truthy when `Version 3` started, `closes` is `false`, leaving a 1-version `AI text` branch (`[Version 2]`) in `branchesData` and Outline & versions even though the caption switch is hidden and nothing remains to choose. Changing that check to `const closes = !hasOriginal(branch) && versions.length === 1;` matches `withoutVersion()` (and still preserves manual branches with an Original).

## Finding 3: Useful: Switching versions on a regenerated segment inside an outer block branch leaves the outer branch pointing at the previous segment ID

Recommendation: defer
Dropped by mcp:launch:3227361d8fced228a9d007786d0efd976c6938679018995372f3e39e786c6735: Fixed before merge in 08070f9f, checked by a second reviewer

**Case:** The writer creates an outer block branch covering `["p2", s1]`, regenerates `s1` to `s2` (`regeneration`'s `inOthers` updates the outer branch's scope to `["p2", s2]`), and then clicks Previous version (`<`) on `s2` to switch back to `s1`.

**What breaks:** `switchTo` in `app/src/app/passages-controller.ts` updates only the switched branch's `scope`, not outer block branches whose `scope.blockIds` included `s2`. Afterward, `restoreOriginal` or `switchAlternative` on the outer branch fails with `anchor_not_found` until the inner segment is switched back to `s2`. Nested block branches in `switchTo` had this limitation already, so this is safe to defer.

---
schema: atelier.review
schema_version: 3
round: 1
commit: 84337bd52b360e98b7d462c4f36754a28c8c6eff
reviewers:
- thread:delegated-task:command%3Amcp%3Abdebeb2b-5850-43b2-871e-58aa224f11db%3Adelegate-task%3A850d76ca-4d2f-414e-972e-38204ec5acb8
model: grok-4.6
verdict: approve
created_at: 2026-12-24T05:35:45.848Z
---

## Summary

Reviewed `master...84337bd5` against every Done when line, DESIGN.md Scratchpad / "The bar and the right column" / "Agent Slip", and the report's notes (leftover collecting declined, empty sets declined, Review moves focus, same-name rows).

**Sizing:**
- **Complexity:** medium — a new Process column (page-frame dock and phone sheet), leave-out cascade, exclusive leftover decline, and the confirmation / notices moving off the page head. Several owners, one sitting.
- **Value:** high — this is the redesign the Goal asks for: the review beside the Scratchpad, in the writer's words, without boxes that push the writing.
- **Risk of merging it:** medium — it ships on the live Process path; a layout or exclusive-staging bug would strand a review or move prose. Failures show (notices, `still` shots) and a set is cheap to decline or undo.

**Checks run:**
- Full serial `cd app && bun run check` on the item branch (`NODE_OPTIONS=--max-old-space-size=3072 tsc --noEmit && biome check && bun test`): passed. Biome 704 files, no fixes. 5,569 pass, 0 fail across 229 files. The implementer ran only `bun run check:fast`.
- Read `story-review.tsx` / `story-review.css` / `story-review-rows.ts`, `scratchpad-process.ts` / `scratchpad-process-ui.tsx` / `scratchpad-notice.tsx`, `proposals.ts` (`accept` with `leftOut`, exclusive inventory), `proposal-plan.ts` (`leaveOut` / `keptCalls` / `proposalNeeds`), `page-frame.tsx`, `document.css`, `world-home-page.tsx`, `scripts/shots.ts`, DESIGN.md, PRODUCT.md, and the tests named below.

**What holds:**
- The review is `.document-dock.review-dock` portaled onto `.page-frame`, overlay at `--dock-left`, same grid cell as `.page`. Scratchpad `.page-sheet` is centered at `--prose-width`, so the column covers right padding and no line of the writing moves. Narrow `pane` (`max-width: 1079px`) is a bottom sheet (`story-review.app.test.tsx`, `shots.ts` `still: true`).
- Rows use `REVIEW_HEADINGS` from `story-words.ts`. Links name the record and never show an ID. A new record has no Before. An existing change uses `TextComparison` (`story-review-rows.test.ts`).
- One Add button. Decline and What was sent live in the column menu. After adding, the column offers Undo and each name opens its record.
- Leave-out follows `leaveOut` / `proposalNeeds`; `accept` plans the rest on the proposal snapshot and forgets what was left out (`proposals.test.ts`).
- Asking is a native `<dialog showModal>`. Running, ready and failed are one `.notice` in `.scratchpad-foot` (grid row 2, under the dock). Try again keeps the chosen text when it is unchanged. Notices never take focus.
- Failures are writer-readable, with the model's error under Details (`&refuse` in the demo).
- No saved-review list on the Scratchpad. A Process dot and menu open a waiting review. Home lists waiting rows without IDs or Refresh. Failed, stopped and declined attempts are listed nowhere. `endInterrupted` declines leftover `collecting` from another tab (`scratchpad-process.test.ts`).
- A read-only tab shows the review without the ways to decide.
- DESIGN.md Scratchpad, PRODUCT.md, and `docs/rebuild/story-proposals.md` describe the column.

**Not re-run:** `bun run build`, `bun run shots`, `bun run check:undo`. The implementer reported those passing, including 146 shots at 1440x900 and 390x844 with Process / review shots marked `still`. No live-model run and no screen-reader pass, as the report says.

The leftover exclusive copy does not stop the Goal. Approve, with Finding 1 deferred.

## Finding 1: Useful: exclusive refusal still tells the writer to open a saved story review after that list is gone

Recommendation: defer
Taken: worldcrafter-oe4n by 7725d981-f691-4ec7-a9df-7cb4af0d8dbc

**Case:** A writer starts Process while another exclusive run is pending or invalid, or a second Process in the same tab loses the exclusive race (`scratchpad-process.test.ts` asserts the details contain `"saved story review"`).

**What breaks:** The Scratchpad no longer has a list of saved reviews. `proposals.ts` still refuses with "Open the saved story review and accept or decline it before another Process run. Unsupported reviews need a compatible app." The waiting set is on the Process menu (dot) and on Home as a row. For an unsupported record the second sentence still holds, and Home still lists waiting rows. They are not stuck; the sentence points at a list this item removed.

**Required fix:** Point them at the Process menu or Home, or name the waiting review, instead of a saved list.

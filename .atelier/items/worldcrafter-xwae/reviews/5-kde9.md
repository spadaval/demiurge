---
schema: atelier.review
schema_version: 3
round: 5
commit: aee9ab62057b171f1fa89d9ba9ed56bef69de576
reviewers:
- thread:delegated-task:command%3Amcp%3Abb6876b9-03ee-42a1-be37-c569a70b61c2%3Adelegate-task%3Ae15e6b4e-9b1b-4d91-aff7-77ad713db08b
model: gpt-6.1-sol
verdict: conditional
created_at: 2026-12-06T18:01:25.757707945Z
---

## Summary

Checked the three carried findings and the changes since `bd09265c060979ffe5d60756fe8c4439d114256f`, concentrating on `926574dbca447cff198a7b0b4a9dbb0f789d8871`: removal of the released-document writes and manuscript title subscription, queued scene renames, title-field draft tracking, and the added app/store regressions. Earlier rounds' size assessment and untouched requirements stand. The lead explicitly withdrew name transfer on unlink in architecture §5 and filed `worldcrafter-mxoa`, so the remaining draft-name limitation is already accounted for.

`cd app && bun run check` passes: TypeScript, Biome, 1,811 tests and 226,852 assertions. This includes the held-batch prose-preservation test and both pending-rename regressions. `git diff --check` passes.

An additional happy-dom reproduction using the manuscript app helpers and real services found that a failed rename cannot be retried by committing its unchanged text. With writes restored, Enter leaves the field showing `The storm`, the rail/tab/bible showing `Untitled`, and the original error displayed. The reproduction is outside the checkout at `/tmp/worldcrafter-xwae-round5/retry.test.tsx`; no application file was changed. I did not drive a browser, rerun the layer measurement, or re-review untouched requirements. Finding 4 has one observable correction, verified by the app regressions and the configured merge check; no further review round is needed once that condition is met.

## Finding 1: Important: Unlinking a scene can overwrite prose that has already saved
Recommendation: fix now
Was: 4-ya3w.2
Response: fixed in 926574dbca447cff198a7b0b4a9dbb0f789d8871
Now: fixed

`releasedDocuments` and its full-record document writes are removed. `saveAfter` now saves only story records, and the manuscript no longer changes released sessions' titles. There is no stale prose write left in the removal, unlink or relink path. The passing held-removal regression asserts that its batch contains no `saveDocument` and that prose saved before release survives. Deferring the former scene name on the loose draft follows the lead's explicit ruling and `worldcrafter-mxoa`.

## Finding 2: Important: Completing a pending rename erases newer typing in the title field
Recommendation: fix now
Was: 4-ya3w.3
Response: fixed in 926574dbca447cff198a7b0b4a9dbb0f789d8871
Now: fixed

The title effect preserves a draft edited since the last submission and ignores an earlier saved name while a later submission remains pending. The passing app regression holds `First title`, types `Second title in progress` without leaving the field, releases the earlier write, verifies the newer draft survives, then commits and reloads the newer story title.

## Finding 3: Important: Renaming back to the current title is dropped while a rename is pending
Recommendation: fix now
Was: 4-ya3w.4
Response: fixed in 926574dbca447cff198a7b0b4a9dbb0f789d8871
Now: fixed

The pre-queue equality check in `manuscript.rename` is removed. The field now submits an edited draft even if it matches the currently displayed persisted title. The passing held-batch regression exercises both service and field reversals from `First title` back to `Untitled` and verifies the reloaded story and displayed names finish at `Untitled`.

## Finding 4: Important: A failed title cannot be retried without changing its text
Recommendation: fix now

`app/src/app/pages.tsx:134-145` clears `edited.current` before submitting and never makes a failed submission eligible for another commit. After a storage error, the field retains the rejected name beside an alert, but both Enter and blur return at line 135 unless the writer changes the text again. The previous field would resubmit because its draft still differed from the persisted title.

Reproduced in the rendered real-world app: create an `Untitled` scene, refuse story batches, type `The storm` and blur, wait for the failure alert, restore successful batches, then focus the unchanged field and press Enter. The stored scene remains `Untitled` and the error remains. Repeating focus/blur also submits nothing. The existing failure-recovery test changes the title to `The storm.`, which hides this regression.

Keep a failed title eligible for an explicit Enter or blur retry, without requiring a text change and without resubmitting an earlier value over newer typing or a newer submission. For conditional approval, add an app regression in `app/src/app/manuscript.app.test.tsx` named `a failed title can be retried unchanged` that exercises Enter and blur retries separately: refuse the initial rename, wait for its error, restore writes, recommit the same field value, and assert the reloaded scene title plus rail/tab/field agree and the error clears. The configured merge check runs `cd app && bun install --frozen-lockfile > /dev/null && bun run check`; that check must pass with this regression and the existing pending-edit regressions. These assertions define the accepted outcome without another review.

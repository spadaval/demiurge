# Live manuscript checks

The first two items now supply the [saved writing view](../../../docs/rebuild/saved-writing.md) and the [visible text projection](../../../docs/rebuild/manuscript-projection.md). The [World home checklist](../../items/worldcrafter-rub3/item.md) now names both contracts so Find, counts and download can share the same view.

In a local Chromium trial the saved view and projection counted 28 words across seven active scenes, including two plans. A missing article left 28 manuscript words and an incomplete set of pages for Find. A missing scene left 24 words and an incomplete manuscript. Reopening an interrupted segment can also show ready text in the editor before the recovery save succeeds. Test the saved state and the live state separately.

Projecting 1,000 synthetic scenes of 1,001 words each took about 280 to 370 ms in local Chromium before any UI work. Check the number of storage reads and unchanged bodies processed during typing. The timing describes one machine.

## Which scenes count on each page

Use the [shared writing view](../../../docs/rebuild/workspace-writing.md) for the [scene, chapter and book counts](../../items/worldcrafter-ub73/item.md). Check each count against the scene IDs the page represents. The [container page](../../../app/src/app/container-page.tsx) falls back to each scene’s own book and chapter assignments when placement conflicts.

In a local Chromium fixture, the two books called The Salt Light listed scenes worth 17 and 6 words by hand. Three chapters called The Lamp had 14, 0 and 6 words. The first book included three words directly under the book. Five unassigned words brought the world to 28.

In a second copy, one four-word scene named the first chapter and the second book. The direct scene referenced a missing chapter. The page lists now gave 13 and 10 words for the books and still 14 for the first chapter. The world still had 28 words. Summing chapter totals for a book would miscount both cases.

When I closed a scene after enclosing three words in a private note and adding one word, both panes withheld the old total of 28 during the version check and returned to 26. While waiting, World home said “Writing could not be read” and suggested Refresh. The read had succeeded. Distinguish a pending check from a failed read when sharing count messages across these pages.

## Checking the whole download

For the [Markdown download](../../items/worldcrafter-7vtj/item.md), compare the file with a hand-written manuscript. A correct total alone would miss a misplaced scene. In the 28-word example above, the first book has a chapter with two written scenes. Watch change follows directly under that book, Quiet stands on its own and another book named The Salt Light follows Quiet. The scene headings therefore use levels 3, 3, 2, 1 and 3. The two plans supply no headings. The first scene's own level 2 heading becomes level 5. The word “light” stays linked and the unmatched opening brackets in Quiet stay visible.

A separate example tests repeated group titles. Move Leaving the lamp to the second book and its chapter. Assign Quiet to the first book and its opening chapter. Leave the telling order unchanged. Both books have the same title. The file should still have four level 1 book headings in the order first, second, first, second. Watch change follows the third heading at level 2. The total stays at 28 words.

The [shared view](../../../docs/rebuild/workspace-writing.md) can display unsaved words before a writer's save succeeds. Check that a failed save leaves the current text editable and delivers no file. Verify that a reader can still download the previous saved manuscript. In local Chromium, appending the sentence `Gulls [[keep private]] cry.` to Watch change during a forced save failure raised the writer's total from 28 to 30. The reader still saw 28. After Retry saves and a reader refresh both saw 30. Check that the new file contains `Gulls cry.` and that the note remains in the editor.

An unrelated problem with an article does not make the manuscript incomplete. Keep the safety check specific to what reaches the file.

## What a remembered phrase should find

The [shared writing view](../../../docs/rebuild/workspace-writing.md) now supplies active pages and projected text. The [Find checklist](../../items/worldcrafter-sgwl/item.md) names the searchable fields because a hit on private notes could otherwise pass a test for finding a book by synopsis. In a local sample with 26 saved pages, I checked 38 queries against the selected fields and projected prose before building Find. These examples distinguish pages even when their names repeat.

- In Leaving the lamp, `He stopped. [[check the date]] Rain fell.` has a note spanning a bold word and a link. Searching for `stopped. Rain` should find this scene. The phrase `check the date` should find only Quiet, where the opening brackets are unmatched. Looking for `stopped.` should return Leaving the lamp before Quiet.
- Three chapters are named The Lamp. A Wiki object is named The lamp. A fifth page, Leaving the lamp, has a partial title match. The four exact matches should precede it. The repeated chapters need their own locations or positions even though two parent books share a name.
- The scene Quiet and a character alias Quiet both outrank a loose draft containing “A quiet wind.” The character also has the authored alias Fiore and a legacy alias Old salt. Each should open the same character. The old document title does not name another page.
- An unaccented e followed by a combining acute in the query should find the single character é in “Café sails.” Check the other direction too. In the loose draft, `.*` and `[a-z]?` are literal text. Keep the displayed extract and highlight on the right characters.

These are expected matches for the sample. Verify Find itself and keep the [dialog](../../items/worldcrafter-b8lv/item.md) separate. For scale, include a common query with many hits and a rare phrase near the end of the million-word example. Record the time and storage work for initial and repeated queries.

## Returning to prose after Find

In local Chromium, [Find](../../../docs/rebuild/find.md) returned the expected pages for all 38 prepared queries in memory and IndexedDB. The sample has three chapters called The Lamp, two books with the same title and a chapter whose ID is the string `true`. Another chapter ID contains a slash, spaces, punctuation and Greek text. Use the application's existing route encoding. A hit on an alias opens its article, a planned scene has no prose document and a disputed body must stay hidden even when the record title matches.

Opening a result starts a fresh ownership read. The shared writing view enters loading during that read. Keep the dialog responsive to cancellation. If the writer presses Escape, changes the query or opens a different Find dialog before the read finishes, the old callback must not navigate. A fresh read may also move a row, so identify the chosen result by page instead of row number. No storage read is needed for typing a query.

The [keyboard decision](decisions.md) distinguishes what was selected when Find opened from the selection Slate had last recorded. After cancelling, type immediately and check the resulting prose. The existing [input handling](../../../docs/rebuild/workspace-writing.md) protects rapid edits while React still owes the editor a render.

For a collapsed caret control, click inside the paragraph. I found an [earlier arrow-key problem](../../items/worldcrafter-plnj/item.md) at a5600e6b without Find. After Home then Right, the caret jumped from 0 to 6 before the shortcut. End then Left jumped from 18 to 4. Keep that reproduction separate. Verify that Find preserves the range present on shortcut keydown, including after these sequences.

# Live manuscript checks

The first two items now supply the [saved writing view](../../../docs/rebuild/saved-writing.md) and the [visible text projection](../../../docs/rebuild/manuscript-projection.md). The [World home checklist](../../items/worldcrafter-rub3/item.md) now names both contracts so Find, counts and download can share the same view.

In a local Chromium trial the saved view and projection counted 28 words across seven active scenes, including two plans. A missing article left 28 manuscript words and an incomplete set of pages for Find. A missing scene left 24 words and an incomplete manuscript. Reopening an interrupted segment can also show ready text in the editor before the recovery save succeeds. Test the saved state and the live state separately.

Projecting 1,000 synthetic scenes of 1,001 words each took about 280 to 370 ms in local Chromium before any UI work. Check the number of storage reads and unchanged bodies processed during typing. The timing describes one machine.

## Which scenes count on each page

Use the [shared writing view](../../../docs/rebuild/workspace-writing.md) for the [scene, chapter and book counts](../../items/worldcrafter-ub73/item.md). Check each count against the scene IDs the page represents. The [container page](../../../app/src/app/container-page.tsx) falls back to each scene’s own book and chapter assignments when placement conflicts.

In a local Chromium fixture, the two books called The Salt Light listed scenes worth 17 and 6 words by hand. Three chapters called The Lamp had 14, 0 and 6 words. The first book included three words directly under the book. Five unassigned words brought the world to 28.

In a second copy, one four-word scene named the first chapter and the second book. The direct scene referenced a missing chapter. The page lists now gave 13 and 10 words for the books and still 14 for the first chapter. The world still had 28 words. Summing chapter totals for a book would miscount both cases.

When I closed a scene after enclosing three words in a private note and adding one word, both panes withheld the old total of 28 during the version check and returned to 26. While waiting, World home said “Writing could not be read” and suggested Refresh. The read had succeeded. Distinguish a pending check from a failed read when sharing count messages across these pages.

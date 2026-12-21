# Live manuscript checks

The first two items now supply the [saved writing view](../../../docs/rebuild/saved-writing.md) and the [visible text projection](../../../docs/rebuild/manuscript-projection.md). The [World home checklist](../../items/worldcrafter-rub3/item.md) now names both contracts so Find, counts and download can share the same view.

In a local Chromium trial the saved view and projection counted 28 words across seven active scenes, including two plans. A missing article left 28 manuscript words and an incomplete set of pages for Find. A missing scene left 24 words and an incomplete manuscript. Reopening an interrupted segment can also show ready text in the editor before the recovery save succeeds. Test the saved state and the live state separately.

Projecting 1,000 synthetic scenes of 1,001 words each took about 280 to 370 ms in local Chromium before any UI work. Check the number of storage reads and unchanged bodies processed during typing. The timing describes one machine.

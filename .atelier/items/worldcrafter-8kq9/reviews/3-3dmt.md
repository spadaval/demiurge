---
schema: atelier.review
schema_version: 3
round: 3
commit: 139e4acae08b1bcc44fdefc19e5b79fb0ddf8f6c
reviewers:
- thread:delegated-task:command%3Amcp%3A928fcc0a-bdc4-4327-81b5-dc2230fde373%3Adelegate-task%3Areview-worldcrafter-8kq9-r3
model: null
verdict: conditional
created_at: 2026-12-26T03:27:01.243Z
---

## Summary

The three round 2 cases are fixed. One display correction remains before merge. The spine can reverse a saved order between a row and a reference in the same group. The correction only affects where the reference appears.

I compared a2069f48 with 2-l497 and reviewed master...139e4aca against the item and mission design §2. All 130 Timeline model and app, Bible, inspector and story rendering tests passed. I also ran temporary Bun probes for dates, moves and reference ordering, including an inline edit against the app fixture.

I ran six Timeline shots on each target screen against the existing build. All 12 passed the layout checks. I inspected the table, focused child, date warning and narrow spine. I did not repeat the full suite or build. The private terms script skipped its scan because the denylist was absent.

## Finding 1: Critical: Dragging A past E deletes a nonadjacent A before C rule
Recommendation: fix now
Was: 2-l497.6
Response: fixed in a2069f48d973aac7a438ec36fe19dce2d289b6e7
Now: fixed

The move refuses and names C before generating commands. Tests cover both spellings of the link and a move within a chain.

## Finding 2: Important: An open date form moves the event when the era's starting year changes
Recommendation: fix now
Was: 2-l497.7
Response: fixed in a2069f48d973aac7a438ec36fe19dce2d289b6e7
Now: fixed

Moving the epoch to 1 displays 2 AT and preserves [3, 4). The precision edit survives regrouping. A typed year that changes meaning produces a warning and the first submission saves nothing.

## Finding 3: Critical: An undated child of a dated event is missing from Unplaced on the Fold
Recommendation: fix now
Was: 2-l497.8
Response: fixed in a2069f48d973aac7a438ec36fe19dce2d289b6e7
Now: fixed

Unplaced includes the reference. Following it opens the ancestors and focuses the single editable row on both screens.

## Finding 4: Important: Spine shows the lamps before the truce after the writer sets them to come after it
Recommendation: fix now

In the app fixture I extended the war to [-14, 6) and put its truce in 3 AT, the year the lamps are lit. On the lamps row I chose Another event, after, The truce and Add. Storage and the success message both said the lamps came after the truce. Under After Tide, Spine showed the lamps first and the truce reference second. Table correctly showed the truce first. The Fold only has Spine. I also reproduced this in Unplaced with `world("war@-14..-10 day<war letter", "day:before:letter")`.

At `app/src/app/timeline-model.ts:105-114,192-203`, roots and references are ordered separately. The merge compares only start dates, so a reference always follows equal or undated roots. Keep the existing root order and drag siblings. When inserting each reference, bound its preferred date slot by the last entry known to precede it and the first entry known to follow it, using the compiled chronology. Keep the current date tie-break where unconstrained. No saved links need to change. Test both fixtures, including the reverse relation, and check that the root order still matches `siblingsOf`.

## Finding 5: Useful: The previous save message covers the date warning on the Fold
Recommendation: defer

In the 875 × 915 `timeline-date-shifted` shot, “Saved the eras.” covers the middle of the warning about the changed year. The message can be dismissed and clears after six seconds. The warning remains and the first submission leaves storage untouched. Dismiss the previous plain success message when reporting the changed date so the writer can read it immediately.

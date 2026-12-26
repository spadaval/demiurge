---
schema: atelier.review
schema_version: 3
round: 1
commit: a85a18527754734e0b115a8a6ed8edc78830daa7
reviewers:
- thread:delegated-task:command%3Amcp%3A928fcc0a-bdc4-4327-81b5-dc2230fde373%3Adelegate-task%3Areview-worldcrafter-8kq9-r1
model: null
verdict: changes
created_at: 2026-12-26T02:38:41.412Z
---

## Summary

A drag can silently change what the writer said about other events, and saving an unchanged date can shorten an event. These need another review after the ordering and date conversions change.

- **Complexity: high.** The page adds two views, persistent folds, a new ordering algorithm and a batch edit path.
- **Value: high.** The mission needs nested events and editable dates on both screens.
- **Risk of merging: high.** The new edits can silently change saved dates and constraints.

I checked the diff from master through a85a18527754 against the item and design §2. I inspected the 4K spine and table and Fold shots including the co-author, loop, date, relation and era forms. The layouts looked aligned. I reran the Timeline, Bible and inspector tests (83 passed) and ran additional Bun probes with the model tests' world builder. The private terms command skipped its scan because the denylist was absent. I did not repeat the full build or screenshot run.

## Finding 1: Critical: Dragging A past E asserts an order between D and E

Recommendation: fix now

The fourth Done when line limits a drag to affected adjacent links. With five undated, unconstrained rows A B C D E, moving A after E produced both E before A and D before E. D and E were neighbours throughout. The second assertion changes the story solely to break a display tie. With D simultaneous with E, the same legal move was refused. With 150 rows and the last two simultaneous, the planner requested 151 new IDs before refusing.

In `app/src/app/timeline-model.ts:357-367`, the loop adds links until the sort matches the target, even repeating an impossible link. Keep tie-breaking in the display order and limit saved edits to the source and destination adjacencies. Test the exact commands and resulting order in both examples.

## Finding 2: Important: Reversing a pair silently deletes the writer's time gap

Recommendation: fix now

With A three years before B, moving B before A removed the duration-bearing constraint and replaced it with an unqualified B before A. The report says a gap stays. The duration guard at `timeline-model.ts:349` comes after the filter at lines 319-326 has already removed it. The existing gap test inserts a third event and never reverses the pair.

Refuse a move that would discard a gap, explain which gap prevents it and leave the timeline intact. Cover both before and after with a duration.

## Finding 3: Important: Saving a span that ends outside the eras can shorten it by four years

Recommendation: fix now

With only a backward BT era at epoch 0, a stored span from -4 to 3 opens with start 4, era BT and Until 2. Passing that untouched form through `readWhen` returns start -4 and end -1. Even changing only How exact rewrites the date.

At `timeline-model.ts:469-475,490-501` a plain calendar end gets the start's era on read. When the end cannot be expressed in that era and has no explicit era, use an unambiguous form such as the raw calendar span with None selected. Check that opening and saving preserves both endpoints, including after removing the forward era.

## Finding 4: Important: The day clock edits days as calendar years

Recommendation: fix now

In a day-based world, the row “day 3 to 6” opens with Until 5. Typing 6 saves end 7. A point at day 3 opens with Until 2. The span 3 to 3.5 opens with “3-07-02 11:59” in Until, which the same form rejects as nonnumeric.

In `timeline-model.ts:461-520`, use the clock's numeric endpoints directly for non-year worlds in both directions. Test whole, fractional and point positions against the row text.

## Finding 5: Critical: A dated child can disappear from its era on the Fold

Recommendation: fix now

The first Done when line requires strict grouping by era. With an undated war containing one day at 12 BT, the spine has only Unplaced. With a war spanning -2 to 4 and a truce at 2 AT, the spine has only the BT heading. In both probes the table correctly lists the child in its own era, but the Fold has no table.

`timeline-model.ts:83-91` groups only roots. Preserve inline nesting while making a child discoverable from its own era when the parent's group differs, for example with a reference there that opens the path to the child. Cover both cases on the narrow spine and keep a single editable row per event.

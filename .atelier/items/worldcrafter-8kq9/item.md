---
schema: atelier.item
schema_version: 3
id: worldcrafter-8kq9
title: Rebuild World Timeline as Era-grouped fractal spine and wide-screen Table
status: approved
mission: worldcrafter-4jvf
labels: []
priority: high
blocked_by:
- worldcrafter-o645
- worldcrafter-1tm3
implementers:
- thread:delegated-task:command%3Amcp%3A928fcc0a-bdc4-4327-81b5-dc2230fde373%3Adelegate-task%3Aimpl-worldcrafter-8kq9-r1
- thread:delegated-task:command%3Amcp%3A928fcc0a-bdc4-4327-81b5-dc2230fde373%3Adelegate-task%3Afix-worldcrafter-8kq9-r2
- thread:delegated-task:command%3Amcp%3A928fcc0a-bdc4-4327-81b5-dc2230fde373%3Adelegate-task%3Afix-worldcrafter-8kq9-r3
- mcp:launch:f1e573ab7c00bb0f19e03b026201b27c2d3f51c1fc4b00e9bf67c03cd74a5bd8
ready: null
trivial: null
caused_by: null
created_at: 2026-12-25T22:54:37.898Z
---

## Goal

Replace the flat alphabetical `Timeline` list (`app/src/app/planning-timeline.tsx`) with an **Era-grouped fractal spine** and **wide-screen Table** built directly in the Obsidian & Bone visual system (`worldcrafter-o645`) on top of `EraConfig` and `TimeEvent.parentEventId` (`worldcrafter-1tm3`).

See mission [design.md](../../missions/worldcrafter-4jvf/design.md) §2 for layout, responsive rules, and anti-slop discipline.

Owes mission criteria 4 and 8:
- Group events strictly by **Era** (from `EraConfig`, plus `"Unplaced"` for undated events), displaying tabular monospace era coordinates (`--time`).
- Support expanding and collapsing fractal child events (`parentEventId`) inline along a `1px` vertical rail with quiet nested counts (`3 nested`), surfacing any sync-broken cycle warning cleanly without crashing recursion.
- Provide a **Spine** view (default on all screens, touch-friendly on Z Fold) and a **Table** view (wide screens `>= 1080px` page container only; hidden on narrow/Fold widths so zero horizontal scroll occurs).
- Support direct inline dating (Era + Year or relative constraint) without leaving the list, and drag-to-order rewriting only the affected adjacent `before` constraints.
- Provide the Era configuration affordance so writers can define or edit custom eras (`EraConfig`) directly from the Timeline.

## Ready for review

- [x] `planning-timeline.tsx` groups events strictly by Era (from `EraConfig` via `app/src/story/eras.ts`, plus `"Unplaced"` for undated events), displaying era coordinates in tabular monospace (`.tabular` / `--time`) using Obsidian & Bone tokens (`worldcrafter-o645`).
- [x] Events with nested children (`parentEventId` via `resolveEventHierarchy` in `app/src/time/hierarchy.ts`) show a quiet disclosure toggle with nested count (`3 nested`) and expand/collapse children inline along a `1px` `--rule-strong` vertical rail; any sync-broken `event_cycle` warning surfaces cleanly without crashing recursion.
- [x] Provides a **Spine** view (default on all screens, touch-friendly on Z Fold) and a **Table** view (wide screens `>= 1080px` page container only; hidden below `1080px` / Z Fold so zero horizontal scroll occurs).
- [x] Supports inline dating (Era + Year or relative constraint) directly in the list, drag-to-order rewriting only the affected adjacent `before` constraints, and an Era configuration editor UI (`setEraConfig`) directly from the Timeline.
- [x] `cd app && bun run check`, `bun run build`, `bun run shots /tmp/shots-8kq9` (on 4K and Z Fold with visual screenshot inspection confirming zero overflow and clean alignment), and `bun scripts/check-private-terms.ts --range master..HEAD` pass.

## Scope

In: `planning-timeline.tsx`, timeline CSS, EraConfig editor UI, fractal expand/collapse, inline dating, drag-to-order, and wide-screen Table view.
Out: Unified Event Editor (`worldcrafter-syza`), Etude filter (`worldcrafter-gdym`), Entity Dossier (`worldcrafter-31xw`).

## Report

The Timeline now reads by era, opens an event in place to what is inside it,
and lets the writer set a date or an order without leaving the list.
`worldcrafter-syza` and `worldcrafter-gdym` can build on it.

### Round 3

A new implementer took this over from the round 2 thread to fix the three
findings of `2-l497`, and merged `master` in. Nothing
the writer set elsewhere is lost by a drag, and changing the eras no longer moves
an event whose date form is open.

- **Order (2-l497.6).** A move takes back only links between the moved row and
  the rows beside it, before the move or after. A link with a row further off
  refuses the move and is named: "“A” is set to happen before “C”. Remove that to
  move it past". Both ways of writing it are tested, and so is every move of
  five rows under three sets of links. Beside it, a move that an order through
  other events rules out used to add its link and land elsewhere, or be refused
  without a name. It is now refused, naming the row in the way.
- **Open date forms (2-l497.7).** A form knows what it was opened on. While its
  date isn't typed in, the date follows the story, and only "How exact" keeps what
  was typed. A date that was typed stays as typed. If the eras now give it another
  meaning, the first Set date saves nothing and says so: "“5” was 5 in your
  calendar and is now 6. Set the date again if that is right". Pressing it again
  saves. The form also survives its row moving to another era.
- **Undated events (2-l497.8).** An undated event with nothing above it under
  Unplaced has the same quiet line there, without a date. Pressing it opens the
  way and puts focus on its one row. `DESIGN.md` says so.

In 400 random runs of six drags on undated lists, no move took back a link to a
row that wasn't beside it. 16 of the 2,400 moves were refused, and the first drag
always landed where it was dropped.

### Round 2

A new implementer took this over from the round 1 thread to fix the five
findings of `1-pee1`. A drag no longer says anything about rows it didn't
move, and a date form no longer changes a date it was only opened on.

- **Order (1-pee1.1).** The loop that added links until the list looked right is
  gone. A move can add a link between the moved row and the one now above it,
  another to the one now below it, and one between the two it left if they were
  ordered through it. That is three at most. The list works out the rest: a link
  moves the event it was set on to beside the other. So moving A past E is saved
  as "A after E" and moving E above A as "E before A". They mean the same, and
  the wording is the only thing that tells the two moves apart. The result
  doesn't depend on the order links are stored in, which a reload changes.
- **Gaps (1-pee1.2).** A move that would turn round a pair with a gap is refused
  before anything is removed: "“B” is set to happen 3 years after “A”. Remove that
  to move it past".
- **Spans (1-pee1.3).** A span whose end no era can say opens in plain calendar
  years with None chosen. A test opens and saves spans over six sets of eras.
  Beside it, a form left open while its era was removed would have read "4 BT" as
  year 4. It now asks for another era.
- **Other clocks (1-pee1.4).** A clock of days reads and writes the numbers on its
  row. "3" with no Until is now the moment "day 3"; "day 3 to 4" needs its Until.
- **Eras on the spine (1-pee1.5).** A dated event with nothing above it in its own
  era has a quiet line there, with its date and what it is inside. Pressing it
  opens the way and puts focus on the event's one row.

Known limit: a row with no date can shift when another is dragged, if a link the
drag takes back was all that held it. Put E above A, then drag A above E, and E
goes back to its place by name. Holding it would need a link nobody stated, as in
1-pee1.1. In 250 random runs on undated lists the first drag always left the list
as dropped, and each of the next five did 92 to 95% of the time. If that turns out
to annoy, the list's last order could be kept on the device as a hint.

### What was built

- **Spine** (`planning-timeline.tsx`, `timeline.css`): events under their own
  era, then "Unplaced". Dates stand in one monospace column at every depth. "3
  nested" opens the events inside along a 1px `--rule-strong` line. What is open
  is kept for each world under `worldcrafter:<world>:timeline`.
- **Table**: every event on its own line. The switch to it is only in the page
  from 1080px of page width, measured by the new `usePageAtLeast`
  (`page-frame.tsx`), so the Fold never has it. `worldcrafter-syza` can use the
  same hook to decide between the docked editor and a page.
- **Dates** (`timeline-when.tsx`): pressing a date, or "Set date", opens a form
  under the row for a year in an era, or for what the event is before or after.
- **Order**: rows are dragged, moved with Alt and the arrow keys, or moved from
  the row's menu, which is the way on touch. One move is one change in History,
  through the new `Bible.editTogether`, which saves all of its commands or none.
- **Eras…** (`timeline-eras.tsx`): adds, edits and removes the world's eras.
- **Loops from sync**: a notice names the events and offers to settle it. Each
  event is still listed once.
- `timeline-model.ts` holds the grouping, order, date words and moves as pure
  functions. `DESIGN.md` has a section on the page.

### Choices a reviewer may want to question

- An undated event stays under Unplaced even when events inside it have dates,
  because the item asks for strict grouping by the event's own date.
- A move adds links only to the two rows it now stands between, and only where
  the order isn't known already. It removes the links with those
  two rows, or the two it left, that the move contradicts, and joins the two rows it left if they were ordered through it. A link with a gap
  set on it is never removed.
- A date is never changed by a drag. A drop that a date rules out is refused
  with the reason. A row can't be dragged into another era; its date says that.
- The Eras… button shows only in a world that counts years, as eras apply only
  there. A world with no events yet shows the empty page, without the button.
- The old page's "12 years" gap line and the year in the margin are gone.
- The spine keeps the prose width, so `.side-panel` has room beside it and needs
  no change here.

### Limits

- Ordering compares every two events. For 500 events and 200 links the
  spine takes about 0.06 s to work out here, once for each change to the story,
  the table 0.02 s more while it is shown, and a move 0.03 s.
- A date that contradicts a "before" or "after" link is saved, as it is from the
  co-author, and the report under the page says so. That sentence comes from the
  chronology and names events by ID ("the position of bell in frame world"). It
  read that way before this item, but a date set by hand now meets it more often.
  It needs an item of its own.

### Checks

- `bun run check:fast` passes on round 3's code with `master` merged in, the
  co-author's `worldcrafter-kv1y` included: types, lint and 6,344 tests. Four
  earlier runs failed: one on an import order, since fixed, and three on time
  limits in `generate.test.ts` and `undo/merge.test.ts` while other work had the
  machine. This item changes neither.
- `bun run build` passes.
- `bun run shots` was run for the Timeline's eleven pages on both screens, 22
  pictures, none scrolling sideways. `timeline-reference-undated` and
  `timeline-date-shifted` are new. I looked at four of them, and at the spine at
  499px. The full set was last taken in round 1.
- In round 1, in headless Chrome, by a script that isn't committed: Alt and an arrow key keep
  focus on the moved row, a dragged row lands where it is dropped, focus goes to
  the next undated event after a date is set, and with
  `prefers-reduced-motion: reduce` nothing animates.
- `bun scripts/check-private-terms.ts --range master..HEAD` exits 0, but it says it
  skipped the check: this machine has no denylist. The new names and events were
  made up for this item.

*Lead takeover note:* Mission lead took over after conditional approval (`3-3dmt`) solely to apply the small `withReferences` chronology-bounding fix (`3-3dmt.4`) with tests, record the response, and merge.

### Responses

- 1-pee1.1: fixed in 935709ab0f48aee44417e9cb32b988905bc6797e
- 1-pee1.2: fixed in 935709ab0f48aee44417e9cb32b988905bc6797e
- 1-pee1.3: fixed in 935709ab0f48aee44417e9cb32b988905bc6797e
- 1-pee1.4: fixed in 935709ab0f48aee44417e9cb32b988905bc6797e
- 1-pee1.5: fixed in 935709ab0f48aee44417e9cb32b988905bc6797e
- 2-l497.6: fixed in a2069f48d973aac7a438ec36fe19dce2d289b6e7
- 2-l497.7: fixed in a2069f48d973aac7a438ec36fe19dce2d289b6e7
- 2-l497.8: fixed in a2069f48d973aac7a438ec36fe19dce2d289b6e7
- 3-3dmt.4: fixed in a0583f004cbfaa1cf695f75c715d0796c0d16012

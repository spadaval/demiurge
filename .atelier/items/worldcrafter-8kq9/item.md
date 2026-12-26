---
schema: atelier.item
schema_version: 3
id: worldcrafter-8kq9
title: Rebuild World Timeline as Era-grouped fractal spine and wide-screen Table
status: changes_requested
mission: worldcrafter-4jvf
labels: []
priority: high
blocked_by:
- worldcrafter-o645
- worldcrafter-1tm3
implementers:
- thread:delegated-task:command%3Amcp%3A928fcc0a-bdc4-4327-81b5-dc2230fde373%3Adelegate-task%3Aimpl-worldcrafter-8kq9-r1
- thread:delegated-task:command%3Amcp%3A928fcc0a-bdc4-4327-81b5-dc2230fde373%3Adelegate-task%3Afix-worldcrafter-8kq9-r2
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
- A move adds "before" links only to the two rows it now stands between, and
  only where the order isn't known already. It removes the links the move
  contradicts, and joins the two rows it left if they were ordered through it. A
  link with a gap set on it stays. Where unrelated undated events would still
  sort differently from the drop, one more link is added to hold the row above.
- A date is never changed by a drag. A drop that a date rules out is refused
  with the reason. A row can't be dragged into another era; its date says that.
- The Eras… button shows only in a world that counts years, as eras apply only
  there. A world with no events yet shows the empty page, without the button.
- The old page's "12 years" gap line and the year in the margin are gone.
- The spine keeps the prose width, so `.side-panel` has room beside it and needs
  no change here.

### Limits

- Ordering compares every two events. For 500 events the spine takes about
  0.13 s to work out here, once for each change to the story, and the table
  0.05 s more while it is shown.
- A date that contradicts a "before" or "after" link is saved, as it is from the
  co-author, and the report under the page says so. That sentence comes from the
  chronology and names events by ID ("the position of bell in frame world"). It
  read that way before this item, but a date set by hand now meets it more often.
  It needs an item of its own.

### Checks

- `bun run check` passes on the submitted code: types, lint and 6,292 tests.
  New ones are `timeline-model.test.ts` (which drops every row at every place in
  four sets of links and finds it there), `timeline.app.test.tsx` and one in
  `bible.test.ts`. Two expectations in `inspector.test.tsx` changed with the page.
- `bun run build` passes.
- `bun run shots /tmp/shots-8kq9` passes for all 412 pictures, none scrolling
  sideways. After the last fix, to which tab the date form opens on, the
  Timeline's 20 were taken again. Seven shots are new, from a seeded world with
  eras (`scripts/timeline-seed.ts`), and `timeline-table` fails if the switch
  shows on a page under 1080px. I looked at the Timeline's pictures on 4K, on the
  Fold, and on the Fold beside the co-author.
- In headless Chrome, by a script that isn't committed: Alt and an arrow key keep
  focus on the moved row, a dragged row lands where it is dropped, focus goes to
  the next undated event after a date is set, and with
  `prefers-reduced-motion: reduce` nothing animates.
- `bun scripts/check-private-terms.ts --range master..HEAD` exits 0, but it says it
  skipped the check: this machine has no denylist. The new names and events were
  made up for this item.

---
schema: atelier.item
schema_version: 3
id: worldcrafter-syza
title: Build unified docked/page Event Editor with What changes here and fix backstory gap rule
status: approved
mission: worldcrafter-4jvf
labels: []
priority: high
blocked_by:
- worldcrafter-o645
- worldcrafter-1tm3
implementers:
- thread:delegated-task:command%3Amcp%3A928fcc0a-bdc4-4327-81b5-dc2230fde373%3Adelegate-task%3Aimpl-worldcrafter-syza-r1
- thread:delegated-task:command%3Amcp%3A928fcc0a-bdc4-4327-81b5-dc2230fde373%3Adelegate-task%3Afix-worldcrafter-syza-r2
- mcp:launch:f1e573ab7c00bb0f19e03b026201b27c2d3f51c1fc4b00e9bf67c03cd74a5bd8
ready: null
trivial: null
caused_by: null
created_at: 2026-12-25T22:54:38.670Z
---

## Goal

Replace the read-only Event dump (`app/src/app/record-page.tsx`) with a single unified **Event Editor** that docks in `.side-panel` beside the World Timeline on wide screens and opens as a full page on Z Fold and deep links—eliminating `"Touched by"` jargon and false `event_unreferenced` gap nags on backstory events.

See mission [design.md](../../missions/worldcrafter-4jvf/design.md) §2 for layout and interaction rules.

Owes mission criteria 4 and 8:
- Build one shared Event Editor component rendered in `.side-panel` on wide screens (`>= 1080px` page container) beside the Timeline, and as a full page on Z Fold or direct route navigation.
- Support inline editing of Title, Summary, When (Era + Year, precision, or relative constraint), Parent Event (`parentEventId` picker preventing cycles), Participants, Causality (causes/effects), Accounts (`Version`), and Linked Scenes.
- Replace `"Touched by"` with a computed **`"What changes here"`** section listing every transition anchored to the event (existing Membership, Knowledge, and Drive turns; extensible for Schema v2 in `worldcrafter-gdym`).
- Update gap detection so backstory events without linked scenes are no longer flagged as `event_unreferenced` gaps.

## Ready for review

- [x] A single shared Event Editor component renders docked in `.side-panel` beside the World Timeline on wide screens (`>= 1080px` page container) and as a full page on Z Fold (`< 1080px`) or direct Event route navigation.
- [x] Supports inline editing of Title, Summary, When (Era + Year via `parseEraWhen`/`writeEraWhen`, precision, or relative constraint), Parent Event (`parentEventId` picker rejecting invalid/cyclic parents), Participants, Causality (causes/effects), Accounts (`Version`), and Linked Scenes.
- [x] Replaces `"Touched by"` with a computed **`"What changes here"`** section listing every transition anchored to the event (existing Membership, Knowledge, and Drive turns; cleanly structured for Schema v2 expansion in `worldcrafter-gdym`).
- [x] Gap detection no longer flags backstory events without linked scenes as `event_unreferenced` gaps (covered by unit tests).
- [x] `cd app && bun run check`, `bun run build`, `bun run shots /tmp/shots-syza` (on 4K and Z Fold with visual inspection), and `bun scripts/check-private-terms.ts --range master..HEAD` pass.

## Scope

In: Unified Event Editor component, `.side-panel` docking from Timeline on wide screens, full-page Event route, `"What changes here"` over existing anchors, deleting `"Touched by"` copy, and fixing backstory `event_unreferenced` gap rules.
Out: World Timeline list/table rebuild (`worldcrafter-8kq9`), Schema v2 verb-first predicates and Etude linking (`worldcrafter-gdym`).

## Report

Every field of an event can now be changed where the writer reads it: in a panel
beside the Timeline from 1080px, and on the event's own page on the Fold or from
a link. The page says what the event changes, and events in the world's past are
no longer listed as gaps.

**The private-terms check scanned nothing.** `check-private-terms.ts` exits 0
with "skipped (denylist absent)", because `~/.config/demiurge/private-terms.txt`
isn't on this machine. The new sample text for the pictures is invented and adds
to the invented harbour world already in `timeline-seed.ts`.

### Round 2

A second implementer thread (`fix-worldcrafter-syza-r2`) took this over from the
first to answer round 1. `master` at 12a86fe2, with `worldcrafter-jpmc`, is
merged in without conflicts.

Both findings had one cause: the page built the edit from what it showed, and the
story could have changed by the time it was saved. `Bible.edit` now also takes a
plan (`PlannedCommand` in `story/tools.ts`), which runs inside the writer queue on
the active story just before the save. The report of what an edit kept is the same.

- **1-xluu.1.** A role is only saved for someone who is still in the event.
  Otherwise it is refused, and the words stay on the page to copy. This replaces
  the `there` check in `RecordText`, which looked before queuing.
- **1-xluu.2.** Adding or taking out a teller names that one teller, and the plan
  reads the account's list. An account that is gone, or is about another event
  now, is refused.
- **Two more with the same fault.** Adding a participant could replace the role
  they had just been given elsewhere, and is now refused. Changing only how exact
  a date is could put back an old date, in the event editor and on the Timeline.
- **Queue order.** Edits that close no editor now enter the queue in the order they
  were made (`withRemovals` in `story/store.ts`). Without this a planned edit could
  overtake a removal started just before it.

The other edits name one link or one field, or already read the story inside the
queue as Scenes does. The names on an article's page (`aliasCommand` in
`article-page.tsx`) still replace a whole list from what the page shows. That
was there before and is not changed here.

Findings 3 and 4 are deferred, as the review recommends.

Round 2 adds eight tests. With the fix taken out, the seven in the event editor
that cover these races fail. `bun run check:fast` passes with 6,396 tests, and
`bun run build` passes. The pictures were not taken again, because nothing about
how the page looks was changed.

### What it does

- **One editor, two places.** `event-editor.tsx` has `EventPanel` and `EventPage`
  around the same fields. Words not saved yet belong to the event, so they are
  there in either. On a 4K window the panel opens beside the list and moves
  nothing. Pages under 2120px give it a column of 400 to 560px.
- **Opening and closing.** Pressing an event opens it in the panel and marks its
  row. Escape or × closes the panel and goes back to the row. "Open as page" and a
  Ctrl-click still reach the page.
- **When** uses the Timeline's own form, with an era and year, how exact, or
  before or after another event. A first date starts in the era of the parent.
- **Part of** leaves out the event itself and everything inside it. The command
  refuses a loop as well.
- **What changes here** comes from `story/event-changes.ts`: memberships,
  knowledge, motivations, and also quantities, which already name an event.
  `worldcrafter-gdym` adds a function to `SOURCES` there. The page draws any
  change from its parts.

### Decisions to check

- **The gap kind is retired.** `event_unreferenced` could only report an event
  that no scene shows, so every one it found was backstory and nothing was left
  for a narrower rule. Marks made against it are dropped on load, as with the
  gap kinds retired before it.
- **"Touched by" is gone from every record's page.** The two lists are now "Linked
  to" and "Linked from". An event shows only what its fields and changes haven't
  said. The co-author's "Touched by this change" is another phrase in another
  place, and stays.
- **An empty list isn't shown.** "Add to the event" at the end offers what is
  missing, as an article does.

### Checks, round 1

- `bun run check` passes: 6,372 tests, 0 failures, with the type check and lint.
- `bun run build` passes.
- `bun run shots /tmp/shots-syza` passes: all 455 pictures, with nothing scrolling
  sideways or covered on 4K or the Fold. An earlier run beside other jobs ran this
  machine out of memory and failed on three co-author pictures. Run alone, it passes.
- `check-private-terms.ts --range master..HEAD` exits 0 but scanned nothing, as above.
- Pictures were looked at on both screens for the panel, the table with the panel,
  the date form, adding a participant and the page. A 1440px window showed the
  panel squeezed to nothing beside the table. That is fixed, and the picture
  script now fails if the panel is under 380px wide.
- New tests: 26 for the editor, with every field tried both in the panel and on the page, and 4
  for what changes at an event. The Timeline's page setup moved to
  `src/test/world-page.tsx` so both files share it.

*Lead takeover note:* Mission lead took over after conditional approval (`2-8vtl`) solely to apply the two small conditional fixes (`currentVersion` guard for account text/removal and non-stale date confirmation message) with tests, record responses `2-8vtl.3` and `2-8vtl.4`, and merge.

### Responses

- 1-xluu.1: fixed in b0bada5056446f6d7c2731668ece5be6f723c221
- 1-xluu.2: fixed in b0bada5056446f6d7c2731668ece5be6f723c221
- 2-8vtl.3: fixed in 07136c0e9394db7aa37744338567b2ed732f4ad6
- 2-8vtl.4: fixed in bd3ba434dd8b6e3a28ca3d0db9a7e9feabd99003

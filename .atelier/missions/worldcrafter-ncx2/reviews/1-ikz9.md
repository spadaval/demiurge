---
schema: atelier.review
schema_version: 3
round: 1
commit: 53ef8ccbbd5103464e6548baa96224a31c2991b9
reviewers:
- thread:delegated-task:command%3Amcp%3A38ab21ea-325e-404d-93cf-3df792442ee4%3Adelegate-task%3A9a9b7b2c-4dd1-49a7-8d9a-e2c4e30aec2f
model: null
verdict: changes
created_at: 2026-12-20T11:54:37.436Z
---

## Summary

I read the mission, `decisions.md`, and the eight items assigned at 53ef8cc (`m0mw`, `5cci`, `2kjt`, `3oqu`, `22q8`, `z98y`, `x5h8`, `u9cg`), plus the owner brief at `docs/shaping/demiurge-ia-authoring-rework.md`. I checked those claims against the tree at master `2a7e79a`: `app/src/app/rail.tsx` (Overview current marker, History in the content tree, chapter rows as fold-only, `ROW = 32`), `app/src/app/pages.tsx` (Home as Continue / New scene / New article), `app/src/app/inspector.tsx` (Cast “Add character” form), `app/src/app/wiki-tree.tsx` (New article form; folder delete moves children up), `app/src/app/tab-routes.ts` and `app/src/app/router.tsx` (unknown tabs fall through to `/doc/$documentId`; no folder/book/chapter/Trash routes), `app/src/app/history-control.tsx` (workspace-lifetime timer; “drafts” in switch guards), `app/src/story/commands.ts` (restore already exists), `PRODUCT.md:53,57-58` and `DESIGN.md` Sidebar / Home / Recoverable removal.

The Why holds. Clicking a chapter only folds (`rail.tsx:477-488`). Cast still uses a name form (`inspector.tsx:440-447`). Removal has commands and no Trash page (`PRODUCT.md:53`, `DESIGN.md:540`). Book/chapter records, optional metadata commands and recoverable Trash markers are already in the bible, so this mission is the authoring IA and pages, not another storage rewrite. `m0mw` as enabler and `5cci` as the first visible path match the shaping Mission 2 split. Direct creation after first-save ownership, nested lenses, Versions as a workspace control, and a metadata-only Trash sheet are the right contracts.

Size. Complexity: high; new sheet types, a shared route/tab/renderer boundary, creation identity, and restore, split across several owners. Value: high; this is the current writing path the owner asked for on 19 December. Risk of merging it: medium; failures show in the rail and sheets and revert, but a wrong restore or a leaked hidden name would be costly, and the plan already guards those.

The Outcome is worth building. Two holes in the checkable item lines would let the mission ship the pages and still miss the two-place workspace and a durable way back to Trash.

I did not read `.atelier/missions/worldcrafter-ncx2/reviews/1-u7n1.md` before this verdict. I did not run `bun run check` (a plan review changes no code).

## Finding 1: Important: 2kjt's Done when can pass while Overview and Scratchpad remain extra primary destinations
Recommendation: fix now

The owner asked for two places, Manuscript and World. `2kjt`'s Goal repeats that. The shaping brief makes World home the World landing, lenses nested under those places, and History/Settings utilities. After this mission the rail can still read as Overview + Manuscript + World Wiki + Scratchpad + nested lenses, which is the crowding the Outcome says planning, continuity and versions must stop doing.

`5cci` reuses the Home sheet and `/overview` and never renames the Overview control (`rail.tsx:86-91` still labels it Overview; `shell.tsx` still titles the tab Overview). `2kjt`'s Done when nests Scene order, Timeline and Cast under Manuscript and Open questions and Contradictions under World, moves Versions and Settings out of the content tree, and only says “Keep World home and Scratchpad reachable.” Reachable is satisfied by leaving the existing Overview and Scratchpad root links in place. Nothing requires the Overview control to become the World place landing, or Scratchpad to live with World rather than as a fourth root row.

That case happens every session: it is the first thing in the rail. The pages can all exist and the 2-place model still fail.

Fix in `2kjt` (with `5cci` free to keep the `/overview` address):

- Manuscript and World are the only primary place headings.
- The Overview control becomes World home (label World, or the local world name) and is that place's landing, including the focused-pane current marker `5cci` already tests.
- Scratchpad is reached from World (section row, World home, or both), not as a sibling of the two places.
- Talk and Inbox can stay in the foot, as `2kjt` already keeps those destinations.

## Finding 2: Important: u9cg never says how a writer opens Trash after the tab is gone
Recommendation: fix now

The Outcome is that removed work is recovered from Trash. `u9cg` adds a utility sheet, Move to Trash, restore-one-identity, and checks that recents and ordinary readers do not disclose removed work. `5cci` also excludes hidden material from World home recents. `2kjt` names Versions and Settings as the workspace controls and does not mention Trash.

Nothing names a standing control that opens Trash. Settings is a foot link today (`rail.tsx:808-811`). Inbox is a foot link. Trash has no analogue. `DESIGN.md:540` still says there is no Trash page; this mission is what adds one.

The normal case: the writer moves a planned scene to Trash, closes the tab or reloads a workspace with no saved Trash tab, and wants it back the next day. Move to Trash is no longer on that scene. World home recents must not show it. There is no Versions/Settings-style control in the plan. Recovery then depends on a leftover tab or a remembered `/trash` address, which does not meet “a visible way to undo removal.”

Fix in `u9cg`, and mention the slot in `2kjt` so the workspace-control work does not have to be reopened:

- Trash is a workspace utility beside Versions and Settings (or a labelled World home link that ordinary readers do not see).
- Opening it with no saved tab, after reload, still lists marker identity, kind, title and availability.
- No live prose preview, as `decisions.md` already requires.

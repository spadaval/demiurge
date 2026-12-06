---
schema: atelier.item
schema_version: 3
id: worldcrafter-v21q
title: Build Wiki Article sheet with Plate prose, structured Infobox, and bidirectional Manuscript backlinks
status: open
mission: worldcrafter-ux8o
labels:
- ui
- wiki
priority: high
blocked_by:
- worldcrafter-htym
- worldcrafter-xwae
- worldcrafter-6xqh
implementers: []
ready: null
trivial: null
caused_by: null
created_at: 2026-12-06T06:47:21.406785199Z
---

## Goal

Deliver the human-usable World Wiki in the current workspace shell (ready for Mission `worldcrafter-ejbb` to restyle into the stacked IDE sidebar): replace the legacy `WorldEntries` rail section (`rail.tsx:454-500`) with a live Wiki folder tree supporting human creation, renaming, moving, and deleting of folders and articles (across all entity kinds), and render any World entity as a Wikipedia-style Article sheet with freeform Plate prose (creating/linking `documentId` on demand), a compact structured Infobox of its diegetic facets with direct edits via `app/src/story/commands.ts`, and clickable scene-level **"In the Manuscript"** backlinks. Wire reverse jumps from Manuscript entity/fact margin notes to the Wiki article.

Owed to the Outcome: humans can immediately create, organize, and edit Wiki folders and articles in a real world and jump bidirectionally between Wiki facts/articles and Manuscript scenes. Detailed checklist to be refined by the mission lead once `worldcrafter-htym` and `worldcrafter-xwae` land.

## Done when

- [ ] The World rail replaces legacy `WorldEntries` (`rail.tsx:454-500`) with the unified Wiki folder tree letting a writer browse, create, rename, move, and delete folders and World articles of any kind (`person`, `organization`, `place`, `culture`, `magic_system`, `technology`, `natural_law`, `species`, `object`, `note`) in a real (non-demo) world.
- [ ] Any World entity opens as a Wiki Article sheet with editable Plate prose (created on demand when `documentId` is absent), a compact Infobox showing its structured facets (`Drives`, `Memberships`, `Knowledge`, atomic `Fact`s, `Events`, `Counts`) with direct edits wired through `app/src/story/commands.ts`, and clickable scene-level **"In the Manuscript"** backlinks.
- [ ] Clicking an entity or atomic `Fact` reference in Manuscript apparatus navigates to its Wiki Article / record.
- [ ] `cd app && bun run check` passes.

## Lead notes

- An article's name is its entity's `name`, stored once: follow `.atelier/missions/worldcrafter-ux8o/architecture.md` §5. Do not store a second copy in the document's title and sync the two.
- Do not push to origin and do not deploy. After `atelier merge`, leave `master` unpushed: skip the `git push origin master` that `AGENTS.md` describes. The mission's Authority withholds pushes until Sumeet gives a go-ahead.
- A World link resolves its ref through `resolveRef` before opening, so a link to a record that was folded into another opens the surviving article, not "Removed record" (`worldcrafter-htym` review finding `3-wpul.4`; today `ScopeLine` in `app/src/app/topics.tsx` links the original ref).
- Reuse the per-document rename state from `worldcrafter-6xqh` for an article's title field; do not keep a draft or a rename's outcome in the field component.

## Scope

In: World rail Wiki tree (replacing `WorldEntries`), Wiki Article sheet, Infobox component with direct edits, scene-level backlink navigation, and tests. Out: IDE split-pane shell and stacked Story+World sidebar (`worldcrafter-ejbb`), paragraph-level prose mention scanning (`worldcrafter-eh1z`).

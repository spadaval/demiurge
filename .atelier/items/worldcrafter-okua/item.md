---
schema: atelier.item
schema_version: 3
id: worldcrafter-okua
title: Replace the World rail's legacy entries with the Wiki folder tree, with folder and article creation, rename, move and delete
status: building
mission: worldcrafter-ux8o
labels:
- ui
- wiki
priority: high
blocked_by:
- worldcrafter-9tvf
implementers:
- thread:delegated-task:command%3Amcp%3A042a70a4-a90f-4b9e-94a4-1a8359b1b7ef%3Adelegate-task%3A90f38dba-9650-4c55-b0ed-44cffc20142e
ready: null
trivial: null
caused_by: null
created_at: 2026-12-06T18:20:44.838012750Z
---

## Goal

Split from `worldcrafter-v21q` by the lead on 2026-12-06, so the tree and the Article sheet are each small enough to review well. This item gives a writer the World Wiki's folders in the current rail: the World tab's legacy `WorldEntries` list (`app/src/app/rail.tsx`) is replaced by the folder tree `wikiTree(story)` returns (`app/src/story/wiki.ts`), and a writer can create, rename, move and delete folders and articles in a real (non-demo) world. `worldcrafter-vv7s` later restyles the rail into the stacked sidebar and keeps this tree.

Opening an article goes to the route it has today (`/world?at=<ref>`, the record sheet). The Article sheet with prose, Infobox and backlinks is `worldcrafter-v21q`, and neither item waits on the other.

## Done when

- [ ] The rail's World tab shows the Wiki tree from `wikiTree(story)`: nested folders in their order, each folder's articles (actors, objects and entities), and articles in no folder at the top level. Folders fold, and an empty folder is a plain row. The legacy `WorldEntries` section and the rail's use of `worldIndex` are gone.
- [ ] `+ Folder` adds a folder at the top level or inside the selected folder. `+ Article` adds an article of a chosen kind (`person`, `organization`, `place`, `culture`, `magic_system`, `technology`, `natural_law`, `species`, `object`, `note`), filed in the selected folder, or with none selected in the kind's default folder from `worldcrafter-9tvf`'s function, and opens it.
- [ ] A folder or an article can be renamed in place. An article's name is its record's name (`.atelier/missions/worldcrafter-ux8o/architecture.md` §5), changed with the record's command.
- [ ] A folder or an article can be moved into another folder or to the top level with a keyboard-reachable action; dragging is optional. A move the command refuses, such as a folder into itself, shows the refusal.
- [ ] Deleting a folder moves what it holds up a level, as `removeFolder` does, and the control says so before it acts. Deleting an article goes through the inspector's existing remove action, which reports what else went; its prose document is kept.
- [ ] Every action goes through `bible.execute` with the commands `worldcrafter-htym` landed; a failed write is shown and leaves the tree as stored.
- [ ] An app test in a fresh non-demo world: the starter folders show, a place is created in Places, a folder is created inside Places, the place is moved into it and renamed, and after a reload the tree is the same. `cd app && bun run check` passes.

## Lead notes

- Do not push to origin and do not deploy. After `atelier merge`, leave `master` unpushed: skip the `git push origin master` that `AGENTS.md` describes. The mission's Authority withholds pushes until Sumeet gives a go-ahead.
- Follow `DESIGN.md` (Sidebar, "World") for the tree's rows and its `+ Folder` / `+ Article` actions, inside the rail's current World tab. Do not build the stacked Story and World sections here; that is `worldcrafter-vv7s`.

## Scope

In: `app/src/app/rail.tsx`, a tree component beside it, `app/src/app/styles.css`, and tests. Out: the Article sheet (`worldcrafter-v21q`), the stacked sidebar (`worldcrafter-vv7s`), agent tools (`worldcrafter-9tvf`).

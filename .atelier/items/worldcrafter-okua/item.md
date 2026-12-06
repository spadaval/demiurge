---
schema: atelier.item
schema_version: 3
id: worldcrafter-okua
title: Replace the World rail's legacy entries with the Wiki folder tree, with folder and article creation, rename, move and delete
status: approved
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

- [x] The rail's World tab shows the Wiki tree from `wikiTree(story)`: nested folders in their order, each folder's articles (actors, objects and entities), and articles in no folder at the top level. Folders fold, and an empty folder is a plain row. The legacy `WorldEntries` section and the rail's use of `worldIndex` are gone.
- [x] `+ Folder` adds a folder at the top level or inside the selected folder. `+ Article` adds an article of a chosen kind (`person`, `organization`, `place`, `culture`, `magic_system`, `technology`, `natural_law`, `species`, `object`, `note`), filed in the selected folder, or with none selected in the kind's default folder from `worldcrafter-9tvf`'s function, and opens it.
- [x] A folder or an article can be renamed in place. An article's name is its record's name (`.atelier/missions/worldcrafter-ux8o/architecture.md` §5), changed with the record's command.
- [x] A folder or an article can be moved into another folder or to the top level with a keyboard-reachable action; dragging is optional. A move the command refuses, such as a folder into itself, shows the refusal.
- [x] Deleting a folder moves what it holds up a level, as `removeFolder` does, and the control says so before it acts. Deleting an article goes through the inspector's existing remove action, which reports what else went; its prose document is kept.
- [x] Every action goes through `bible.execute` with the commands `worldcrafter-htym` landed; a failed write is shown and leaves the tree as stored.
- [x] An app test in a fresh non-demo world: the starter folders show, a place is created in Places, a folder is created inside Places, the place is moved into it and renamed, and after a reload the tree is the same. `cd app && bun run check` passes.

## Lead notes

- Do not push to origin and do not deploy. After `atelier merge`, leave `master` unpushed: skip the `git push origin master` that `AGENTS.md` describes. The mission's Authority withholds pushes until Sumeet gives a go-ahead.
- Follow `DESIGN.md` (Sidebar, "World") for the tree's rows and its `+ Folder` / `+ Article` actions, inside the rail's current World tab. Do not build the stacked Story and World sections here; that is `worldcrafter-vv7s`.

## Scope

In: `app/src/app/rail.tsx`, a tree component beside it, `app/src/app/styles.css`, and tests. Out: the Article sheet (`worldcrafter-v21q`), the stacked sidebar (`worldcrafter-vv7s`), agent tools (`worldcrafter-9tvf`).

## Report

The rail's World tab now shows the World Wiki tree instead of the legacy entry list, and a writer can add, rename, move and delete folders and articles from it. The work is in `app/src/app/wiki-tree.tsx`, wired in by `app/src/app/rail.tsx`, with styles in `app/src/app/styles.css` and tests in `app/src/app/wiki-tree.app.test.tsx`.

- **Tree.** It is rendered from `wikiTree(story)` over `bible.state`. Folders with contents fold with a chevron (`aria-expanded`). An empty folder is a plain row with no chevron and no "empty" line. Articles link to `/world?at=<ref>` and carry `aria-current` when that record is open. `WorldEntries` is gone. The rail no longer reads `worldIndex`: the Manuscript panel's "Not in the manuscript" list now leaves out documents a Wiki article links (`documentId` on actors, objects and entities) instead of documents with a legacy entry.
- **Adding.** `+ Folder` and `+ Article` open an inline form. Clicking a folder's name selects it (`aria-pressed`, clicked again to deselect), and the form's "in" select starts on the selected folder. With no folder selected, `+ Folder` starts on "Top level" and `+ Article` on "Its kind's folder". "Its kind's folder" leaves `folderId` out of the command, so `addActor`/`addObject`/`addEntity` file it with `defaultFolder`. A new article opens at `/world?at=<ref>`. IDs come from `nanoid(10)`.
- **Rename, move, delete.** Every row has Rename, Move and Delete text buttons. They are always in the tab order and visible on hover or focus-within. An article is renamed with `updateActor`/`updateObject`/`updateEntity`, which change the record's name (§5). Folders are renamed with `renameFolder`. Move offers every folder plus "Top level" and runs `moveFolder` or `fileArticle`. The command decides what is legal, so moving a folder into itself or into a folder inside it shows its refusal. Deleting a folder first shows a confirmation saying where its contents go (into the named parent, or to the top level), then runs `removeFolder`.
- **Writes.** Every action runs through `bible.execute`, except deleting an article (see the premise note below). Nothing changes on screen before the write lands, because the tree re-renders from the bible's refresh. A storage failure or refusal shows as an alert above the tree.

**Premise note on deleting an article.** The item says to use "the inspector's existing remove action". The inspector has no remove action today: `RecordEdits` and `RecordActions` offer none. What does exist is the inspector's direct-edit path, `bible.edit` (`runStoryCommand`), whose report carries `alsoRemoved`. Deleting an article therefore runs `removeActor`/`removeObject`/`removeEntity` through `bible.edit`, after a confirmation that says the prose document is kept, and shows "Also removed: …" from that report. This is the same command and the same report an inspector button would use. The record sheet itself still has no Delete button.

**Tests** (`app/src/app/wiki-tree.app.test.tsx`, a fresh non-demo world):
- The starter folders show. A place made with no folder chosen lands in Places and opens. A folder made with Places selected goes inside Places. The place moves into it and is renamed. Moving Places into its own child shows the refusal. After a reload the tree is the same.
- Deleting a folder shows the confirmation text and moves its child folder to the top level.
- Deleting an article with a linked document removes the record and keeps the document.
- A failed storage write shows the error and leaves the tree as it was.

`cd app && bun run check` passes: 1889 tests, 0 failures. The new tests print no act() warnings. The warnings that remain come from `generate.app.test.tsx` and appear on master too (`worldcrafter-d93c`).

**Not done, or left for later:**
- Fold state is component state. It resets when the rail switches tabs and is not yet stored per world. DESIGN.md asks for per-world fold state as part of the stacked sidebar (`worldcrafter-vv7s`).
- Arrow-key tree navigation and each folder row's own "+" are not built. Every action is reachable with Tab, and `+ Folder`/`+ Article` with a selected folder cover the per-folder "+".
- I did not look at the tree in a browser. Layout has only been checked through the DOM in tests.
- Behaviour change: a document with a legacy entry that never became an article (a `scene`-kind entry with no bible scene, or an entry of unknown kind) now shows under "Not in the manuscript". Before, it was hidden.

### Responses

- 1-dx5f.1: fixed in 760c9015dc636a97c088cf839ceb661274b681fb

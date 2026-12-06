---
schema: atelier.item
schema_version: 3
id: worldcrafter-v21q
title: Build Wiki Article sheet with Plate prose, structured Infobox, and bidirectional Manuscript backlinks
status: building
mission: worldcrafter-ux8o
labels:
- ui
- wiki
priority: high
blocked_by:
- worldcrafter-htym
- worldcrafter-xwae
- worldcrafter-6xqh
implementers:
- thread:delegated-task:command%3Amcp%3Abf82e0b1-fa72-42a6-8833-0abcddcc28b3%3Adelegate-task%3A6b1bff0a-4604-4f9d-a8a6-95c4e9f59e1a
ready: null
trivial: null
caused_by: null
created_at: 2026-12-06T06:47:21.406785199Z
---

## Goal

Render any World entity as a Wikipedia-style Article sheet in the current workspace shell: freeform Plate prose (its document created and linked on demand), a compact structured Infobox of its diegetic facets with direct edits through `app/src/story/commands.ts`, and clickable scene-level **"In the Manuscript"** backlinks. Wire the reverse jump from Manuscript apparatus to the article.

The World rail's folder tree and its create, rename, move and delete actions were split out to `worldcrafter-okua` by the lead on 2026-12-06. This item does not wait on it: an article opens from its existing route (`/world?at=<ref>`).

Owed to the Outcome: a writer can write an article for any World entity, see and edit what the bible holds about it, and jump both ways between the article and the scenes that touch it.

## Done when

- [ ] Opening an actor, object or entity shows the Article sheet in place of the plain record sheet: its name as the title, its prose, its Infobox and its backlinks. The title field renames the record through its command, using the per-document rename state from `worldcrafter-6xqh`.
- [ ] The article's prose is an editable Plate document. When the record has no `documentId`, the document is created and linked the first time the writer writes, in one storage batch with `setArticleDocument` (as `addSceneWithDocument` does for a scene), and a failed write leaves neither. Viewing an article creates nothing. The prose survives a reload, and the same article open in two panes follows the split shell's one-editor rule.
- [ ] A compact Infobox shows the record's structured facets where its kind has them (`Drives`, `Memberships`, `Knowledge`, atomic `Fact`s, `Events`, `Counts`), with direct edits through `app/src/story/commands.ts`, reusing the inspector's existing edit controls.
- [ ] **In the Manuscript** lists the scenes `entityBacklinks(story, ref)` returns, in telling order with their link kinds, and each opens its scene. The facts, events, drives and open questions it returns link to their records.
- [ ] A reference to an entity or an atomic `Fact` in Manuscript apparatus (a gloss note, a margin reference) opens its Article sheet or record.
- [ ] A World link resolves its ref through `resolveRef` before opening, so a link to a folded record opens the surviving article.
- [ ] `RecordActions` in `app/src/app/inspector.tsx` no longer finds an actor's article by matching a legacy entry's title; it uses the record's `documentId`.
- [ ] App tests cover a fresh non-demo world: open a place, write prose, reload, edit a fact in the Infobox, and follow a backlink to its scene and a reference back. `cd app && bun run check` passes.

## Lead notes

- An article's name is its entity's `name`, stored once: follow `.atelier/missions/worldcrafter-ux8o/architecture.md` §5. Do not store a second copy in the document's title and sync the two.
- Do not push to origin and do not deploy. After `atelier merge`, leave `master` unpushed: skip the `git push origin master` that `AGENTS.md` describes. The mission's Authority withholds pushes until Sumeet gives a go-ahead.
- The folded-record link is `worldcrafter-htym` review finding `3-wpul.4`: today `ScopeLine` in `app/src/app/topics.tsx` links the original ref, and `RecordSheet` shows "Removed record".
- Reuse the per-document rename state from `worldcrafter-6xqh` for an article's title field; do not keep a draft or a rename's outcome in the field component.

## Scope

In: the Article sheet (`app/src/app/inspector.tsx` or a component beside it), the Infobox, on-demand article documents, backlink navigation, and tests. Out: the World rail's folder tree (`worldcrafter-okua`), the IDE split-pane shell and stacked sidebar (`worldcrafter-ejbb`), paragraph-level prose mention scanning (`worldcrafter-eh1z`).

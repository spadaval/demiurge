---
schema: atelier.item
schema_version: 3
id: worldcrafter-6xqh
title: A scene's title draft survives moving the editor between panes, and the read-only copy shows the scene's name
status: building
mission: worldcrafter-ux8o
labels:
- enabler
- ui
- workspace
priority: high
blocked_by: []
implementers:
- thread:delegated-task:command%3Amcp%3A476d4498-9042-45e7-9162-0fe269ee893a%3Adelegate-task%3Aa387b1d5-f8b7-4f55-9843-e685833ba777
ready: null
trivial: null
caused_by: worldcrafter-xwae
created_at: 2026-12-06T18:16:20.264458158Z
---

## Goal

`worldcrafter-xwae` (a scene's name stored once, in `Scene.title`) and `worldcrafter-of0g` (split panes) were each reviewed alone and conflicted in `app/src/app/pages.tsx` when they met. An independent review of that conflict resolution (merge `9416a9c`) found two defects, both confirmed by rendered tests against the real app services:

1. **Moving the editor loses a pending or failed title draft** (`pages.tsx`, `TitleField`). The draft, the retry flag and the error live in the `TitleField` component. When the editor moves to the other pane, that component unmounts and its replacement starts from the stored name. Reproduction: split an `Untitled` scene, refuse story writes, type `Lost on moving` without leaving the field, then click the other pane. Restore writes and press Enter in the new field: field and scene are still `Untitled`, with no error. Moving after a failure is already shown also loses the rejected title and its error. With a slow successful write, the field shows the old name until the write lands.
2. **The read-only copy shows the document's stored title** (`pages.tsx`, `DocumentMirror`). It reads `session.title`, which no longer follows `Scene.title`. Reproduction: split a new scene and rename it to `The storm`. The field and both tab labels update; the mirror's heading and accessible label stay `Untitled`.

The reviewer's reproduction tests are beside this item in `repro.test.tsx.txt`.

The cause of the first is where the state lives: a rename's draft and outcome belong to the document, not to one mounted field. `worldcrafter-v21q` will give Wiki articles the same title field, so this lands first.

## Done when

- [ ] A linked scene's title draft, its pending rename, a failed rename and its error are kept per document outside the `TitleField` component, so they survive the editor moving between panes: after the reproduction above, the new field shows `Lost on moving`, shows the failure, and Enter retries it.
- [ ] `DocumentMirror` shows a linked scene's name from its record, by the same resolution the title field and tab labels use, in its heading and its accessible label. A loose document still shows its own title.
- [ ] The behaviours `worldcrafter-xwae`'s reviews established still hold, each with its test: every rename goes through the story queue; newer typing survives an earlier rename landing; renaming back to the current name while a rename is queued is not dropped; a failed rename can be retried unchanged; leaving the field and unmounting it submit once.
- [ ] Rendered tests cover both reproductions in a two-pane split; `cd app && bun run check` passes.

## Lead notes

- Do not push to origin and do not deploy. After `atelier merge`, leave `master` unpushed: skip the `git push origin master` that `AGENTS.md` describes. The mission's Authority withholds pushes until Sumeet gives a go-ahead.
- The contract for names is `.atelier/missions/worldcrafter-ux8o/architecture.md` §5. Shape the per-document rename state so an entity's article can use it too (`worldcrafter-v21q`).

## Scope

In: `app/src/app/pages.tsx`, `app/src/app/manuscript.ts` (or a small store beside it), and tests. Out: Wiki article title fields (`worldcrafter-v21q`), and naming a draft left by a removed scene (`worldcrafter-mxoa`).

---
schema: atelier.item
schema_version: 3
id: worldcrafter-6xqh
title: A scene's title draft survives moving the editor between panes, and the read-only copy shows the scene's name
status: in_review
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

- [x] A linked scene's title draft, its pending rename, a failed rename and its error are kept per document outside the `TitleField` component, so they survive the editor moving between panes: after the reproduction above, the new field shows `Lost on moving`, shows the failure, and Enter retries it.
- [x] `DocumentMirror` shows a linked scene's name from its record, by the same resolution the title field and tab labels use, in its heading and its accessible label. A loose document still shows its own title.
- [x] The behaviours `worldcrafter-xwae`'s reviews established still hold, each with its test: every rename goes through the story queue; newer typing survives an earlier rename landing; renaming back to the current name while a rename is queued is not dropped; a failed rename can be retried unchanged; leaving the field and unmounting it submit once.
- [x] Rendered tests cover both reproductions in a two-pane split; `cd app && bun run check` passes.

## Lead notes

- Do not push to origin and do not deploy. After `atelier merge`, leave `master` unpushed: skip the `git push origin master` that `AGENTS.md` describes. The mission's Authority withholds pushes until Sumeet gives a go-ahead.
- The contract for names is `.atelier/missions/worldcrafter-ux8o/architecture.md` §5. Shape the per-document rename state so an entity's article can use it too (`worldcrafter-v21q`).

## Scope

In: `app/src/app/pages.tsx`, `app/src/app/manuscript.ts` (or a small store beside it), and tests. Out: Wiki article title fields (`worldcrafter-v21q`), and naming a draft left by a removed scene (`worldcrafter-mxoa`).

## Report

A title draft now belongs to the document, not to the mounted field, so moving the editor between panes keeps it, and the read-only mirror shows a scene by its name.

- `app/src/app/title-drafts.ts` (new): `createTitleDrafts()` keeps one `TitleDraft` per key (a document ID): the typed text, whether there is something to send, which commit is the latest, and the last refusal (`CommandError`). `commit(rename)` takes the rename at commit time, so a Wiki article's field (`worldcrafter-v21q`) can use the same store with `updateActor` and the like. It is in `AppServices` as `titleDrafts`.
- `pages.tsx`, `TitleField`: shows `draft.text ?? name`, sends commits through `draft.commit(...)`, and still commits on blur, Enter and unmount. A second commit with nothing new does nothing, so leaving and then unmounting renames once. A refused name stays with its problem and the next commit sends it unchanged. Typing after a commit stays shown when that commit lands; only the latest commit clears the draft or shows a problem.
- `manuscript.rename` now resolves with `Renamed`: whether the views have read the bible back since the save (`seen`), and the bible state they showed then (`reading`). For a scene it waits on `bible.refresh()`, which waits for a read that starts after the write, and `seen` is whether that read worked (`bible.error`). A seen save clears the draft at once, so the field shows the stored name, whatever it is: the saved one, or a later one queued behind it, even the old name. An unseen save (the read failed) keeps the draft until `TitleField` observes a new bible state object, so a failed read, which keeps the old story, never clears it. Round 1 trusted a refresh that can fail; round 2 compared names and stuck when a later rename restored the old name. A scene rename costs one more story read when the watched-write refresh is already running.
- `names.ts`: `useSessionName(session)` resolves the scene's title from the bible, else the session's own title. `TitleField` and `DocumentMirror` both use it; the mirror's heading and `aria-label` follow a rename.

Tests: `manuscript.app.test.tsx` gains six two-pane tests: the mirror shows the scene's name (and a loose document's own title); the `Lost on moving` reproduction (the moved field shows the text and the failure, and Enter saves it); a refusal already shown survives a move and blur retries it; a queued rename's text shows in the moved field until it lands; blur then move renames once; newer typing in the moved field survives an earlier rename landing. The first four fail against the previous `pages.tsx`. The existing single-pane tests for the story queue, renaming back while queued, retrying unchanged and overlapping renames still pass unchanged. A seventh, for round 1's finding, saves a rename and then fails every story read, in one pane and after moving the editor: the field keeps `Saved title` with no problem shown, and once reads work it follows the bible, including a later rename to `Landfall`; it fails against the round-1 code. Two more, for round 2's finding: a rename that lands after another writer queued the old name leaves the field on `Untitled` (in one pane and after a move), and a title kept through a failed read gives way when reads recover to the earlier name; both fail against the round-2 code. `title-drafts.test.ts` covers the store alone, including when a saved draft gives way. `bun run check` passes (1849 tests); the one act() warning it prints comes from the generate tests (`worldcrafter-d93c`).

Drafts are never removed from the map; each is a short string per document opened this session.

### Responses

- 1-33st.1: fixed in c02a91043c110b3002fa07aa1d048340a4e323c9
- 2-pqgo.2: fixed in d2fa6745ed3474caae2d5c85fd2c6c93655ff9da

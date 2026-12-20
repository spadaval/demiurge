---
schema: atelier.review
schema_version: 3
round: 1
commit: 546b5d48f3af0c719bf106d8d5f69ace4dcced4b
reviewers:
- thread:delegated-task:command%3Amcp%3A38ab21ea-325e-404d-93cf-3df792442ee4%3Adelegate-task%3Ae983df0b-55d6-403b-835c-379d68028442
model: grok-4.6
verdict: changes
created_at: 2026-12-20T05:07:41.802Z
---

## Summary

Complexity: high. The plan adds a device-local world registry, guarded multi-world lifecycle, durable book and chapter records, planned-scene manuscript behavior, optional metadata, Scratchpad ownership, and recoverable Trash, each a contract later missions must keep.

Value: high. The 19 December 2026 ask and the settled Mission 1 in `docs/shaping/demiurge-ia-authoring-rework.md` both need a second world and a book the writer can outline before any prose exists, while keeping the current IndexedDB world.

Risk of merging it: high. Registry adoption, reopen-creates-empty, checkout bound to the wrong world, migration of telling order, and trash that still hard-deletes can silently lose or mix writing.

I reviewed the plan at `546b5d48f3af`: `mission.md`, `decisions.md`, and the eight items. I checked those claims against `app/src/app/main.tsx`, `history-session.ts`, `services.ts`, `manuscript.ts`, `import-mode.tsx`, `app/src/storage/indexeddb.ts`, `app/src/storage/types.ts`, `app/src/workspace/connection.ts`, `writer-lock.ts`, `app/src/story/story.ts`, `store.ts`, `commands.ts`, `app/src/context/gather.ts`, `app/src/sync/protocol.ts`, `PRODUCT.md`, `AGENTS.md`, `docs/rebuild/history.md`, the shaping brief, and related items `worldcrafter-58ir`, `54d6`, `a8v5`, `ao75`, `zvj0`, `4uym`, `zqqn`, and `m0mw`. I did not run `bun run check` or a browser, and I did not read `.atelier/missions/worldcrafter-o2wm/reviews/1-800y.md` before writing this assessment. I opened that file after the findings below and before the verdict; it did not add or remove a finding.

The Outcome is worth this size. Registry-outside-Story, migrate-from-full-`Story.scenes`, import-as-new-world, Scratchpad as an owned Plate document, and trash-as-a-mark are the right forks. Two gaps would let an implementer pass every current Done-when line and still miss empty-chapter outline and undoable removal.

## Finding 1: Important: Empty chapters have no stored place until they contain scenes
Recommendation: fix now

The Outcome and the third success criterion require outlining three empty chapters. `decisions.md` says to store sibling placement for empty containers relative to their neighbors, and that only `Story.scenes` supplies telling order.

`worldcrafter-rlne` is the item that introduces durable books and chapters. Its Done-when lines cover migrating legacy scene runs (empty titles, unnamed, repeated, unassigned, planned scenes) and atomic moves. A legacy run is made of scenes. A chapter with zero members is not a run, so those tests can pass without persisting an empty container.

Today `manuscriptView` in `app/src/app/manuscript.ts:263-277` drops scenes with no `documentId` and then groups the rest, so a book or chapter exists in the UI only as a run of scenes with prose. `Scene.book` / `Scene.chapter` in `app/src/story/story.ts:261-268` are optional strings on those scenes. There is nowhere to hang a chapter that has no members.

`worldcrafter-1p7u` then asks for three empty chapters, moves, and repeated titles. If `rlne` does not already round-trip an empty book and an empty chapter with stable sibling placement, `1p7u` has to invent that storage in a UI item, and "only `Story.scenes` supplies telling order" has no rule for where those chapters sit.

Give `rlne` a Done-when line that an empty book and an empty chapter persist with no member scenes, keep a stable order among siblings, survive JSON, checkout and a second load, and appear in the same relative place after a neighboring scene run is migrated. Say in one sentence how that placement relates to `Story.scenes` so a move of empty containers and a move of scenes stay one command, as `decisions.md` already requires.

## Finding 2: Important: Writer-facing delete can stay a hard remove beside new trash commands
Recommendation: fix now

The Outcome lets the writer undo removal without losing references. `worldcrafter-oyj1` adds trash and restore commands and checks that trashed records stay out of drafts, manuscript selection, context, generation and agent tools.

`removeScene` and `removeEntity` in `app/src/story/commands.ts:925-947` and `1523-1532` still drop the record and run `withoutRefs`, which strips the graph links restore would need. Agent tools, the CLI, and whatever the UI already calls for delete use those commands.

An implementer can add `trash*` / `restore*` , tick both Done-when lines, and leave the existing remove path in place. In normal use the writer still deletes a scene or article and cannot get the references back.

State on `oyj1` that writer-facing removal in the app, CLI, and agent tools goes through trash (existing `remove*` commands become recoverable, or those call sites switch), and that a test of today's delete path restores prose and references. Keep irreversible purge out, as the item already does.

## Finding 3: Useful: Later slices wait on work they do not need
Recommendation: defer

Mission Scope groups 1B (worlds and import), 1C (containers and manuscript), and 1D (metadata, Scratchpad, Trash). The items are a single chain: `ebkm` blocks `rlne`, `1p7u` blocks `uqj7`, `uqj7` blocks `vuq8`.

Book and chapter records do not need import preview. Optional metadata needs `rlne`'s book records, not the manuscript UI. Scratchpad ownership is a document-plus-owner write like `addArticleDocument` in `app/src/story/store.ts:601`, independent of craft fields. The chain delays 1C until 1B's import lands, and delays Trash until metadata and Scratchpad UI-adjacent work lands.

Keep `lelf` on `wjxy`, `ebkm` on `lelf`, `1p7u` on `rlne`, and `oyj1` on `vuq8` (loose-document ownership). Point `rlne` at `wjxy`. Point `uqj7` at `rlne`. Point `vuq8` at `wjxy` or `rlne` only if it shares the story-record schema work.

## Finding 4: Useful: Fold-key bug worldcrafter-4uym can be "fixed" on title strings while 1p7u introduces durable IDs
Recommendation: defer

`worldcrafter-1p7u` asks to verify independent folds against `worldcrafter-4uym`, including old saved keys. `4uym` is startable now and keys folds by title in `app/src/app/rail.tsx`. Durable book and chapter IDs are the stable fold key. If `4uym` lands a position-or-title workaround first, `1p7u` has to migrate those keys again.

Block `4uym` on `1p7u` (or fold its Done-when lines into `1p7u` and close it from there). The numbering overlap with `worldcrafter-zqqn` can stay a recorded overlap, as `1p7u` already allows.

## Finding 5: Useful: A cached older tab will refuse a bible that gained book, chapter, trash or Scratchpad kinds
Recommendation: defer

`storyFromRecords` in `app/src/story/store.ts:241-244` returns `invalid_story` for any unknown record kind. New book, chapter, trash-mark, or Scratchpad-owner kinds saved on this build make a tab still running the previous service worker unable to load the story at all.

`PRODUCT.md` already allows breaking changes with a schema version and a backup. `wjxy` already pins compatibility forward from old files. Record on `rlne` or `wjxy` whether an old tab must fail visibly (forced reload is enough) or skip unknown kinds, and add that case to the compatibility suite. Live cross-device sync stays out of proof, as the success criteria already say.

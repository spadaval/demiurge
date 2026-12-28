---
schema: atelier.review
schema_version: 3
round: 2
commit: e2c51370a5e451a3a4a005415a5bcbe87a635a90
reviewers:
- thread:delegated-task:command%3Amcp%3A41bba6fc-9e5b-4961-ac46-ed13aee4cbc3%3Adelegate-task%3A6cd4c36b-37f4-4251-9f0d-845be0229b2b
model: gemini-4-neon
verdict: changes
created_at: 2026-12-28T10:06:44.065Z
---

## Summary

Reviewed commit `b74b3f75` and its interaction with the rest of `worldcrafter-10u4`, focusing on `movedTo`, `applyAnchorsEdit`, `watchBeats`/`refreshBeats`, `withoutLostBeats`, `beatsBack`, `editProse`, world-file export/import, relinked multi-device sync, and untouched-world byte compatibility.

**What holds:**
- `proposal-plan.ts` (`1-g1k0.2`), unreadable-beat retention (`1-g1k0.3`), `withoutRefs` on editor beat deletion (`1-g1k0.4`), and `editProse` preserving `beats: []`, anchors, and `movedTo` all hold.
- Untouched worlds remain byte-for-byte identical to `d2b622d0` (`app/src/story/spec-fields.test.ts` passes unchanged).
- `saveBeats` restores `movedTo` from stored annotations when an open editor saves a copy without it, and `withRows` normalizes `data:movedTo` across legacy and migrated sync states.
- Two devices moving the same scene's beats while apart and relinking to different documents converge without losing edits or resurrecting deletions; three devices splitting one document's legacy beats across two scenes with an offline old-build edit converge across all 6 sync orders.
- World-file export and import round-trip `beat` records, `Scene.beats`, `movedTo`, and legacy annotations without writing on read.

**Checked:**
- Read all 27 files changed in `b74b3f75` plus `app/src/agent/prose-tools.ts`, `app/src/storage/change-log.ts`, `app/src/storage/world-file.ts`, `app/src/storage/history-file.ts`, `app/src/sync/combine/merge.ts`, `app/src/sync/combine/loads.ts`, and `app/scripts/sync-builds-trial.ts`.
- Ran `bun run types`, `bun run lint`, and `bun run build` in `app/` (all passed).
- Ran targeted test suites (`story/beats-links.test.ts`, `story/beats.test.ts`, `story/spec-fields.test.ts`, `app/scene-beats.test.ts`, `undo/beats.test.ts`, `sync/combine/beats.test.ts`, `agent/proposals.test.ts`, `agent/prose-tools.test.ts`, `storage/world-file.test.ts`, `generate/regenerate.test.ts`): 549 passed, 1 expected memory-worldline skip, 0 failed.
- Ran `bun scripts/trial-sweep.ts moved 1 1000 14 links processes=1`: 0 failed in 7 s.
- Ran custom adversarial probes against real storage, `Workspace`, `PassagesController`, `editProse`, `undoChange`, `putBack`, `restoreMoment`, and `ModelServer`/`ModelDevice` covering pre-move restore after annotation removal, loose-document beats after a zero-beat scene relink, stale open-editor saves during generation, old-build `movedTo` stripping, `putBack` on missing-beat anchors, and 2- and 3-device relink races.

**Could not check:** Did not re-run the full 6,704-test suite, headless Chrome UI trials (`check:undo`, `check:history`, `check:arrows`, `check:regenerate`), or the cross-build Chrome trial against `d2b622d0` on this shared low-memory host.

## Finding 1: Important: Restoring a paragraph from History drops its beat anchor after the empty annotation was removed
Recommendation: fix now
Was: 1-g1k0.1
Response: fixed in b74b3f75ef4cff99ba2b9146483c64cb242c6f76
Now: kept

The fix in `app/src/undo/undo.ts:1921-1948` (`beatsBack`) only works when `then` is a post-move moment whose `beats` part is already `[]`. Its `isOutline` predicate drops `"beats"` whenever `value.length > 0`.

Reproduced with no manual annotation deletion:
1. `C1` (pre-move) adds paragraph `a` and creates `passage-beats:s` with legacy beat `x` (`beats: [x]`, `anchors: { a: "x", b: null }`).
2. `C2` (post-move) edits beat `x`, moving it to `storyRecords` (`beat/s/x`, `scene/s.beats = ["x"]`, `passage-beats:s` emptied with `movedTo: "s"`).
3. `undoChange(storage, "c1")` keeps `beat/s/x` (`reason: "changed"`), removes paragraph `a`, and deletes `passage-beats:s`.
4. `restoreMoment(storage, { document: "s", entry, block: "a" })` and whole-document `restoreMoment(storage, { document: "s", entry })` both fail with `{ kind: "refused", reason: "unreadable" }`.

Because `then.get("beats")` is `["x"]`, `isOutline` omits `"beats"` from the rebuilt `PartMap`. `joinRecord` (`app/src/storage/change-log.ts:608`) then sees `!parts.has("beats")` and outputs an `AnnotationRecord` with no `data` field, which fails `parseBeatsRecord` in `readable()`. History refuses to restore the paragraph or the document to any pre-move moment while the empty annotation is absent and a beat from that moment is still live.

Fix: in `beatsBack`, keep `field:` and `data:` parts in `isOutline` and always set `["beats", []]` when rebuilding from `then` (`now.size === 0`).

## Finding 2: Important: Sync steals a loose document's new beats into its former scene when that scene has no beats left
Recommendation: fix now

In `app/src/sync/combine/beats.ts:138-145`, `outlinesMoved` decides whether legacy beats in an annotation whose `agreed` state already has `data:movedTo` are from a restored pre-move world:

```ts
const isOlder =
  !agreed?.get(annotation)?.parts.has(OWNER) ||
  worlds.some(
    (world, at) =>
      !links[at]?.withBeats.has(scene) &&
      !world.get(annotation)?.deleted &&
      beatsIn(world.get(annotation)?.parts).length > 0,
  );
```

This misclassifies a brand-new beat added to a loose document after its former scene deleted all its beats and relinked away.

Reproduced with two devices:
1. Scene `s` (linked to document `s`) starts with legacy beat `x`.
2. Device A deletes `x` (leaving `passage-beats:s` with `beats: [], movedTo: "s"` and `scene/s` with no `beat/` rows and no `Scene.beats`) and links `scene/s` to document `t`. Devices A and B sync.
3. Document `s` is now a loose document. Device A adds beat `n` to document `s` via `saveActiveDocumentWrites`, which stores `beats: [n]` in `passage-beats:s` and removes `movedTo`.
4. Device B makes any other change (for example adding an unrelated `Fact`), and A and B sync.

Because `scene/s` has no beats on Device A (`!links[at].withBeats.has("s")` is `true`) and `passage-beats:s` has `beat:n`, `isOlder` evaluates to `true`. `beatsAsRecords` moves `n` out of `passage-beats:s` into `beat/s/n` on `scene/s` (document `t`) and resets `passage-beats:s` to `beats: [], movedTo: "s"`. Document `s` loses beat `n` (`[]`) and scene `s` on `t` gains `["n"]`.

Fix: in the `worlds.some(...)` check of `isOlder`, also require that `scene` is linked to `annotation`'s document in that state (`sceneOfBeats(links[at], annotation.slice(PREFIX.length))?.id === scene`), which holds for a world restored to before the move and is false for a loose document the scene has left.

## Finding 3: Useful: Stale open-editor saves during generation can write an anchor to a deleted beat or misfile a beat edit after a relink
Recommendation: defer

Two narrow edge cases remain in `saveBeats` (`app/src/story/store.ts:1781-1836`) while `refreshBeats` is deferred (for example while text is generating in the open document):
1. When `changesBeats(edit)` is `false` (anchor-only save such as `anchorBlocks` or splitting a paragraph), `saveBeats` takes line 1822 and calls `held(stored, oldIn(stored))` with default `isGone = () => false`. Reproduced: after `removeBeat(s, "y")` runs during generation, `beats.anchorBlocks(["d"], "y")` writes `anchors.d = "y"` (a deleted beat) into storage. Similarly, if `stored` is `undefined`, `held` skips `applyAnchorsEdit` and writes `base.data.anchors` unchecked.
2. If during generation a command both moves `s`'s beats and relinks `scene/s` to `t`, and the writer edits a beat in `s`'s still-open outline before generation finishes, `saveBeats` sees `sceneOfBeats(story, "s") === undefined`, writes the edited beat into `passage-beats:s` as a loose-document beat, and strips `movedTo: "s"`.

Neither loses prose or requires blocking this prototype, since both require a concurrent beat removal or scene relink during active generation paired with an outline edit before generation finishes.

## Finding 4: Useful: `putBack` allows re-anchoring a paragraph to a deleted beat after `withoutLostBeats` held it back
Recommendation: defer

When `undoChange` holds back an `anchor:<block>` with `reason: "missing"` because its target beat is deleted (`app/src/undo/undo.ts:699-732`), `canPutBack(stay, current)` (`app/src/undo/undo.ts:1572`) still returns `true`, and `putBack` (`app/src/undo/undo.ts:1694-1730`) succeeds and writes the paragraph back onto the deleted beat ID. `putBack` checks `missingIn(next, text)` for branches but does not check `beatsAt(documentId, world.story.values(), next)` for beat anchors.

Reproduced against `undoChange` + `canPutBack` + `putBack`. Marked deferred because it only happens when the user explicitly chooses Put back on a stay already labeled "it needs something that is gone", and leaves a dangling anchor without losing text or beats.

## Finding 5: Useful: Undoing a pre-move beat edit does nothing after relinking if the empty annotation was already deleted
Recommendation: defer

`withBeatRows` (`app/src/undo/beats.ts:138-158`) finds which scene owns a pre-move annotation change from `keepers` (the current stored annotation's `movedTo`) or the `entries` of the change being undone. Reproduced naturally: if `old1` created `passage-beats:s` with legacy `[x, y]`, `old2` renamed `y`, `move` edited `x` (setting `movedTo: "s"`), `relink` linked `scene/s` to `t`, and `undoChange("old1")` deleted `passage-beats:s` (leaving `beat/s/x` and `beat/s/y` as `changed`), then a subsequent `undoChange("old2")` returns `outcome: "nothing"` because `passage-beats:s` is gone and `scene/s` is no longer linked to `s`.

Marked deferred because it requires undoing a pre-move edit after both relinking and deleting the original annotation, and it fails safe (`outcome: "nothing"`) without corrupting or resurrecting beats.

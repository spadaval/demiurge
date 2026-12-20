---
schema: atelier.review
schema_version: 3
round: 1
commit: a37b32310bc13ff6b6b68a547690f1801c008160
reviewers:
- thread:delegated-task:command%3Amcp%3A38ab21ea-325e-404d-93cf-3df792442ee4%3Adelegate-task%3A41dc58da-756f-4f01-9d4c-7e9a40bd0cfa
model: null
verdict: changes
created_at: 2026-12-20T11:06:08.634Z
---

## Summary

- **Complexity:** high — introduces a persistent Trash marker record (`storyRecords["trash"]`), a read-only `activeStory` projection contract that every read path must honor, writer-queue removal guards with tab rollback, and request-validity binding across generation.
- **Value:** high — directly required by the outcome so writers can undo scene, article and loose-document removals without destroying graph references, prose, or unrelated edits.
- **Risk of merging it:** high — gaps in the canonical-versus-active contract silently leak trashed records into UI/Talk/layers, block valid container moves, drop late-synced trashed disclosure, or wipe canonical links on unrelated edits.

The overall architecture (canonical storage + independent `trash` record + `activeStory` read projection + serialized loose-document ownership validation + request `trashState` invalidation) is well matched to the outcome and scope; no Shrink or Reject is warranted. However, targeted reproduction turned up concrete holes in the active projection, container move mapping, late-sync disclosure, command guards, scene-link edits, and batch rollback that should be fixed before landing.

### What was checked and how

- **Full validation suite:** Ran `bun run check` in `app/` (`tsc --noEmit`, `biome check` across 356 files, and `bun test`: 2,397 pass, 0 fail across 126 files) and `atelier check` in the repo root (all records and descriptors validate).
- **Diff and contract audit:** Reviewed `git diff master...a37b32310bc13ff6b6b68a547690f1801c008160` across all 51 files, plus every caller of `loadStory`, `bible.state`, `removeScene`/`removeActor`/`removeObject`/`removeEntity`, `withoutRefs`, and `workspace.documents`.
- **Verified working paths:**
  - Wiki Delete (`wiki-tree.tsx`), CLI `remove-scene`/`remove-actor`/`remove-object` (`scripts/story.ts`), and agent `removeScene`/`removeActor`/`removeObject`/`removeEntity` (`story/tools.ts`) all route through Trash without calling `withoutRefs` or deleting owned documents; original IDs are reserved by `fresh`; `activeStory` projections are refused by `applyStoryCommands` and `storyToRecords`/`saveStory`.
  - Drafts (`rail.tsx`), Wiki tree (`wiki-tree.tsx`), manuscript view (`manuscript.ts`), queries (`queries.ts`), `buildContextPacket` (`agent/context.ts`), `runBookkeeping` (`agent/bookkeeping.ts`), `gatherBibleContext` (`context/gather.ts`), and JSON backup export/import + Git history round-trip preserve canonical records and Trash markers while hiding removed records from active queries and Drafts.
  - Workspace document opens, delayed opens, cached opens, and held-session saves (`workspace.ts`, `document-session.ts`, `store.ts`) recheck `assertActiveDocument` in the serialized writer queue; single-command app removal (`services.ts`) flushes `articleDrafts` and open sessions, refuses failed flush/close, and reopens closed tabs on failed removal write.
  - Legacy Watcher context after backup import and malformed bibles refuse fallback (`gather.ts`, `wiki.ts`); assembled, revised, regenerated, and `tryText` generation requests (`requests.ts`, `generator.ts`, `app/generation.ts`) persist and validate `trashState` before sending.
- **Not checked:** Browser rendering / phone-width visual layout (no dev server or browser started), matching the report's stated limits.
- **Targeted reproductions:** Ran Bun reproduction scripts against `app/src` to verify each finding below.

## Finding 1: Critical: Active read contract misses Gloss/Layers, Sources, Talk scopes, and stale tab chrome

Recommendation: fix now

**Done when lines:**
- "Verify removed records stay out of drafts, active manuscript selection, context, generation and agent tools."
- "Test activeStory across queries, agent reads, disclosure and continuity."
- Design contract (`DESIGN.md`): "Removed article routes show removed material as unavailable…"

Several active read paths read the canonical `story` (from `bible.state` or `loadStory`) without projecting `activeStory(story)`:

1. **Gloss/Layers (`app/src/layers/bible.ts:99-134`, called from `gloss.tsx:112`, `shell.tsx:1141`, `anchored-talk.tsx:130,198`):** `bibleScene` looks up scenes and computes positions/notes on canonical `story.scenes`.
   - Reproduced on Lighthouse: after `removeObject("lamp")` and `removeActor("mara")`, `bibleScene(story, arrivalDoc)` still emits `"Planted: lamp · pays off in “Confession”."` (5 notes vs 4 on `activeStory`). After `removeScene("arrival")`, `bibleScene(story, stormDoc)` reports `position: 2` instead of `1` (shifting `sinceNotes`/`plantNotes`/`ironyNotes`/`withheldNotes`), and `bibleScene(story, arrivalDoc)` still returns `sceneId: "arrival"`.
2. **Sources apparatus (`app/src/app/sources.tsx:125,188,192,213,297`, `app/src/app/sources-model.ts:334-420,599`):** Uses canonical `bibleState.story`.
   - Reproduced on Lighthouse after trashing `actor:mara` and `scene:arrival`: `listWikiArticles` still lists trashed `actor:mara`, `listInternalSources` still lists trashed `actor:mara` and `scene:arrival`, `detectProseSuggestions` suggests linking trashed `actor:mara` when prose mentions "Mara", and `sources.tsx:297` lists trashed scenes in the article→scene picker.
3. **Talk scope validation and naming (`app/src/talk/talk.ts:612,777,905,937`, `app/src/talk/scope.ts:100-159`):** `talk.start`, `talk.raise`, `take`, and `nextTurn` pass canonical `story` to `topicScopeProblem` and `topicPrompt`, and `scopeName`/`topicScopeProblem` do not project `activeStory`.
   - Reproduced: `talk.raise({ scope: { kind: "record", ref: "actor:mara" }, ... })` succeeds on trashed Mara; `topicScopeProblem(canonical, { kind: "record", ref: "actor:mara" })` returns `undefined`; `scopeName` returns `{ kind: "Actor", name: "mara", removed: false }`.
4. **Stale routes / tab chrome (`app/src/app/shell.tsx:883,892`, `app/src/app/inspector.tsx:128-133`, `app/src/app/anchored-talk.tsx:126-141`, `app/src/agent/bookkeeping.ts:427`):**
   - `worldTabTitle` and `talkPageTitle` receive canonical `story.story` from `shell.tsx`, so an open stale World tab for trashed Mara still titles itself `"mara"` instead of `"Removed record"`.
   - `useTalkTarget` checks `refExists(story, record)` on canonical `story`, so a stale tab for trashed Mara still renders the "Talk" action button.
   - `prepareSuggestionCommand` (called from `bookkeeping.tsx:456` with canonical `currentBible.story`) checks canonical arrays/refs instead of `activeStory(story)`.

Project `activeStory(story)` inside `bibleScene`, `sources-model.ts` / `sources.tsx`, `talk/scope.ts` (and `talk.ts`), `worldTabTitle`, `talkPageTitle`, `useTalkTarget`, and `prepareSuggestionCommand`, and add regressions for each.

## Finding 2: Important: Container and scene moves fail when a neighboring book or chapter starts with a trashed scene

Recommendation: fix now

**Case:** Reordering a book, chapter, or scene to the boundary immediately before a neighboring book or chapter whose first canonical scene is in Trash (`app/src/story/trash.ts:270-301`, `canonicalMoveIndex`).

When `before = visibleRest[index]`, `canonicalMoveIndex` returns `rest.findIndex((s) => s.id === before.id)`. If one or more trashed scenes belonging to `before`'s book (or chapter) sit immediately ahead of `before` in `rest`, that index lands **inside** the neighboring book/chapter instead of before its run, so `applyContainerCommand` / `moveScene` refuses the move for splitting the container.

- Reproduced: Book `b1` has `[s1, s2]`, Book `b2` has `[s3]`, then `removeScene("s1")`. Active scenes are `[s2 (b1), s3 (b2)]`.
  - `moveBook({ id: "b2", index: 0 })` fails with `"Choose a boundary outside the neighboring book, or move the chapter into that book."`
  - `moveScene({ id: "s3", index: 0, bookId: null, chapterId: null })` fails with `"This would split the book “Book 1”."`

Adjust `canonicalMoveIndex` so a boundary before `before` steps back across leading trashed scenes in the same container run when the move is targeting outside that container (while keeping moves inside the container valid).

## Finding 3: Important: Unrelated scene-link edits either wipe canonical trashed links or fail with unknown_id

Recommendation: fix now

**Case:** Adding or removing an active actor/link on a scene that also references a trashed actor/object/entity/drive, via `<Sources />` (`app/src/app/sources.tsx`, `app/src/app/sources-model.ts:494-579`), agent tools, or CLI `--add`/`--remove` (`app/scripts/story.ts:1168,1247,1264`), while a referenced record is in Trash.

1. **Silent link loss from Scene sheet / agent tools:** `sceneOfDocument` returns the projected `activeStory` scene (without trashed `mara` in `actors`), so linking an active actor `guest` to `arrival` sends `{ type: "setSceneActors", id: "arrival", actors: ["ivo", "guest"] }`. Because `commands.ts:1190-1201` replaces `scene.actors` wholesale, restoring `mara` later yields `arrival.actors === ["ivo", "guest"]` — `mara`'s inbound scene link was destroyed by an unrelated edit. The same overwrite happens for `setSceneLinks` and `setScenePressures`.
2. **Spurious refusal from Article sheet / CLI `--add`:** `sources.tsx:297` and CLI `spec.build(a, story)` read canonical `story.scenes`, so linking `guest` to `arrival` builds `actors: ["ivo", "mara", "guest"]` and fails with `unknown_id: actor mara does not exist`.

Preserve hidden (trashed) entries in canonical `scene.actors`, `scene.pressures`, and `scene[how]` when `setSceneActors`, `setScenePressures`, and `setSceneLinks` update the active list, and make CLI list-flag builders and `sources.tsx` read from `activeStory(story)`.

## Finding 4: Important: Legacy disclosure in gatherWorldContext drops late-synced trashed documents

Recommendation: fix now

**Case:** A scene or article is moved to Trash before having a `documentId` (so the Trash marker has no `documentId`), and a later sync attaches `documentId` to the canonical owner (`app/src/context/gather.ts:145,242`, `app/src/story/trash.ts:29-48`).

`gatherWorldContext` passes `activeStory(story)` into `enrichWithStory` (`gather.ts:145`), and `enrichWithStory` computes `const excluded = trashedDocuments(story)` (`gather.ts:242`) on that already-projected story. Because `activeStory` has already stripped trashed scenes/actors/objects/entities from its arrays, `trashedDocuments(activeStory(story))` cannot inspect `records.find(r => r.id === target.id)?.documentId` and misses any late-synced document.

- Reproduced: scene `opening` removed without a `documentId`, then synced with `documentId: "late-doc"`. `trashedDocuments(canonical).has("late-doc")` is `true`, `trashedDocuments(activeStory(canonical)).has("late-doc")` is `false`, and `gatherWorldContext` leaves the fact disclosed by `"late-doc"` in `position.context.revealed` (`length: 1` instead of `0`).

Make `trashedDocuments(story)` resolve against `sources.get(story) ?? story` (and/or pass canonical `excluded` into `enrichWithStory`) so calling `trashedDocuments` on an `activeStory` projection never drops late-synced document IDs.

## Finding 5: Important: Commands allow mutating trashed scenes via setSceneChapter and mutating or deleting hidden dependent records

Recommendation: fix now

**Case:** Issuing `setSceneChapter` on a trashed scene, or issuing commands on drives/facts/versions/knowledge/memberships that are hidden because their owner actor/object/entity/scene is in Trash (`app/src/story/commands.ts:546-597,1262-1276`, `app/src/story/containers.ts:556`).

- Reproduced on Lighthouse after trashing `actor:mara` and `scene:arrival`:
  - `applyStoryCommand(story, { type: "setSceneChapter", id: "arrival", book: "B", chapter: "C" })` succeeds on trashed `arrival` and mutates canonical containers/membership.
  - `updateDrive` and `removeDrive` on Mara's hidden drive succeed (`isDrive` only checks `has(story.drives, id)`, and `existing`/`resolveRefs` only check direct `inTrash(story, ref)` rather than visibility in `activeStory(story)`). Calling `removeDrive` runs `withoutRefs` and permanently destroys Mara's canonical drive and its scene pressure links while Mara is in Trash.

Guard `setSceneChapter` against trashed scenes, and resolve active refs/IDs (`resolveRefs`, `existing`, `isDrive`, etc.) against `activeStory(story)` so hidden dependent records cannot be mutated or destroyed while their owner is in Trash.

## Finding 6: Important: Multi-removal command batches leak closed tabs on guard failure, and gapSuspended misses event_unreferenced from trashed drives/facts

Recommendation: fix now

Two smaller but reproduced contract bugs in `store.ts` and `trash.ts`:

1. **Partial batch rollback (`app/src/story/store.ts:838-878`):** In `executeStoryCommands`, `prepareRemoval` runs sequentially in `preparing` before `.orElse(...)` rollback is attached. If a batch has `[removeActor(a), removeActor(b)]` and guard `a` succeeds (closing `a`'s tab) while guard `b` fails, `executeStoryCommands` returns `err` without calling `a.rollback()`. Reproduced: `batchRes.isErr() === true` with `rolledBackA === false`. Roll back already-prepared closers whenever any subsequent `prepareRemoval` fails.
2. **Unsuspended `event_unreferenced` gap (`app/src/story/trash.ts:256-259` vs `app/src/story/gaps.ts:125-146`):** `gapSuspended` only checks `source.scenes` (`depicts`) for `event_unreferenced`, omitting `source.drives` (`origins`) and `source.facts` (`about`). Reproduced: trashing an actor whose drive has `origins: ["e"]` (with no other links to `e`) creates a brand-new `event_unreferenced:e` continuity warning, contrary to the "suspend continuity warnings for removed targets" Done when line. Also, in `activeStory` (`trash.ts:69-89`), `facts` are filtered before `versions` and `knowledge` are added to `hidden`, so a fact `about` a hidden version/knowledge record would retain a dangling ref.

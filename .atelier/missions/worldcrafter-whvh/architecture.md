# Architecture — Mission `worldcrafter-whvh`

Codebase-verified module contracts, storage/History/Undo/Sync registration points, Notion-style Plate editor wiring, sandboxed TypeScript rule execution, pacing/counterfactual engine, and epistemically blindfolded simulation pipeline, inspected at `d2b622d0` (`master`) and hardened against round-1 plan reviews `1-4kfa` and `1-aq1b`.

---

## 1. Verified Baseline Seams (`d2b622d0`)

- **Story bible storage (`app/src/story/store.ts:95-140`, `app/src/storage/types.ts:21-31`):**
  - 40 `STORY_RECORD_KINDS` persisted one JSON row per item in `StorageAdapter.storyRecords`.
  - Fail-closed compatibility: `storyFromRecords` fails closed on unknown `StoryRecordKind`, and strict parsers in `app/src/story/story.ts` fail closed on unknown keys on `TimeEvent`, `Scene`, `Etude`, etc.
  - **Cross-build compatibility rule:** Untouched worlds MUST NOT write new `StoryRecordKind`s (`beat`, `rule`) or new optional fields (`Scene.beats`, `Scene.reliesOn`, `TimeEvent.tags`/`location`/`canon`, `Etude.trajectory`).
  - **Saved Scratchpad proposals (`app/src/agent/proposals.ts:245-262,421-455`):** `proposalSnapshot` explicitly omits unused new collections (`beats`, `rules`) so untouched worlds' proposals stay readable on `d2b622d0`, and legacy offered tool definitions (queries + mutations + parameter schemas) stay byte-for-byte compatible for replay.
- **Legacy beats, History, Undo, and Sync (`app/src/app/passages-model.ts`, `app/src/undo/`, `app/src/sync/combine/`, `app/src/agent/prose-tools.ts`):**
  - `PASSAGE_BEATS_KIND = "passage_beats"`, ID `passage-beats:<documentId>`, stores `{ version: 1, beats: Beat[], anchors: Record<blockId, beatId | null> }`.
  - History/Undo/Sync currently assume beats and anchors live in that single record:
    - `undo/undo.ts:1732` (`beatsBack`) checks `now.has("beat:<id>")` in the annotation record when restoring deleted paragraphs.
    - `undo/undo.ts:404` (`isEmptyPassages`) treats `beats: []` as an empty record.
    - `undo/plan.ts:446-451` couples `beat:` and `anchor:` parts inside one annotation record.
    - `storage/change-log.ts:470-510` splits `anchor:<blockId>` parts only when `beats` exists; `undo/describe.ts:383,438` and `undo/agreed.ts:180` reference those parts.
    - `sync/combine/merge.ts:538` merges annotation beats item-by-item via `mergeItems(views, "beats", "beat:")`, whereas an ordinary `Scene` array field falls through to `mergeText` (`merge.ts:214`) and conflicts.
    - `agent/prose-tools.ts:451-523` reads `parseBeatsRecord(...).unwrapOr(null)` to preserve anchors during Co-author `editProse`.
    - `workspace/document-session.ts:94` (`SidecarWrites`) currently carries annotations only; `BatchWrite` (`storage/types.ts:323`) already supports mixing document, annotation, and `saveStoryRecord` writes atomically.
- **Browser script sandbox (`app/src/agent/script-sandbox.ts`, `app/src/agent/script-host.ts`, `app/src/agent/script-in-place.ts`):**
  - `createScriptSandbox` runs JS inside an opaque-origin `<iframe sandbox="allow-scripts">` + Web Worker (`CSP: default-src 'none'; script-src 'unsafe-inline' 'unsafe-eval' blob:; worker-src blob:`), with timeout and `AbortSignal`.
  - `scriptInPlace` (`app/src/agent/script-in-place.ts`) uses `new Function` in the current process and cannot contain code or stop synchronous loops. It MUST ONLY be used in unit tests on trusted fixtures, never on stored world rules in CLI or app.
- **Co-author tool schema budget (`app/src/agent/co-author-tools.ts`, `app/src/story/write-schema.ts`):**
  - Verified baseline at `d2b622d0`: `1,941` system prompt + `11,620` tool schemas = `13,561` chars (`13,569` with array punctuation) via `bun scripts/eval-coauthor.ts --measure-only`.
  - Mission-end ceiling across ALL added tools/kinds (`beats`, `rules`, `Event.tags/location/canon`, `Scene.reliesOn`, `Etude.trajectory`, `simulate`): **`<= 16,500` chars** serialized (using `compactWriteSchema()` compact one-line signatures for `beats` and `rules`).
- **Sync trial baselines:**
  - `bun scripts/combine-trial.ts 986 1 120` has a pre-existing failure on untouched `d2b622d0` (`worldcrafter-dgc0`). Sweeps in this mission run 80-step ordinary and deletion sweeps across seeds `1..1000` plus dedicated migrated-beat, `Scene.beats`, anchor, and `StoryRule` trials (updated in `app/src/sync/combine/trial-steps.ts`), requiring **zero new failures** while preserving evidence of seed 986 without masking regressions.
  - `app/scripts/sync-builds-trial.ts:563-590` is parameterized by base reader version: retain the existing `405ec020` boundary suite AND add a `d2b622d0` boundary suite exercising untouched two-way interop plus fail-closed reload on every new kind/field (`beat`, `rule`, `Scene.beats`, `Scene.reliesOn`, `TimeEvent.tags`/`location`/`canon`, `Etude.trajectory`).

---

## 2. Schema Contracts

### 2.1 Spec Extensions on Existing Records (`worldcrafter-8xec`)

1. **`TimeEvent` (`app/src/time/timeline.ts:62`):**
   ```ts
   export type TimeEvent = {
     id: EventId;
     label: string;
     summary: string;
     parentEventId?: EventId;
     tags?: string[];
     location?: Ref;    // typically entity:<place>
     canon?: boolean;   // fixed future anchor event
   };
   ```
2. **`Scene` (`app/src/story/story.ts:261`):**
   - `reliesOn?: Ref[]` (records this scene assumes are established or disclosed before opening; uses existing `Ref` kinds only — entity-state invariants like co-location or possession are checked by `StoryRule`).
3. **`Etude` (`app/src/story/story.ts:568`):**
   - `trajectory?: string` (optional Front on `scope: "world"` Etudes: what happens next if nobody intervenes).

### 2.2 First-Class Typed `Beat` & Shared Legacy Migration (`worldcrafter-10u4`)

1. **`Beat` (`StoryRecordKind`: `"beat"`, key `beat/<encodedSceneId>/<encodedBeatId>`, `Ref`: `{ kind: "beat", sceneId: string, id: string }` formatted `beat:<sceneId>/<beatId>`):**
   ```ts
   export type Beat = {
     readonly id: string;
     readonly sceneId: string;
     readonly name: string;
     readonly summary: string;
     readonly purpose: string;
     readonly learns?: string;
     readonly holdsBack?: string;
     readonly depicts?: EventId[];
     readonly pressures?: string[];
     readonly reveals?: Ref[];
     readonly implies?: Ref[];
     readonly withholds?: Ref[];
     readonly plants?: Ref[];
     readonly paysOff?: Ref[];
     readonly reliesOn?: Ref[];
     readonly flashback?: boolean;
     readonly outdated?: true;
   } & AuthoredTimes;
   ```
   - `Scene.beats?: string[]` holds ordered beat IDs for that scene. Unlisted beats after concurrent sync load deterministically after listed IDs sorted by ID.
2. **One shared read projection & one shared write migration (`app/src/story/beats-migration.ts`):**
   - **Read projection (`mergeLegacyAnnotationBeats(story, annotations, tombstones)`):** Pure function callable by every reader (`loadStory` with annotations in app, `passages-controller`, Co-author `read`, engine queries). For any scene with legacy `beats` in `passage-beats:<documentId>`, projects each legacy beat whose ID is neither already in `story.beats` nor tombstoned in `storyRecords`, preserving relative order without writing on read.
   - **Write migration (`ensureSceneBeatsMigrated(storage, sceneId)`):** Invoked by EVERY path that writes beats on a scene (open editor `passages-controller`, closed-scene Co-author `write`, simulation Accept, story commands) inside the SAME atomic `BatchWrite`: reads `passage-beats:<documentId>` + `storyRecords` tombstones, migrates every non-tombstoned legacy beat into `beat/<sceneId>/<id>` + `Scene.beats` preserving order, and rewrites `passage-beats:<documentId>` as `{ version: 1, beats: [], anchors }` (keeping `PASSAGES_SCHEMA_VERSION = 1` and all `anchors` intact).
   - **Mixed offline sync reconciliation:** Because tombstones are checked, a legacy beat deleted after migration on Device 1 is never resurrected by Device 2's older annotation, while a newly added beat on Device 2 is merged cleanly into `storyRecords` on next write or read.

### 2.3 `StoryRule` (`worldcrafter-dgiq`)

```ts
export type StoryRule = {
  readonly id: string;
  readonly name: string;
  readonly description: string;
  readonly enabled: boolean;
  readonly code: string;
  readonly tags?: string[];
} & AuthoredTimes;
```
- `StoryRecordKind`: `"rule"`, key `rule/<encodedRuleId>`, `Ref`: `{ kind: "rule", id: string }` (`rule:<id>`).

---

## 3. Mandatory Registration Checklist (Core 9 + Beat History/Undo/Sync)

Every new `StoryRecordKind` (`beat`, `rule`) and every new `Ref`-carrying field (`TimeEvent.location`, `Scene.reliesOn`, `Beat.*`) MUST be registered in all **9** core points:

1. **Schema & parser:** `app/src/story/story.ts`, `app/src/story/refs.ts`, `app/src/time/timeline.ts`.
2. **Storage projection:** `STORY_RECORD_KINDS`, `storyToRecords`, `recordsToStory` in `app/src/story/store.ts`.
3. **Undo reference graph:** `RecordData` and `RULES` in `app/src/undo/references.ts`.
4. **History wording:** `KINDS` map in `app/src/undo/describe.ts` (explicitly tested).
5. **Sync field groups & list merging:** `TOGETHER` and list merge in `app/src/sync/combine/merge.ts`.
6. **Trash read projection:** `activeStory` in `app/src/story/trash.ts`.
7. **Cascades (`removeScene`, `removeEvent`, `removeRecord`):** `app/src/story/commands.ts` (with Undo round-trip).
8. **Article folding:** `app/src/story/wiki.ts`.
9. **Read, query, trace, proposals & inspection:** `render.ts`, `queries.ts`, `touches.ts`, `trace.ts`, `edit-report.ts`, `agent/inspect.ts`, `agent/proposals.ts` (`proposalSnapshot` omitting empty `beats`/`rules` + preserving complete legacy tool definitions), and Co-author tools.

**Additional Beat-specific registrations required in `worldcrafter-10u4`:**
- `app/src/undo/undo.ts:1732` (`beatsBack`): check beat existence against current scene-scoped `storyRecords` (`beat/<sceneId>/<beatId>`) as well as legacy annotation parts, so restored paragraphs reattach to live beats (never cross-contaminating identical beat IDs in different scenes, and never reattaching to deleted beats).
- `app/src/undo/undo.ts:404` (`isEmptyPassages`): return `false` whenever `anchors` is non-empty, even when `beats: []`.
- `app/src/storage/change-log.ts:470-510`: continue emitting `anchor:<blockId>` parts when `beats: []`.
- `app/src/undo/plan.ts:446-451`: couple `storyRecords` beat creation/deletion with the document's `anchor:<blockId>` parts so one Undo covers both collections.
- `app/src/undo/describe.ts:383,438` and `app/src/undo/agreed.ts:180`: cover migrated beat + anchor parts cleanly.
- `app/src/sync/combine/merge.ts`: add item-by-item list merge for `Scene.beats` (`field:beats` on `kind === "scene"`, matching `mergeSceneOrder`), eliminating whole-array conflicts when two devices add or move beats.
- `app/src/agent/prose-tools.ts:451-523`: verify `parseBeatsRecord` accepts `{ version: 1, beats: [], anchors }` so Co-author `editProse` preserves anchors on migrated scenes.
- `app/src/workspace/document-session.ts:94`: extend `SidecarWrites` (or session atomic commit) to bundle `saveStoryRecord` (`Scene.beats`) alongside `saveDocument` + `saveAnnotation` in one `BatchWrite` so Ctrl+Z / Redo after `reorderBeats` is atomic across both stores.
- `app/src/sync/combine/trial-steps.ts`: exercise migrated `storyRecords` beats, `Scene.beats`, `anchors`, and `StoryRule` records.
- `docs/rebuild/history.md` and `docs/rebuild/sync.md`: document cross-collection beat/anchor history, restoration, and `Scene.beats` merge behavior.

---

## 4. Ordered Beat Visibility, Roll-Up & Intra-Scene Checks (`worldcrafter-zdud`)

- **Two distinct projections (never confuse them):**
  1. **Scene-level roll-up (`effectiveSceneLinks(story, scene)`):** Deduplicated union of `scene`'s direct links and its ordered beats' links (`depicts`, `pressures`, `reveals`, `implies`, `withholds`, `plants`, `paysOff`, `reliesOn`). Used for what *later* scenes inherit (`toldBefore`, `trueOrder`, `story.ts:questionState`, `threads.ts:unusedSetUps`, `layers/bible.ts`).
  2. **Intra-scene ordered beat projection (`beatWorldContext(story, chronology, sceneId, beatId)` / `toldBeforeBeat`):** Before Beat `k` of Scene `S`, visible disclosures include Scenes `0..S-1` PLUS Beats `0..k-1` of Scene `S` (and direct scene-level `depicts`/`reveals` not explicitly overridden by a beat `withholds`). If Beat 1 `withholds` `fact:secret` and Beat 3 `reveals` it, Beat 1's `beat-drafting.ts` brief sees `fact:secret` as **withheld/concealed**, never disclosed.
- **Deterministic contradiction checks (`app/src/story/contradictions.ts`):**
  1. **Intra-scene beat chronology inversion:** Within ordered beats `i < j`, if Beat `j`'s depicted event is strictly before Beat `i`'s depicted event and Beat `j.flashback !== true`, emit `{ source: "beat", ... }`.
  2. **Intra-scene plant/reveal inversion:** If Beat `i` `paysOff` or `reliesOn` a ref first `planted` or `revealed` in Beat `j > i`, emit `{ source: "beat", ... }`.
  3. **Unmet `reliesOn` (`Ref`-based):** If a scene or beat declares `reliesOn` a `Ref` not established before it in telling order or holding at opening in story time, emit `{ source: "reliesOn", ... }`.
- **Surgical tracing (`app/src/story/trace.ts`):** Changes to a record linked to a `Beat` rank that beat (and its anchored blocks when supplied) above fuzzy keyword suspects.

---

## 5. Notion-Style Beat Editor Architecture (`worldcrafter-vrfy`)

- **Flat tree preserved:** `content/schema.ts` is untouched; one Plate editor per scene.
- **Plate integration (`app/src/editor/beat-band-plugin.tsx`, `app/src/app/beats.tsx`, `app/src/app/gloss.tsx`):**
  - Inline `contentEditable={false}` Beat Headers render directly above each beat's first anchored block (plus inline slots for unwritten beats) via Plate's `render.aboveNodes` / block wrapper, replacing the left margin track at both 4K and Fold widths.
  - Collapsed beats (and all beats in **Beats** mode) hide anchored blocks via CSS attribute (`data-beat-collapsed="true"`) without mutating Slate nodes or losing hidden text.
  - **Order-only Undo:** Reordering beats that have anchored blocks continues using `PassagePlugin`'s tagged Slate batch + atomic `SidecarWrites` (`Scene.beats` + blocks). Reordering two unwritten beats (zero moved blocks) commits `Scene.beats` through the story command/change-log undo path so Ctrl+Z / Undo restores beat order cleanly in that case too.
  - **Browser trials (`scripts/arrow-caret.ts`, `scripts/undo-trial.ts`, plus beat-editor trial):** Seed a scene WITH written beats, collapsed beats, unwritten beats, AI text, and unanchored prose on BOTH `3840x2160` and `875x915` (touch), verifying arrow navigation across headers, Home/End beside headers, Backspace at offset 0 of a beat's first paragraph, cross-beat selection, collapse while caret is inside (preserving hidden prose), pointer + keyboard reorder (written AND order-only unwritten), Undo, Redo, and reload persistence.

---

## 6. Sandboxed TypeScript World Ruleset Engine (`worldcrafter-dgiq`, `worldcrafter-oblq`)

- **Type stripping (lazy chunk, no `typescript` compiler):**
  - Dynamically import `sucrase` (`transforms: ["typescript"]`) ONLY when a world has enabled `StoryRule`s. Assumption: `sucrase` TypeScript-only transform chunk is `< 150 KB` gzipped in Vite build; verified by build output in `worldcrafter-dgiq`. If `> 200 KB` gzipped, fall back to plain JavaScript rules with JSDoc annotations.
- **Pre-serialized JSON-safe wire contract (synchronous inside worker, zero `Map`s):**
  - Host builds `RuleWorldSnapshot` once per run from `activeStory(story)` + `compileChronology` + `worldStateAt` + `sceneWorldContext`, converting every `Map` into plain JSON objects:
    ```ts
    export interface SerializedWorldState {
      readonly eventId: EventId;
      readonly entityStates: Record<string, Record<string, ValueState<EntityState>>>;
      readonly inventory: Record<string, readonly ValueState<EntityState>[]>;
      readonly relationships: readonly { relationship: Relationship; state: ValueState<true> }[];
      readonly memberships: readonly { membership: Membership; state: ValueState<true> }[];
      readonly drives: readonly { drive: Drive; state: ValueState<true> }[];
      readonly counts: readonly { count: Count; state: ValueState<number> }[];
      readonly knowledge: readonly { record: Knowledge; state: ValueState<true> }[];
      readonly worldEtudes: readonly { etude: Etude; status: "active" | "dormant" | "ended" | "uncertain"; reasons?: readonly Uncertainty[] }[];
    }
    ```
  - Inside the worker, a frozen `world` facade wraps the snapshot with **pure synchronous helpers**:
    - `world.story` (plain active story)
    - `world.stateAt(eventId): SerializedWorldState | undefined`
    - `world.valueOf(eventId, subjectRef, attribute): ValueState<EntityState> | undefined`
    - `world.inventoryOf(eventId, holderRef): readonly ValueState<EntityState>[]`
    - `world.sceneAt(sceneId): SerializedSceneContext | undefined`
    - `world.compareEvents(a, b)` and `world.span(a, b)`
  - Every `StoryRule.code` has **ONE synchronous signature**: `(world: RuleWorld) => RuleFinding[]` (function body returning `RuleFinding[]`, executed synchronously inside the worker with a 2,000 ms per-rule / 5,000 ms total timeout via `script-sandbox.ts`).
- **Sync vs. Async boundary (`story/` never imports `agent/`):**
  - `storyContradictions(story)` remains **synchronous** for all 7 existing callers (`rail.tsx`, `story-sheet.tsx`, `agent/context.ts`, `story/reading.ts`, `story/edit-report.ts`, `story/render.ts`, `story/queries.ts`).
  - `app/src/story/rules.ts` accepts an injected `RuleSandbox` interface (implemented by `script-sandbox.ts` in the browser; `scriptInPlace` ONLY in unit tests on trusted fixtures).
  - Browser app owns an in-memory `WorldRulesService` keyed by `(storyDigest, rulesDigest)` storing `{ status: "idle" | "running" | "ready", lastRunAt, findings: RuleFinding[], errors: RuleRunError[] }`. Runs on demand (Rules page Run/Test, Continuity open/refresh, Co-author `check`, counterfactual evaluation) and debounced in the UI when enabled rules exist. Continuity page and sidebar badge combine sync `storyContradictions` + cached `WorldRulesService` findings/errors.
  - **CLI security (`scripts/story.ts`):** CLI NEVER runs stored world rules via `scriptInPlace`; `contradictions` / `rules` lists enabled rules as `"not executed outside browser sandbox"`, verified by a CLI test with an enabled infinite-loop rule.
  - **Co-author documentation of `RuleWorld` API:** The `rules` section of Co-author's `write` schema / `read` help summarizes the exact `RuleWorld` methods and `RuleFinding` return shape so the Co-author can author valid rules without guessing.

---

## 7. Pacing Oscilloscope & Counterfactual Engine (`worldcrafter-meyc`)

- **`app/src/story/pacing.ts` (pure, synchronous, zero LLM calls):**
  - Computes per-scene structural delta counts across `effectiveSceneLinks` and `worldStateAt`, reporting `zeroDeltaStretches`, `overduePlants`, `staleQuestions`, and `threadGaps`.
- **`app/src/story/counterfactual.ts` (explicit sync/async separation):**
  - `evaluateStoryDiff(before, after)`: 100% pure synchronous diff of built-in `storyContradictions`, `affectedCanonAnchors`, `shiftedDisclosures`, and `pacingDelta`.
  - `evaluateCounterfactual(story, patch, { sandbox? })`: applies an explicit `WriteArgs` / `StoryCommand[]` patch to an in-memory clone (never touching `StorageAdapter`), runs `evaluateStoryDiff`, and optionally runs enabled `StoryRule`s asynchronously via `runWorldRules`, returning `addedRuleFindings`, `resolvedRuleFindings`, AND explicit `ruleErrors` / `skippedRules` (a rule that errors or times out on the edited world is NEVER reported as resolved).

---

## 8. Epistemic Actor Simulation & Narrative Director (`worldcrafter-cwqk`, `worldcrafter-0tvf`)

- **`app/src/story/actor-sim.ts` (mechanical epistemic blindfold):**
  - `buildActorContext(story, chronology, { actorId, atEventId, sceneId?, situation })` requires an explicit `atEventId` or a scene with a resolved opening event (`sceneWorldContext.opens`); returns an error `Result` if unplaced.
  - **Strict filtering rules:**
    1. **Version precedence (`learning.ts:278-295`):** For any event `E` where `actorId` holds a `Knowledge` record of a `Version` of `E`, pass ONLY that `Version`'s text and suppress `event.summary`. Pass `event.summary` only for participated events where no competing `Version` holds.
    2. **Strip future `DriveTurn`s:** Keep only `Drive`s holding at `atEventId` and strip any `DriveTurn` whose `at` event is not strictly before `atEventId`.
    3. **Holds-only state & inventory:** Include only `status === "holds"` `EntityState` and `inventory` values (exclude `uncertain` candidates and `absent` values).
    4. **Closed-world default for `Fact`s:** Include ONLY `Fact`s backed by a holding `Knowledge` record for `actorId` at `atEventId` (tested explicitly; leaves `worldcrafter-lfyv` open for Sumeet).
    5. **No unrestricted author notes:** Use `Actor.summary` (not `Actor.notes`, unless explicitly opted in). Keep author-only `directorNotes` strictly out of Player passes; `situation` is explicitly scoped as actor-visible room context.
- **`app/src/agent/simulate.ts` (multi-pass Player + GM orchestrator):**
  - **Player calls:** One parallelizable call per actor with `tools: []`, empty chat history (never inheriting the Co-author session's omniscient history or `plan` role tools), `AbortSignal` support, and stored inspectable requests, returning `{ intent, action, spokenOrInternal, reasoning, wouldChangeMindIf }`.
  - **Director (GM) call:** Receives all Player outputs + full author board (`sceneWorldContext`, `directorNotes`, unresolved `ReaderQuestion`s, unused `plants`, `Count`s near thresholds, active `Etude`s with `trajectory` Fronts, upcoming `canon` events, `analyzePacing` signals, and enabled `StoryRule` summaries), returning reviewable `SimulationProposal` (`summary`, proposed typed `Beat` drafts, optional `retconSuggestions`). Never writes to canon automatically.

---

## 9. Hotspot Serialization

- `story.ts`, `store.ts`, `commands.ts`, `undo/*`, `sync/combine/*`, `agent/proposals.ts`, `write-schema.ts`: strictly linear `worldcrafter-8xec` -> `worldcrafter-10u4` -> `worldcrafter-zdud` -> `worldcrafter-dgiq` -> `worldcrafter-meyc` -> `worldcrafter-cwqk`.
- `beats.tsx`, `passages-controller.ts`, `passages-model.ts`, `gloss.tsx`, `document-editor.ts`: `worldcrafter-10u4` -> `worldcrafter-zdud` -> `worldcrafter-vrfy` -> `worldcrafter-0tvf`.
- `DESIGN.md`, `styles.css`, `controls.css`: `worldcrafter-vrfy` -> `worldcrafter-oblq` -> `worldcrafter-0tvf`.

---

## 10. As landed (lead's notes, newest last)

Where this section disagrees with a section above, this one is right: it is written from merged code.

### `worldcrafter-8xec`, merged at `0ab42292`

- **Whole-record savers drop fields they don't know.** `story/write.ts` and `withFields` in `app/etudes-model.ts` each rebuilt a whole `Etude` and would have lost `trajectory`. Before adding a field or a list to a record, grep for every place that builds that record from parts (`write.ts`, the `*-model.ts` forms, `proposal-plan.ts`, `scenes.ts`) and test that a save through each keeps it. This matters most for `Scene.beats` in `worldcrafter-10u4`.
- **Saved Scratchpad reviews compare the tools they were offered exactly.** Widening an existing command's parameters makes every saved review unreadable. New fields get commands of their own: `setEventDetails` (tags, location, canon) and `setSceneReliesOn`. `setEtude` takes `trajectory`, because reviews never offer it. `app/src/agent/fixtures/proposal-d2b622d0.json` is a review written by `d2b622d0` and must keep replaying.
- **Untouched worlds are pinned by a hash.** `app/src/story/spec-fields.test.ts` pins the stored rows of the lighthouse story. A later item that changes what an untouched world stores fails there; that is the point of the test, so don't update the hash to pass.
- **`sync-builds-trial.ts` takes `--base <commit>`.** Run both `--base 405ec020` and `--base d2b622d0`; each takes under two minutes. The `d2b622d0` suite writes each new field once and checks the older build asks for an update and loses nothing. Add each new kind or field there.
- **Names the plan had wrong:** `recordsToStory` is `storyFromRecords`; History's field names are in `LABELS` in `undo/describe.ts` (`KINDS` names records); article folding rewrites refs in `redirectArticle` in `commands.ts` (`wiki.ts` only calls it); `Ref` lives in `story/ref.ts`.
- **Needed no code:** `store.ts` and `sync/combine/merge.ts`, since rows are whole records and each field merges on its own. Two devices that change the same scene's `reliesOn` or the same event's `tags` while apart get one list and a listed conflict, as `reveals` does. That is a known limit, not a defect.
- **Not wired yet, owed by `worldcrafter-zdud`:** the co-author can't read or write the five fields; `scene-evidence.ts`, `learning.ts` and `context/gather.ts` don't use them; and `setEventDetails` is missing from `changedRef` in `story/edit-report.ts`, so changing an event's location, tags or canon skips the stale-dependents trace (review finding `worldcrafter-8xec/1-mi2x.1`).

### `worldcrafter-10u4`, merged at `116dd4af`

The item's Report (`.atelier/items/worldcrafter-10u4/item.md`) has the tests for each harm and the full list of known limits. What later items build on:

- **There are no tombstones.** Section 2.2 and `decisions.md` Fork 1 describe a tombstone check; that design was not built, because it fails when two updated devices each move the same scene's beats while apart and one deletes a beat, and it would hide beats after a world is taken back to before the move. What was built: the first write that changes a scene's beats moves all of them in its own batch and empties `beats` in `passage-beats:<documentId>`, so a beat still listed in an annotation is one nobody has moved or deleted. The emptied annotation names the scene that took its beats in the key `movedTo`, and Undo and combining go by that and never by the scene's current document link. Undo, `putBack` and combining first restate an older change to an annotation's beats as a change to the records (`undo/beats.ts`, `sync/combine/beats.ts`), then work on records.
- **Where things live.** `Beat` and `beatsOfScene` are in `story/story.ts`; `Scene.beats` has the order. Commands: `addBeat`, `setBeat`, `setBeatLinks`, `setBeatEvents`, `setBeatPressures`, `moveBeat`, `removeBeat` (`story/commands.ts`). `story/beats-migration.ts` has the read projection (`mergeLegacyAnnotationBeats`, `loadBeats`, `loadOutline`) and the one write path (`ensureSceneBeatsMigrated`). Reading never writes.
- **Every beat writer goes through one move.** The open editor (`saveActiveDocumentWrites`), story commands and the CLI (`executeStoryPlan`), Undo and Redo (`undo/beats.ts`), and sync (`sync/combine/beats.ts`). A new writer, such as the simulation's accept in `worldcrafter-0tvf`, writes beats with story commands through `executeStoryPlan` and gets the move for free. Do not write `beat` rows or `Scene.beats` any other way.
- **A command's beat change reaches an open editor** through `watchBeats` (`story/store.ts`, `workspace/workspace.ts`), the way Undo and sync do. While text is generating it shows with the next save. An editor save changes only the paragraphs the editor moved, so it no longer overwrites a command's anchors.
- **Only a scene's document moves its beats.** An article or a loose draft keeps its beats in its annotation, where the story can't read them. A command can't link to another scene's beat that hasn't been moved yet; it is refused as not existing.
- **Scratchpad proposals can't write beats** (`proposal-plan.ts` refuses the commands) but can refer to them, looked up by scene and ID.
- **Sweeps.** `bun scripts/trial-sweep.ts` has new modes `beats` and `moved` (with an optional `links`). Seeds 1 to 1000 at 80 steps take 6 seconds in `rule` and about 30 in `memory`, so the full sweeps the items ask for are cheap; run them. Seed 986 at 120 steps fails before and after (`worldcrafter-dgc0`).
- **Deferred review findings**, all needing a relink plus another rare step and losing no writing: `worldcrafter-10u4/2-5vbv.3`, `.4`, `.5`.

### `worldcrafter-zdud`, merged at `2a025117`

- **A rolled-up scene is a view, never a record.** `story/scene-links.ts` has `effectiveSceneLinks` and `storyWithBeatLinks`, which return `SceneView` and `StoryView`. The type checker refuses them where a `Scene` or `Story` is wanted, because round 1 saved a rolled-up scene and copied beat links onto the stored record. Read through the view; write from the stored scene. `sceneOfDocument` returns the stored scene. A story whose beats link nothing comes back as the same object.
- **One beat's view:** `beatWorldContext` and `toldBeforeBeat` (`story/world-state.ts`). Before beat `k` it has earlier scenes plus beats `0..k-1`. A beat's own `reliesOn` is in it; when a later beat reveals the record, the view has its ref and not its words. Text on a beat not saved yet gets the first beat's view.
- **Beat contradictions** are in `story/beat-contradictions.ts` (out of story order unless `flashback`, `set_up_late`, unmet `reliesOn`), called from `storyContradictions`, which stays synchronous: under half a millisecond on the fixtures and 5 to 10 ms on 200 scenes with 2,000 typed beats. Use `Chronology.notBefore` to compare events; walking the order graph per pair cost 62 ms. A `reliesOn` whose order can't be known is reported as unmet.
- **The co-author's budget:** `bun scripts/eval-coauthor.ts --measure-only` prints 14,293 characters, so 2,207 of the 16,500 are left for `rules` (`worldcrafter-dgiq`), pacing and counterfactuals (`worldcrafter-meyc`) and `simulate` (`worldcrafter-cwqk`). Two tests hold it to 14,700 and must be raised on purpose, with the new number in the Report. As a guide: `beats` cost 348 characters.
- **The co-author's tools are not what saved reviews replay.** A Scratchpad review is compared with `storyToolDefinitions` in `story/tools.ts`; the co-author's `write`, `read`, `search` and `check` are a separate list and can change.
- **`executeStoryPlan` takes the scenes whose older beats a plan needs to see**, and moves them only when a command names one.
- **Left out of prose context on purpose:** an Etude's `trajectory`, and an event's `canon` and `tags`. The Narrative Director in `worldcrafter-cwqk` reads them from the story, not from prose context.
- **Known limits the editor item meets:** the co-author can't clear a beat's "its prose changed since" mark; a beat order the editor has not saved yet is not in a drafting brief; regenerating sends the stored request even if the beat's links changed since.

### `worldcrafter-dgiq`, merged at `cd7ce03f`

`docs/rebuild/world-rules.md` is the design as built. What later items build on:

- **Where things live.** `StoryRule` and the `rule` kind are story records with their own commands. `story/rules.ts` has `runWorldRules`, which takes an injected `RuleSandbox` and has no default that executes; `story/rule-world.ts` builds the snapshot; `agent/rule-sandbox.ts` is the browser's sandbox (`createRuleSandbox`), wired in `app/services.ts` as `createWorldRules({ sandbox })`. Tests use `rulesInPlace` on trusted fixtures only. Without a sandbox, the co-author's `check` and the CLI name the rules as not run.
- **A run's results** are `RuleFinding`s (`message`, `refs`, with the host's own `ruleId` and `ruleName`) and `RuleRunError`s of five kinds: `syntax`, `runtime`, `timeout`, `invalid_return` and `not_run`. A rule that never started is `not_run`, never passing. The host caps a result at 500 findings, 50 refs each and 2,000 characters a message.
- **The service keeps the last run in memory** by a digest of the story and of the rules, stores nothing, and treats two asks at once as one run. `run()` does not yet cancel a run for an older digest, and rules are not run while the writer types; `check` and the page are the triggers.
- **`world.story` inside a rule** is the active story with the beats' links among each scene's, and without rules or Trash. The snapshot holds nothing but the story: no prose, keys, account or other worlds. It is made before the 5 seconds start: 1 ms on the fixtures, 395 ms and 1.3 MB on 200 scenes.
- **`sucrase` runs in a worker of its own on the app's origin** and only turns text into text; it is stopped with the rule's 2 seconds, because crafted nesting can take it hours. Its file is 46 kB gzipped and loads when a rule runs.
- **Removing a rule** takes it out at once with Undo; rules don't go to the Trash. `check` on a rule's own ref runs it even when it is off.
- **A Scratchpad review can neither write a rule nor refer to one.**
- **The co-author's budget:** 14,593 characters, so 1,907 of the 16,500 are left for pacing and counterfactuals (`worldcrafter-meyc`) and `simulate` (`worldcrafter-cwqk`). The full `RuleWorld` contract is not in the prompt; the co-author gets it by reading `rules`. Do the same for anything long.
- **More registration points than section 3 lists**, for the next new kind: `story/write.ts`, `write-schema.ts`, `as-written.ts`, `mentions.ts`, `reading.ts`, `authoring.ts`, `tools.ts`, `tool-schema.ts`, `agent/doing.ts`, `agent/script.ts`, `talk/scope.ts`, `app/inspector-model.ts`, `inspector-parts.tsx`, `record-page.tsx`, the CLI's edit specs, and `GROUPS` in `undo/describe.ts`.
- **Sweeps** have a `rules` mode; all eight (ordinary, `deletions`, `beats`, `rules`, by the rule alone and on real storage) pass seeds 1 to 1000 at 80 steps.

### `worldcrafter-vrfy`, merged at `56d5f36a`

- **Beat headers are overlays, not nodes in the editor.** Sections 5 and `decisions.md` Fork 2 say `contentEditable={false}` nodes inside Plate; what was built draws each header over room its paragraph keeps as margin, as the Fold's layout already did. The caret, Backspace, a selection and a phone's keyboard never meet a header, and Text mode has nothing to hide. Tab and screen readers reach the headers after the prose.
- **Anything placed by measuring the prose uses `useProseMoves`** (`app/src/app/prose-moves.ts`), which measures again when the sheet or prose changes size, when the beats' layout or the mode changes (`proseMoved`), and when fonts load. Round 1 had three overlays in the wrong place because each watched something of its own. A new overlay on the scene page, such as the Simulation strip's, uses the hook or sits in the normal flow.
- **`bun run check:beats`** tries the beat editor in the built app at both sizes with touch, and asserts after each layout change that no overlay covers words or another overlay. `--measure` times a scene of 30 beats and 150 paragraphs. `bun run shots` has scene and beat pages for each mode.
- **Undo of an order-only move is on the editor's own stack** (`pushUndoStep`), not in the story's log. Other beat changes that move no paragraph are not on that stack yet, so Ctrl+Z after one takes back earlier typing; `worldcrafter-x45c` fixes that.
- **Folded beats** are hidden with CSS; which beats are folded is per-world UI state, not a story record.

### `worldcrafter-meyc`, merged at `6ccf748c`

- **`analyzePacing(story)`** (`story/pacing.ts`) returns `scenes` (each with `changes` and `counts`), `zeroDeltaStretches`, `overduePlants`, `staleQuestions` and `threadGaps`. Every signal is `{ kind, about, scenes, quiet, message }`: a neutral statement with refs, never a score. `about` is a `Ref` or a `WorldTarget`, since an Etude can't be a `Ref`. It takes 18 ms on 200 scenes with 2,000 typed beats.
- **`evaluateStoryDiff(before, after)`** (`story/counterfactual.ts`) is synchronous and returns `addedContradictions`, `resolvedContradictions`, `affectedCanonAnchors`, `shiftedDisclosures`, `pacingDelta` and `decisions`. **`evaluateCounterfactual(story, patch, { sandbox? })`** applies an explicit edit to an in-memory copy and adds `addedRuleFindings`, `resolvedRuleFindings`, `changedRuleFindings`, `ruleErrors`, `skippedRules` and `commands`; an edit that can't be applied is an `err`. Neither writes anything. A rule that errors, times out or never starts is never among the resolved. Choosing an open question's candidate answer is a `decision`, not a fix.
- **It runs on demand, not on each key:** about 60 ms on 200 scenes, and up to 280 ms with eight stacked timeline clashes.
- **A timeline contradiction is identified by the smallest set of claims that can't all hold** (`app/src/time/clashes.ts`), for the diff and for the timeline commands alike. Clashes over the same years are listed by the app as one contradiction, so fixing one of several is not reported as a fix until all are gone. Moving a beat to another scene shows its contradiction as one resolved and one added.
- **The co-author reaches both through `check`**, with a `suppose` argument that takes an edit and a `remove`. The prompt is 14,907 characters, so 1,593 of the 16,500 are left for `simulate` (`worldcrafter-cwqk`). The two tests that hold it are at 15,000.
- **Deferred review findings:** `worldcrafter-meyc/2-waql.2` (a fix and a new fault on the same pair of events in a secondary frame cancel out) and `.3` (adding or removing a missing event that dangling positions refer to).

### `worldcrafter-cwqk`, merged at `434428d3`

`docs/rebuild/simulation.md` is the design as built. What the screen in `worldcrafter-0tvf` builds on:

- **`buildActorContext(story, chronology, { actorId, atEventId?, sceneId?, situation? })`** (`story/actor-sim.ts`) returns `Result<ActorContext, ActorSimError>`. `ActorContext` is words only, never refs or IDs: `{ name, kind, summary, wants, pastWants, state, carries, groups, happened, facts, known, situation }`. The errors are `unplaced`, `unknown_event`, `unknown_scene` and `no_actor`. A scene's moment comes from `sceneMoment` in `story/world-state.ts` (`sceneWorldContext.opens`, which section 8 names, does not exist).
- **`simulate(story, input, options)`** (`agent/simulate.ts`) returns `{ status: "done" | "failed" | "cancelled", players, director, proposal }`. A Player's move is `{ intent, action, spokenOrInternal, reasoning, wouldChangeMindIf }`. A `SimulationProposal` is `{ summary, sceneId, beats, retconSuggestions, dropped }`; a retcon suggestion is `{ change, why, edit, check }`, where `check` is `checked` with the diff of `evaluateStoryDiff` or `not_checked` with a reason; `dropped` names each part of a model's reply that was left out and why. It takes an `AbortSignal`; one Player failing keeps the others' moves. It shows no progress until it ends, and failed calls are not retried.
- **`proposalCommands(story, proposal, sceneId)`** gives the story commands that add a proposal's beats (`addBeat`, `setBeat`, `setBeatLinks`, `setBeatEvents`, `setBeatPressures`). Run through `executeStoryPlan` they are one change with one Undo. The screen and the co-author apply a proposal this way and no other.
- **A run writes nothing to the story.** It saves one `requests` record for each Player and one for the Director, in the shape generation already uses; no new kind or field.
- **What a character knows of an event** is decided by `standing` in `story/learning.ts`, shared with `viewpointGap`: an explicit record about the event first, then a held `Version`, then having taken part (also through a group) or been shown it. This amends `decisions.md` Fork 5: a character with a holding record of the true event gets the truth beside a held version. In six of the 25 cases in `actor-sim.test.ts` the simulation is stricter than the app and leaves the thing out.
- **Players get no event labels, IDs, tools or earlier conversation**, and the profile's sampler passes through an allowlist. A record a character may see is passed as written, so its wording can repeat something concealed; so can what the writer types into the situation.
- **The co-author's `simulate` tool** returns the moves and the proposal and writes nothing. The prompt and tools are 15,951 characters of the 16,500; nothing further may be added without taking something out.

### `worldcrafter-oblq`, merged at `8a83ef7e`

- **World rules page and Continuity.** The page once called Contradictions is titled Continuity and keeps the address `contradictions`. It lists the built-in contradictions at once, then what the rules found and what went wrong running them, each naming its rule and linking its refs, then a Pacing fold that is folded by default, has no badge, and shows nothing when there are no signals.
- **When rules run:** on opening either page, one second after the last save of the story or a rule while either page is open, on Run (that rule, on or off), on Run again, and on the co-author's `check`. Never on a key and never with neither page open. The rules service has one `AbortController`: a newer run stops an older one, and a stopped co-author check says so.
- **Every change to a rule is direct with Undo**: add (switched on at once), switch, edit, add a starter, remove. A rule's code saves on leaving its field, as the inspector's long text field (`RecordText`) does, and Run saves first. Saving trims leading blank lines and trailing newlines.
- **Findings are not stored.** After a reload the sidebar counts only built-in contradictions until a page or the co-author runs the rules.
- **Hardening done:** a rule's code over 50,000 characters is refused where a world is read; `sourceMappingURL` and `sourceURL` comments are stripped before a rule runs; no `sucrase` worker starts for a cancelled run.
- **`bun run check:rules`** tries the page in the built app at both sizes. `bun run shots` has `rules*`, `continuity`, `continuity-pacing` and `empty-rules` pages. The shared test helper `showWorld` now closes the page a test opened; a test that leaves a page open takes focus and keys from later tests (445 failures, once).

### `worldcrafter-x45c`, merged at `8a0d21b3`, and `worldcrafter-0tvf`, merged at `fb3a9703`

- **Every beat change a writer makes in the editor is a step on the editor's undo stack** (`app/src/app/beat-steps.ts`), so Ctrl+Z takes back the last thing done and keeps typing done before it. Undoing a reword leaves a later outside edit to the same sentence alone. Ctrl+Z after removing a beat does not bring back other records' links to it; History's Undo does.
- **A beat's open header closes at the end of a press** (`app/src/app/after-press.ts`): the header closes, the page scrolls to keep what was pressed in place, and the click is held for two frames and passed on. Four deferred findings are about that held click (`worldcrafter-x45c/2-wa8s.2` to `.5`).
- **Simulate** is in "What happens next" and on every scene's bar (`app/src/app/simulation.tsx`, `simulations.ts`, `simulation-plan.ts`). There is no Accept and no Discard: a run's beats land as one change with Undo, and from "What happens next" the same change adds the scene. The fields are "What they all see and hear" and, in the Director's box, "Secret from the characters". Regenerate Director (`directAgain` in `agent/simulate.ts`) asks only the Director and replaces only beats still as the last standing answer left them; while text is being generated or Write is working in the scene, every beat stays. Each run or regenerate has one `Work` object that owns its state, so a call that settles after Stop changes nothing.
- **After a reload** the moves, the Director's summary and the changes upstream are gone; the beats, the stored requests and the typed fields stay.
- **`bun run check:simulation`** tries all of it in the built app at both sizes with a stub model, and asserts on the outgoing requests that the secret field reaches the Director alone. `bun run shots` has `simulate-*` pages, and now also fails when a page scrolls sideways inside its pane.

# Architecture — Mission `worldcrafter-whvh`

Codebase-verified module contracts, storage/sync/undo/read registration points, Notion-style Plate editor wiring, sandboxed TypeScript rule execution, pacing/counterfactual engine, and epistemically blindfolded simulation pipeline, inspected at `d2b622d0` (`master`).

---

## 1. Verified Baseline Seams (`d2b622d0`)

- **Story bible storage (`app/src/story/store.ts:95-140`, `app/src/storage/types.ts:21-31`):**
  - 40 `STORY_RECORD_KINDS` persisted one JSON row per item in `StorageAdapter.storyRecords`.
  - Fail-closed compatibility: `storyFromRecords` fails closed on unknown `StoryRecordKind`, and strict parsers in `app/src/story/story.ts` fail closed on unknown keys on `TimeEvent`, `Scene`, `Etude`, etc.
  - **Cross-build compatibility rule (same as `worldcrafter-4jvf`):** Untouched worlds MUST NOT write new `StoryRecordKind`s (`beat`, `rule`) or new optional fields (`Scene.beats`, `Scene.reliesOn`, `TimeEvent.tags`/`location`/`canon`, `Etude.trajectory`). Two-way interop with `d2b622d0` holds until the writer uses a new feature; after writing a new record/field, `d2b622d0` fails closed cleanly with the reload prompt without corrupting server data.
- **Legacy beats & anchors (`app/src/app/passages-model.ts:34-79`, `app/src/app/passages-controller.ts`):**
  - `PASSAGE_BEATS_KIND = "passage_beats"`, ID `passage-beats:<documentId>`, stores `{ version: 1, beats: Beat[], anchors: Record<blockId, beatId | null> }`.
  - `DocumentSession` saves `StoredDocument` and `passage-beats:<documentId>` in one atomic storage batch. `PassagePlugin` (`app/src/editor/passage-plugin.ts`) maintains anchor inheritance across splits, pastes, AI-segment lifts, and undoable `reorderBeats`.
  - `beat-drafting.ts` and `beat-telling.tsx` already implement bidirectional beat-to-prose and prose-to-beat sync.
- **Document content schema (`app/src/content/schema.ts:45-84`, `app/src/editor/document-editor.ts`):**
  - Restricted flat Plate tree (`p`, `h1`-`h3`, `blockquote`, `hr`, `ai_segment`, `placeholder`) with persistent block IDs (`BlockIdPlugin`).
  - `LayerPlugin` and `LayerParagraphPlugin` (`app/src/editor/layer-plugin.tsx`) decorate and wrap paragraphs without mutating the Slate tree.
- **Browser script sandbox (`app/src/agent/script-sandbox.ts`, `app/src/agent/script-host.ts`):**
  - Runs JS in a Web Worker inside an opaque-origin `<iframe sandbox="allow-scripts">` with CSP `default-src 'none'; script-src 'unsafe-inline' 'unsafe-eval' blob:; worker-src blob:`, 15s default timeout, `AbortSignal`, and message-port RPC (`SCRIPT_WORKER`).
  - `app/src/agent/script-in-place.ts` runs outside a browser for unit tests and CLI.
- **Co-author tool schema budget (`app/src/agent/co-author-tools.ts`, `app/src/story/write-schema.ts`):**
  - Current assembled overhead is `13,561` chars (`1,941` system prompt + `11,620` tool definitions). `compactWriteSchema()` keeps full nested JSON schemas only for `actors`, `events`, `knowledge`, `facts` and emits compact one-line signatures for every other list. New kinds (`beats`, `rules`) MUST use compact signatures so total overhead stays `<= 16,500` chars.
- **Known sibling caveats (from `worldcrafter-4jvf`):**
  - Legacy Scratchpad `PROPOSAL_MUTATIONS` (`app/src/agent/proposal-plan.ts`) replay-checks exact tool descriptions; adding new `StoryCommand`s must NOT alter existing legacy proposal tool descriptions.
  - Pre-existing `combine-trial.ts` seed 986 (`worldcrafter-dgc0`) is tracked separately; combine sweeps should verify zero new regressions across ordinary and deletion seeds.

---

## 2. Schema Contracts

### 2.1 Typed `Beat` & Spec Extensions (`worldcrafter-10u4`)

1. **`Beat` (`StoryRecordKind`: `"beat"`, key `beat/<encodedSceneId>/<encodedBeatId>`):**
   ```ts
   export type Beat = {
     readonly id: string;
     readonly sceneId: string;
     readonly name: string;
     readonly summary: string;
     readonly purpose: string;
     /** Optional plain-text notes kept for local/untyped beats and legacy migration. */
     readonly learns?: string;
     readonly holdsBack?: string;
     /** Optional typed spec commitments (gradual formalization). */
     readonly depicts?: EventId[];
     readonly pressures?: string[];
     readonly reveals?: Ref[];
     readonly implies?: Ref[];
     readonly withholds?: Ref[];
     readonly plants?: Ref[];
     readonly paysOff?: Ref[];
     readonly reliesOn?: Ref[];
     readonly outdated?: true;
   } & AuthoredTimes;
   ```
   - `RefKind` gains `"beat"` (`beat:<sceneId>/<beatId>` or `beat:<beatId>` — **choose one canonical form:** `beat:<sceneId>/<beatId>`, matching `candidate:<questionId>/<id>` in `app/src/story/refs.ts` so beat IDs stay scoped per scene and never collide across scenes or duplicated templates!).
   - **`Scene` extensions (`app/src/story/story.ts`):**
     - `beats?: string[]` (ordered beat IDs belonging to this scene; beats whose ID is missing from `scene.beats` after concurrent sync load deterministically after listed IDs sorted by ID, matching `sceneOrder`).
     - `reliesOn?: Ref[]` (records/facts/knowledge/states this scene assumes are already established or disclosed before it opens).
   - **Legacy `annotations` compatibility (`passage-beats:<documentId>`):**
     - `BeatsData` stays readable by `passages-controller.ts` for unmigrated worlds.
     - On read of a scene with no `storyRecords` beats yet, `passages-controller.ts` projects existing annotation beats as untyped beats seamlessly (zero writes on view).
     - On the first beat mutation (add, edit, type-link, reorder, or delete) on that scene, `passages-controller.ts` migrates that scene's annotation beats into `storyRecords` (`beat` records + `Scene.beats`) in one undoable transaction while keeping `anchors` (`blockId -> beatId | null`) in the document's `passage-beats:<documentId>` annotation (with `beats: []` or `anchorsOnly` versioned shape so old anchors survive without duplication).
     - `reorderBeats` updates `Scene.beats` (in `storyRecords`) and moves the Plate blocks in one coordinated undo batch, preserving `PassagePlugin`'s tagged undo/redo behavior (`app/src/editor/passage-plugin.ts`).

2. **`TimeEvent` extensions (`app/src/time/timeline.ts:62`):**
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

3. **`Etude` extension (`app/src/story/story.ts`):**
   - `trajectory?: string` (optional Front description on `scope: "world"` Etudes: what happens next if nobody intervenes).

4. **`StoryRule` (`worldcrafter-dgiq`, `StoryRecordKind`: `"rule"`, key `rule/<encodedRuleId>`):**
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

---

## 3. Mandatory 9-Point Registration Checklist

Every new `StoryRecordKind` (`beat` in `worldcrafter-10u4`; `rule` in `worldcrafter-dgiq`) and every new `Ref`-carrying field (`TimeEvent.location`, `Scene.reliesOn`, `Beat.*`) MUST be registered in all **9** places:

1. **Schema & parser:** `app/src/story/story.ts`, `app/src/story/refs.ts`, `app/src/time/timeline.ts`.
2. **Storage projection:** `STORY_RECORD_KINDS`, `storyToRecords`, `recordsToStory` in `app/src/story/store.ts`.
3. **Undo reference graph:** `RecordData` and `RULES` in `app/src/undo/references.ts` (compile-time exhaustive).
4. **History wording:** `KINDS` map in `app/src/undo/describe.ts` (explicitly unit-tested).
5. **Sync field groups:** `TOGETHER` in `app/src/sync/combine/merge.ts` (e.g., `StoryRule` `code`+`enabled` or `Beat` text fields where invariant requires atomic merge).
6. **Trash read projection:** `activeStory` in `app/src/story/trash.ts` (exclude beats of trashed scenes, exclude trashed refs from `Beat.*`, `Scene.reliesOn`, `TimeEvent.location`).
7. **Cascades (`removeScene`, `removeEvent`, `removeRecord`):** `app/src/story/commands.ts` (deleting a scene removes its beats with Undo round-trip; deleting an event clears `TimeEvent.location` refs / `Beat.depicts`; deleting any ref cleans `Beat.*` and `Scene.reliesOn`).
8. **Article folding:** `app/src/story/wiki.ts` (rewrite `Ref` fields in `TimeEvent.location`, `Scene.reliesOn`, `Beat.*`).
9. **Read, query, trace & inspection:** `app/src/story/render.ts`, `app/src/story/queries.ts`, `app/src/story/touches.ts`, `app/src/story/trace.ts`, `app/src/story/edit-report.ts`, `app/src/agent/inspect.ts`, and Co-author `read`/`write`/`search`/`check`.

---

## 4. Beat Roll-Up & Intra-Scene Checking (`worldcrafter-zdud`)

- **Effective scene links (`effectiveSceneLinks(story, scene)`):**
  - Single helper used by `learning.ts`, `scene-check.ts`, `world-state.ts`, `scene-evidence.ts`, `queries.ts`, and `layers/bible.ts`.
  - Returns the deduplicated union of `scene`'s direct links and its ordered beats' links (`depicts`, `pressures`, `reveals`, `implies`, `withholds`, `plants`, `paysOff`, `reliesOn`), preserving beat order for intra-scene checks.
- **New deterministic contradiction checks (`app/src/story/contradictions.ts`):**
  1. **Intra-scene beat chronology / reveal inversions:** Within a scene's ordered beats, if Beat `j > i` depicts an event that chronology places strictly before Beat `i`'s depicted event (without an explicit flashback marker), or if Beat `i` `paysOff` / `reliesOn` a ref first `planted` / `revealed` in Beat `j > i`, emit a `{ source: "beat", ... }` contradiction.
  2. **Unmet `reliesOn`:** If a scene (or beat) declares `reliesOn` a `Ref` that is neither established before it in telling order (`toldBefore` / earlier beat) nor holding at its opening in story time (for world state/facts/events), emit a `{ source: "reliesOn", ... }` contradiction.
- **Surgical tracing (`app/src/story/trace.ts`):**
  - When a record linked to a specific `Beat` changes, `trace` emits a high-confidence suspect naming that beat (and, when document blocks + anchors are supplied, the exact anchored paragraphs of that beat) ahead of fuzzy keyword suspects.

---

## 5. Notion-Style Beat Editor Architecture (`worldcrafter-vrfy`)

- **Flat tree invariant preserved:** `content/schema.ts` does NOT change. `DocumentSession` continues to own one Plate editor per scene.
- **Plate integration (`app/src/editor/beat-band-plugin.tsx` + `app/src/app/beats.tsx`):**
  - Provide live beat state (ordered `Beat[]`, `AnchorMap`, collapsed `Set<string>`, active view mode `"text" | "both" | "beats"`, drag handlers, typed-link editor callbacks) via React context / plugin options (mirroring `LayerPlugin` and `SegmentActionsContext` in `app/src/editor/elements.tsx`).
  - Use Plate's `render.aboveNodes` / `belowNodes` (or block wrapper on top-level blocks) to render:
    - An inline `contentEditable={false}` **Beat Header** directly above the first anchored block of each beat run.
    - Inline empty-beat slots (for beats with zero anchored blocks yet) between runs or at the end of the scene, so planned/unwritten beats are editable and draggable in place.
    - When a beat is collapsed (or when view mode is `"beats"`), anchored blocks belonging to that beat receive a CSS collapse attribute (`data-beat-collapsed="true"`) hiding them cleanly without mutating the Slate tree or losing cursor/undo state.
  - **Drag-and-drop & keyboard reorder:** Dragging a beat header's grip (pointer drag on desktop + accessible Up/Down buttons and `Alt+Up`/`Alt+Down` keyboard support for Fold touch & keyboard users) calls `passages-controller`'s `reorderBeats`, updating `Scene.beats` and moving all anchored blocks in one Slate undo batch.
  - **Caret & selection safety:** `contentEditable={false}` headers must never trap arrow keys, Home/End, or Backspace. `bun run check:arrows`, `bun run check:undo`, `bun run check:regenerate`, and `bun run check:first-prose` MUST pass unchanged.

---

## 6. Sandboxed TypeScript World Ruleset Engine (`worldcrafter-dgiq`)

- **Type stripping (zero-WASM, small bundle):**
  - Use a lightweight pure-JS TypeScript type-stripper (verify adding `ts-blank-space` to `app/package.json` — Assumption: `ts-blank-space` installs cleanly via `bun add` and bundles under ~30 KB with Vite; verified by: `bun run build` bundle check in `worldcrafter-dgiq`; fallback if incompatible with a TS syntax feature: small `sucrase` transform-only build).
- **Execution architecture (`app/src/story/rules.ts`):**
  - Compiles each enabled `StoryRule.code` (strip TS types -> wrap as pure function body receiving a frozen `world` facade).
  - Runs inside `createScriptSandbox(RULE_TIMEOUT_MS)` (`app/src/agent/script-sandbox.ts`, default `2_000` ms per rule, `5_000` ms total batch) in the browser, and `inPlaceScriptHost` in CLI/unit tests.
  - **Read-only `world` API passed to rules (JSON-safe RPC or pre-serialized snapshot inside worker):**
    - To keep rule execution fast (avoiding hundreds of round-trip RPC messages per rule!), serialize the active `Story` + precompiled `Chronology` data (or expose batched synchronous helpers built inside the worker from the active story + pure JS copies of `compareEvents` / `worldStateAt` / `sceneWorldContext` — OR expose async RPC calls `world.story()`, `world.stateAt(eventId)`, `world.sceneAt(sceneId)`, `world.compareEvents(a, b)`, `world.span(a, b)` matching `script-host.ts`).
    - *Recommended default:* Expose clean async RPC calls via `script-host.ts` (`getStory`, `stateAt`, `sceneAt`, `compareEvents`, `span`, with host-side memoization of `compileChronology` and `worldStateAt(eventId)` per run!). Host-side memoization makes repeated `stateAt` calls microseconds while reusing `script-sandbox.ts` with zero code duplication of `chronology.ts` into the worker blob!
  - **Output contract:**
    ```ts
    export interface RuleFinding {
      readonly ruleId: string;
      readonly ruleName: string;
      readonly severity: "contradiction" | "warning";
      readonly message: string;
      readonly refs?: readonly Ref[];
      readonly eventId?: EventId;
      readonly sceneId?: string;
      readonly beatId?: string;
    }
    export interface RuleRunError {
      readonly ruleId: string;
      readonly ruleName: string;
      readonly kind: "syntax" | "runtime" | "timeout" | "invalid_return";
      readonly message: string;
    }
    ```
  - **Starter templates (`app/src/story/rule-templates.ts`):** Optional, off-by-default templates writers or agents can add with one click: (1) Co-location check (actor participating in an event with `location` while their `EntityState.location` differs), (2) Held-object check (object participating in an event while `heldBy` someone absent), (3) Canon-anchor prerequisite check.

---

## 7. Pacing Oscilloscope & Counterfactual Engine (`worldcrafter-meyc`)

- **`app/src/story/pacing.ts` (100% pure, deterministic, zero LLM calls):**
  - Walks `activeStory(story).scenes` in telling order using `worldStateAt`, `sceneWorldContext`, and `effectiveSceneLinks`:
    - Per-scene delta breakdown: count of `EntityState` changes, `Count` moves, `DriveTurn`s, `Knowledge` boundaries, `Relationship`/`Membership` changes, `reveals`/`implies`, and `ReaderQuestion` opens/answers inside the scene's depicted events/beats.
    - Flags `zeroDeltaStretches` (default `>= 3` consecutive scenes with zero structural delta), `overduePlants` (planted refs unpaid after N scenes or end of manuscript), `staleQuestions` (`ReaderQuestion` open > N scenes without progress), and `threadGaps` (active `Etude`s or major actors absent for >= N scenes).
- **`app/src/story/counterfactual.ts` (pure, in-memory):**
  - Accepts either an `OpenQuestion` `candidate` ref + optional patch, or any `WriteArgs` / `StoryCommand[]` hypothetical edit.
  - Applies the commands to a cloned `Story` in memory (never touching `StorageAdapter`), runs `storyContradictions`, `runWorldRules` (enabled `StoryRule`s), `analyzePacing`, and `trueOrder` / `toldBefore` disclosure diffs.
  - Returns a structured `CounterfactualReport`:
    - `addedContradictions` / `resolvedContradictions`
    - `addedRuleFindings` / `resolvedRuleFindings`
    - `affectedCanonAnchors` (canon events whose chronology, preconditions, or rule findings changed)
    - `shiftedDisclosures` (records now revealed earlier, later, or no longer revealed)
    - `pacingDelta` (new/resolved zero-delta stretches or broken plant/payoff links)

---

## 8. Epistemic Actor Simulation & Narrative Director (`worldcrafter-cwqk`, `worldcrafter-0tvf`)

- **`app/src/story/actor-sim.ts` (strict epistemic blindfold):**
  - `buildActorContext(story, chronology, { actorId, atEventId, sceneId?, situation })` builds a deterministic prompt packet containing ONLY:
    - The actor's own profile (`name`, `notes`/prose summary) and active `Drive`s (`want`, `stakes`, `method`, live turns).
    - The actor's active `Membership`s, `Relationship`s, `EntityState` (location/status), and `inventory`.
    - Events the actor participated in before `atEventId`, plus `Knowledge` records (`knows` and `believes`, including false `Version`s!) that hold for `actorId` at `atEventId`.
    - Visible co-present actors/objects and the immediate `situation` text.
  - **Hard invariant (tested with adversarial fixtures):** Any `Fact`, `Event`, `Version`, `Knowledge`, `OpenQuestion` answer, or other actor's `Drive` that `actorId` does NOT hold at `atEventId` MUST NOT appear anywhere in the rendered actor packet.
- **`app/src/agent/simulate.ts` (multi-pass Player + GM orchestrator):**
  - **Phase 1 (Players):** Runs one chat call per selected actor (using the configured Brainstorm or Co-author role binding, configurable per run) with `buildActorContext` + structured output contract: `{ intent, action, spokenOrInternal, reasoning, wouldChangeMindIf }`. Runs in parallel with `AbortSignal` support and logs every assembled request for inspection.
  - **Phase 2 (Narrative Director / GM):** Runs one chat call with:
    - All Player outputs from Phase 1.
    - Full author board: `sceneWorldContext` (or story-so-far), unresolved `ReaderQuestion`s, unused `plants`, `Count`s near thresholds, active `Etude`s (with `trajectory` Fronts), upcoming `canon` events, `analyzePacing` warnings, and enabled `StoryRule` names/descriptions.
    - Returns structured `SimulationProposal`:
      - `summary`: what happens when these honest choices collide.
      - `beats`: proposed typed `Beat` drafts (`name`, `summary`, `purpose`, suggested typed `reveals`/`implies`/`withholds`/`plants`/`paysOff`/`pressures`).
      - `retconSuggestions`: optional upstream adjustments if an actor's honest move diverges from a `canon` anchor (e.g., "To make Mara walk into the trap honestly, withhold `fact:ambush` or shift `event:tipoff` later").
  - **No silent canon writes:** `simulate.ts` returns a reviewable proposal. Accepting it in UI (`worldcrafter-0tvf`) commits the new scene / typed beats in one Undoable batch via existing story/passage commands.

---

## 9. Hotspot Serialization

- `story.ts`, `store.ts`, `commands.ts`, `undo/references.ts`, `undo/describe.ts`, `sync/combine/merge.ts`, `trash.ts`, `wiki.ts`, `write-schema.ts`: strictly serialized `worldcrafter-10u4` -> `worldcrafter-zdud` -> `worldcrafter-dgiq` -> `worldcrafter-meyc` -> `worldcrafter-cwqk`.
- `beats.tsx`, `passages-controller.ts`, `passages-model.ts`, `gloss.tsx`, `document-editor.ts`: `worldcrafter-10u4` (model/store) -> `worldcrafter-zdud` (drafting/telling wiring) -> `worldcrafter-vrfy` (Notion-style Plate editor) -> `worldcrafter-0tvf` (simulation UI hooks).
- `DESIGN.md`, `styles.css`, `controls.css`: updated cleanly in `worldcrafter-vrfy` (inline beat headers & card deck), `worldcrafter-dgiq` (Rules view), and `worldcrafter-0tvf` (Simulation UI).

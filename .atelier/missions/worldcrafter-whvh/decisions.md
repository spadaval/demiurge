# Decisions — Mission `worldcrafter-whvh`

Architectural and product forks settled for `worldcrafter-whvh` on 2026-12-28 (revised after round-1 cross-lab plan reviews `1-4kfa` and `1-aq1b`).

---

## Fork 1: Where do Beats live, and where do paragraph anchors live?

- **Option A (keep beats in `annotations` and add ref arrays there):** Keeps History/Undo/Sync inside one `passage_beats` record, but strands beats outside `Story`, `story.json`, `worldStateAt`, `contradictions`, `trace`, `trash`, `wiki` folding, and Co-author `read`/`write`/`check`.
- **Option B (move BOTH `Beat` and `anchors` into `storyRecords`):** Puts Plate block IDs inside the story bible, breaking `data-model-boundaries.md` Boundary 1 and splitting live editor paragraph splits/pastes/undos away from `StoredDocument` saves.
- **Option C (Chosen — `Beat` in `storyRecords`, `anchors` in `passage-beats:<documentId>`, with explicit cross-collection History/Undo/Sync/migration wiring):**
  - Move `Beat` definitions into `storyRecords` (`StoryRecordKind`: `"beat"`, key `beat/<encodedSceneId>/<encodedBeatId>`, ref `beat:<sceneId>/<beatId>`) and beat order onto `Scene.beats?: string[]`, registering `Scene.beats` for item-by-item list merging in `sync/combine/merge.ts` (like `mergeSceneOrder`).
  - Keep `anchors: Record<blockId, beatId | null>` in `passage-beats:<documentId>` using `PASSAGES_SCHEMA_VERSION = 1` (`{ version: 1, beats: [], anchors }`) so `editProse` (`agent/prose-tools.ts`) stays compatible without version breakage.
  - Explicitly update all cross-collection History/Undo/Sync consumers (`undo/undo.ts` `beatsBack` and `isEmptyPassages`, `undo/plan.ts`, `storage/change-log.ts`, `undo/describe.ts`, `undo/agreed.ts`, `workspace/document-session.ts` `SidecarWrites`, `agent/proposals.ts` `proposalSnapshot`, `sync/combine/trial-steps.ts`).
  - Provide ONE shared legacy-beat read projection (`mergeLegacyAnnotationBeats`) and ONE shared atomic write migration (`ensureSceneBeatsMigrated`, respecting tombstones so deletions never resurrect) invoked by every beat-writing path (open editor, closed-scene Co-author `write`, simulation Accept).
- **Amended on 2026-12-28 when `worldcrafter-10u4` landed (lead):** Option C stands, but without tombstones. The tombstone check fails when two updated devices each move the same scene's beats while apart and one deletes a beat, and it would hide beats after a world is taken back to before the move. Instead, moving a scene's beats empties `beats` in the annotation and records the scene in `movedTo`; a beat still in an annotation is one nobody has moved or deleted; and Undo and combining restate older annotation changes as changes to the records. Two cross-lab reviews attacked this and it held. See `architecture.md` section 10.
- **Rationale:** Even accounting for the full History/Undo/Sync wiring cost surfaced in round-1 reviews, promoting `Beat` into `storyRecords` is the only option that makes beats first-class typed nodes across the entire story engine, CLI, and Co-author while preserving Boundary 1 and atomic prose/anchor saves.

## Fork 2: Single Plate editor vs. separate Plate editor per beat vs. nested `beat` Slate container

- **Option A (separate Plate editor per beat):** Creates browser `contenteditable` walls breaking cross-beat selection, smooth arrow keys, Backspace merges, scene-wide Undo, and mounts 15 to 25 Plate instances per scene.
- **Option B (nested `{ type: "beat", children: [...] }` container in `content/schema.ts`):** Puts structure IDs into the content tree, forces `ai_segment` nesting inside `beat`, migrates every stored document, and introduces Slate container-edge bugs.
- **Option C (Chosen — single flat Plate editor + inline `contentEditable={false}` beat headers replacing the margin track at both widths):**
  - Keep `content/schema.ts` flat and unchanged.
  - Replace the left margin beat track at both 4K and Fold widths with inline `contentEditable={false}` Beat Headers above each beat's blocks (explicitly amending `DESIGN.md:344`'s "never move the text" rule for **Both** mode while keeping **Text** mode completely unmoved).
  - Preserve every existing beat behavior from `DESIGN.md:466-481`, add typed spec pills, drag-and-drop + keyboard reordering (including story-log Undo for order-only reorders of unwritten beats), per-beat collapse, and a collapsible `Beats` card deck.
- **Rationale:** Delivers the full Notion-style structural editing UX while keeping continuous prose editing, single-stack Undo, `ai_segment`, `block-edits.ts`, and stored document compatibility intact.

## Fork 3: TypeScript world ruleset stripping, API, async boundary, and CLI execution

- **Option A (bespoke rule DSL):** Adds parser/prompt overhead and hits expressiveness walls.
- **Option B (bundle `typescript` or `ts-blank-space`, which depends on `typescript`):** Bloats the offline PWA cache by megabytes.
- **Option C (async per-call IPC `world.stateAt(eventId)` inside worker):** Forces every rule to be `async`, mismatches `(world) => RuleFinding[]`, and burns IPC round-trip latency inside a 2-second timeout.
- **Option D (Chosen — lazy-loaded `sucrase`, synchronous-in-worker `RuleWorldSnapshot`, async `WorldRulesService`, CLI non-execution guard):**
  - Strip TypeScript syntax with `sucrase` (`transforms: ["typescript"]`) in a lazy dynamic-import chunk loaded only when a world has enabled rules (verified at build time; if gzipped chunk > 200 KB, fall back to plain JS rules with JSDoc types).
  - Pre-serialize a JSON-safe `RuleWorldSnapshot` (plain objects, no `Map`s, preserving `ValueState` certainty/candidates/reasons) once on the host before posting to `script-sandbox.ts`'s isolated Web Worker (`default-src 'none'`, zero storage/network, strict timeout). Inside the worker, rules have ONE synchronous signature: `(world: RuleWorld) => RuleFinding[]`.
  - Keep `storyContradictions(story)` synchronous for all 7 existing callers. Run custom rules asynchronously in an in-memory `WorldRulesService` (holding `findings`, `errors`, `lastRunAt`) that combines cleanly into Continuity UI, sidebar badge, and Co-author `check`.
  - Never run stored rules via `scriptInPlace` in the CLI (`scripts/story.ts`): CLI reports enabled rules as `"not executed outside browser sandbox"`. `scriptInPlace` stays strictly test-only for trusted fixtures.
- **Rationale:** Eliminates the `typescript` bundle bloat, eliminates the CLI privilege-escalation hole, fixes `Map` serialization and sync/async mismatches, and keeps rule execution fast and deterministic.

## Fork 4: Canon Anchors, Fronts, and Pacing/Counterfactual scope

- **Option A (new top-level `CanonAnchor` and `Front` record kinds, plus superseding `worldcrafter-9vtb`):** Adds redundant 9-point record kinds and steps on Sumeet's open decision item `worldcrafter-9vtb`.
- **Option B (Chosen — lightweight optional fields + decoupled diagnostics):**
  - `TimeEvent.canon?: boolean` marks fixed future anchor events; `Etude.trajectory?: string` marks a World Etude's default trajectory (*Front*).
  - `pacing.ts` provides pure deterministic structural signals for Continuity and the Narrative Director.
  - `counterfactual.ts` evaluates explicit hypothetical patches (`WriteArgs` / `StoryCommand[]`) cleanly, separating sync story diffs from async rule execution and distinguishing `ruleErrors`/`skippedRules` from `resolvedRuleFindings`. Standalone `OpenQuestion` downstream-repair automation (`worldcrafter-9vtb`) stays open for Sumeet.
- **Rationale:** Zero unnecessary record bloat, exact hooks for the Director and TS rules, and clean boundaries with open human decisions.

## Fork 5: D&D-style Actor Simulation blindfold & `Fact` default

- **Option A (single prompt for all actors, or passing `Actor.notes` / raw event summaries / open-world `Fact`s):** Causes omniscient bleed, breaks dramatic irony when an actor believes a false `Version`, or leaks unrecorded author secrets.
- **Option B (Chosen — strict actor-only blindfold with closed-world `Fact` default + separate Director notes):**
  - Require an explicit `atEvent` or a scene with a resolved opening event (refuse unplaced scenes cleanly instead of guessing).
  - Follow `learning.ts:278-295` Version precedence: if `actorId` holds a competing `Version` of event `E`, pass ONLY that `Version`'s text and suppress `event.summary`.
  - Strip future `DriveTurn`s (keep only turns strictly before `atEvent`), include only `status === "holds"` `EntityState`/`inventory` (exclude uncertain candidates), exclude `Actor.notes` by default (use `Actor.summary`), and separate actor-visible `situation` from author-only `directorNotes` (passed only to the Narrative Director).
  - **Closed-world default for `Fact`s:** An actor sees only `Fact`s backed by a holding `Knowledge` record for that actor (plus explicit `situation` text). This is a safe simulation default while leaving `worldcrafter-lfyv` open for Sumeet to settle app-wide knowledge propagation.
  - Force `tools: []` and empty chat history on every Player model call regardless of active role profile defaults (`agent/profiles.ts:15-38`).
  - Nothing writes to canon until explicitly accepted by the writer (one Undoable batch) or applied via Co-author.
- **Amended on 2026-12-28 when `worldcrafter-cwqk` landed (lead):** two points changed. (1) Version precedence follows the app's own order in `learning.ts` (`standing`): an explicit `Knowledge` record about the event decides first, then a held `Version`, then having taken part. So a participant who believes a false `Version` still gets only that `Version`, but a character explicitly recorded as knowing the true event gets the truth beside it, as everywhere else in the app. One app, one answer to what a character knows. (2) "Nothing writes to canon until explicitly accepted by the writer" stays true of the engine, which returns a proposal and writes nothing, but the screen has no Accept step: see `notes.md`, "The simulation's Accept step".
- **Rationale:** Guarantees mechanical epistemic isolation across every typed field, prevents tool-assisted spoilers, and turns honest character divergence into actionable upstream retcon advice.

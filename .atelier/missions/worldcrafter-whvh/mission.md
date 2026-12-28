---
schema: atelier.mission
schema_version: 3
id: worldcrafter-whvh
title: "Executable Story Spec: Typed Beats, Notion-Style Beat Editor, World Rules, and Simulation Tools"
status: open
labels: []
lead: null
planners:
- f04ea4ed-23e6-4a4a-adf5-843f0680e0a0
ready: null
created_at: 2026-12-28T06:56:22.167Z
---

## Why

Sumeet set this direction on 2026-12-28 after reflecting on how Demiurge has shifted from plain-text fiction writing into a CRPG-inspired proto-story-engine where agents make structured state feel as easy as plain text:
- He asked for a custom-built executable specification model for stories ("TLA+ for stories", neither a lossless prose AST nor a passive whiteboard diagram) where prose remains free inside a non-local behavioral contract, and confirmed on 2026-12-28: *"So, we have a plan, then? This editor rework, make beats strongly typed, document the TLA+ concept."* and *"Let's include the TS rules, and the D&D-style generation tools as well. Create a mission with all of this, get reviews, then spin up a Fable thread to implement."*

Four concrete gaps currently hold Demiurge back from that model:

1. **The spec-vs-prose boundary is undocumented and stale.** `docs/philosophy.md` is 16 lines from November 2026 and never mentions the story model. `docs/rebuild/story-model.md` still carries a stale top banner saying it no longer sets product direction, even though its lower sections describe the December world-state engine. Neither doc records the Local vs. Non-Local anti-overmodelling line (model commitments that constrain other scenes; keep local tone, ambiguity, and surface wording in prose; treat subtext as the gap between model truth and `implies`/`withholds`).
2. **Beats are untyped text trapped in document annotations.** `Beat` records live in `StorageAdapter.annotations` (`passage-beats:<documentId>`) with free-text `learns` and `holdsBack` strings (`app/src/app/passages-model.ts`). They are invisible to `storyRecords`, `worldStateAt`, `sceneCheck`, `contradictions`, `trace`, and the co-author tools. In the editor, beats hang in a separate margin track rather than offering inline Notion-style beat headers, drag-and-drop card reordering, and collapsible zoom-up-a-level editing inside the single Plate editor.
3. **World laws live in opaque strings.** Every contradiction check in `app/src/story/contradictions.ts` is hardcoded. World-specific rules (magic costs, travel-time bounds, co-location, institutional authority) live in plain-text `Fact.text` and `WorldEntity.notes`, and `TimeEvent` has no `tags` or `location` for rules to inspect.
4. **No forward simulation or backward counterfactual/pacing tooling.** Demiurge computes epistemic state per scene (`worldStateAt`, `sceneWorldContext`), but has no epistemically blindfolded actor simulation ("Play actor X"), no Narrative Director (GM) pass combining honest character moves with unresolved promises, clocks, Fronts, and canon anchors, no deterministic pacing oscilloscope, and no counterfactual "what breaks if I change X?" evaluator.

## Outcome

Demiurge acts as a gradual, executable behavioral spec ("TLA+ for stories") paired with an uninterrupted writing page and agent-driven simulation tools, working cleanly on both target screens (4K desktop `3840x2160` and Galaxy Z Fold 7 inner display `875x915`):

- **One clear written philosophy:** `docs/philosophy.md`, `docs/rebuild/story-model.md`, and `PRODUCT.md` state the executable behavioral-spec model, the Local vs. Non-Local razor, gradual opt-in formalization, and how subtext and divergent character perception map onto `implies`, `withholds`, `Version`, and `Knowledge` without reducing prose to an AST.
- **First-class typed beats:** `Beat` lives in `storyRecords` with optional typed refs (`depicts`, `pressures`, `reveals`, `implies`, `withholds`, `plants`, `paysOff`) while keeping plain-text beats valid for local mood beats. `TimeEvent` supports optional `tags`, `location`, and `canon`; `Scene` supports optional `reliesOn`; `Etude` supports optional `trajectory` (Fronts). Beats roll up into `worldStateAt`, `sceneCheck`, `contradictions`, `trace`, `layers/bible`, and Co-author tools, while `blockId -> beatId` anchors stay in the document sidecar and legacy annotation beats migrate cleanly.
- **Notion-style beat UX in one Plate editor:** Keeping the flat content schema untouched, scenes render inline `contentEditable={false}` beat headers above each beat's blocks showing title, drag handle (reordering beat + prose in one Undo), collapse toggle, typed link pills, and Draft/Regenerate controls. `Beats` view zooms up a level into a collapsible drag-and-drop card deck; `Text` view hides all beat chrome for a clean Obsidian & Bone book page.
- **Pure sandboxed TypeScript world rulesets:** Writers and the Co-author define `StoryRule` records in `storyRecords` (`(world) => RuleFinding[]`) written in TypeScript, type-stripped and executed inside Demiurge's existing zero-network, zero-storage Web Worker sandbox (`script-sandbox.ts`). Rule findings surface in Continuity/Contradictions and Co-author `check`, with optional starter templates (such as co-location and held-object checks).
- **Structural pacing oscilloscope and counterfactual checks:** Pure offline modules compute scene-by-scene state/knowledge deltas (flagging zero-delta stretches), plant-to-payoff distances, open-question aging, and thread gaps (`pacing.ts`), and evaluate hypothetical patches or `OpenQuestion` candidates in memory to report exact broken/resolved invariants, custom rule findings, and affected `canon` anchors (`counterfactual.ts`).
- **D&D-style character simulation and Narrative Director pass:** An epistemically blindfolded actor simulator (`actor-sim.ts`) gives each actor only what they know, believe, hold, and want (verified against spoiler leaks). A multi-pass orchestrator (`simulate.ts`) runs honest actor turns followed by a Narrative Director (GM) pass that combines those moves with unresolved reader questions, unused plants, `Count` clocks, active `Etude` Fronts, `canon` anchors, and pacing diagnostics, exposed both as a Co-author tool and inside "What happens next" / Scene tools to produce reviewable typed beats or upstream retcon options.

## Success criteria

1. **Documentation alignment (`worldcrafter-fo4x`):** `docs/philosophy.md`, `docs/rebuild/story-model.md` (with its stale top banner removed), and `PRODUCT.md` clearly document the executable behavioral-spec model, Local vs. Non-Local boundary, gradual formalization, and subtext mapping, with zero internal contradictions across those three files. `cd app && bun run check` passes.
2. **Typed Beat and spec-extension data layer (`worldcrafter-10u4`):** `Beat` (`StoryRecordKind`: `"beat"`), `Scene.beats`, `Scene.reliesOn`, `TimeEvent.tags`, `TimeEvent.location`, `TimeEvent.canon`, and `Etude.trajectory` are defined, parsed, command-backed, and registered in all 9 mandatory registration points (`story.ts`, `store.ts`, `undo/references.ts`, `undo/describe.ts`, `sync/combine/merge.ts`, `trash.ts`, `commands.ts`, `wiki.ts`, read/query helpers). Legacy `annotations` beats (`passage-beats:<documentId>`) read and migrate lazily without losing anchors or breaking untouched worlds. `bun scripts/combine-trial.ts` (with deletions) and `bun scripts/sync-builds-trial.ts` against base `master` (`d2b622d0`) prove: (a) pre-feature two-way interop on untouched worlds, and (b) clean fail-closed reload boundary on old builds once new kinds/fields are written, with lossless reopen on the updated build.
3. **Engine, tracing, and Co-author integration (`worldcrafter-zdud`):** Typed beat links roll up in beat order into `learning.ts`, `sceneCheck`, `sceneWorldContext`, `layers/bible.ts`, and `contradictions.ts` (catching intra-scene beat chronology/reveal inversions and unmet `Scene.reliesOn`). `trace.ts` pinpoints affected beats and their anchored paragraphs. `beat-drafting.ts` and `beat-telling.tsx` operate on `storyRecords` beats without regressing bidirectional beat/prose sync. Co-author `write`, `read`, `search`, and `check` support beats and the new fields while keeping serialized prompt + tool schema overhead compact (`<= 16,500` chars measured by `eval-coauthor.ts --measure-only`).
4. **Notion-style Beat Editor in single Plate editor (`worldcrafter-vrfy`):** Inline `contentEditable={false}` beat headers render inside the single Plate editor without altering `content/schema.ts` or stored document trees. Drag-and-drop (and keyboard reorder) moves beat + anchored prose in one Undo batch; collapsing beats hides their prose in place; `Beats` view acts as a draggable card deck over typed beats; `Text` view renders a clean book page with zero beat chrome. `bun run check:arrows`, `bun run check:undo`, `bun run check:regenerate`, `bun run check:first-prose`, and `bun run shots <dir>` pass on 4K (`3840x2160`) and Z Fold (`875x915`) with visual screenshot inspection.
5. **Custom TypeScript world rulesets (`worldcrafter-dgiq`):** `StoryRule` (`StoryRecordKind`: `"rule"`) is registered across all 9 mandatory points and passes sync/combine trials. Pure TypeScript rules execute inside the isolated Web Worker sandbox (`script-sandbox.ts`) with runtime type-stripping, zero network/storage access, timeout enforcement, and fail-safe `rule_error` reporting (verified by extended `bun run check:script`). Starter rule templates (including co-location and held-object checks) work out of the box, rule findings appear in Continuity/Contradictions and Co-author `check`, and writers/agents can create, toggle, edit, and test rules from the World Rules UI and Co-author tools.
6. **Pacing oscilloscope and counterfactual evaluator (`worldcrafter-meyc`):** `app/src/story/pacing.ts` deterministically reports per-scene structural deltas, zero-delta stretches, plant-to-payoff distances, open-question aging, and thread gaps. `app/src/story/counterfactual.ts` evaluates candidate answers or hypothetical `WriteArgs` patches on an in-memory world copy and reports exact newly broken/resolved contradictions, custom TS rule findings, shifted disclosures, affected `canon` anchors, and pacing deltas without mutating stored data. Both are exposed in UI diagnostics and Co-author tools.
7. **Epistemic actor simulator and Narrative Director engine (`worldcrafter-cwqk`):** `app/src/story/actor-sim.ts` constructs actor-only epistemic packets proven by unit tests never to leak concealed facts, other actors' private beliefs, or future events. `app/src/agent/simulate.ts` executes Player turns + GM/Director turn over existing provider/role bindings with Stop cancellation, full request inspection/logging, and zero silent canon mutation. Co-author exposes the simulation tool cleanly.
8. **Simulation UI and assembled verification (`worldcrafter-0tvf`):** Writers can trigger a D&D-style actor + Director simulation from "What happens next" and Scene tools, inspect each actor's blindfolded reasoning and the Director's proposed beats or retcon suggestions, and accept proposed beats into a scene in one Undoable batch (or discard). On assembled `master`, `cd app && bun run check`, `bun run build`, `bun run check:script`, `bun run check:arrows`, `bun run check:undo`, `bun run check:regenerate`, `bun run check:first-prose`, `bun run check:co-author`, `bun run check:sync`, `combine-trial.ts`, `sync-builds-trial.ts`, and `bun run shots` (4K and Z Fold) all pass, plus a fresh read-only agent walkthrough of the new Beat Editor, Rules UI, and Simulation flow reports no blockers.

**For Sumeet to judge:** Whether inline typed beat headers + drag-and-drop/collapsible `Beats` view feel smooth without disturbing pure prose flow on 4K and Z Fold 7, whether writing/editing TS world rules feels ergonomic, and whether the blindfolded actor + Narrative Director simulation produces genuinely surprising, in-character scene proposals on a complex multi-actor story.

**Not proven when this closes:**
- **In-browser full TypeScript type-checking of user rules:** Browser execution strips TypeScript syntax for fast, small bundles (`~25 KB`, zero WASM); syntax/runtime errors are reported cleanly, while full static `tsc` type-checking of rules is not bundled into the browser app.
- **Automated live paid-model quality benchmarks of D&D simulation outputs:** Engine correctness, epistemic blindfolding, request assembly, cancellation, and UI flows are tested deterministically with stub models and unit/browser suites; judging creative story quality on a real 30+ scene manuscript remains for Sumeet in live use.
- **Playable Story Trees wired to the World bible:** Story Trees remain isolated from the bible in this mission.
- **Silent reads of new record kinds on older builds (`d2b622d0`):** Older devices fail closed with the reload prompt once a world writes `beat`, `rule`, or the new `event`/`scene`/`etude` fields.

## Scope

In dependency order (strictly serialized on `story.ts`/`store.ts`/`write-schema.ts`, editor components, and `DESIGN.md`/`styles.css`):

1. **Unblocked (Docs):** Document executable behavioral-spec philosophy, Local vs. Non-Local boundary, and update `story-model.md` (`worldcrafter-fo4x`).
2. **Walking Skeleton (Schema):** Promote `Beat` to `storyRecords` with typed links, and add `TimeEvent.tags`/`location`/`canon`, `Scene.reliesOn`, and `Etude.trajectory` (`worldcrafter-10u4`).
3. **Delivery (Engine + Co-author):** Wire typed beats and `reliesOn` into `worldStateAt`, `sceneCheck`, `contradictions`, `trace`, `layers/bible`, `beat-drafting`/`beat-telling`, and Co-author tools (`worldcrafter-zdud`, after `worldcrafter-10u4`).
4. **Delivery (Editor UX):** Build Notion-style inline typed beat headers, drag-and-drop reordering, and collapsible `Beats` view in the single Plate editor (`worldcrafter-vrfy`, after `worldcrafter-zdud`).
5. **Delivery (World Rules):** Add `StoryRule` records and pure sandboxed TypeScript world ruleset runner, Rules UI, starter templates, and Co-author integration (`worldcrafter-dgiq`, after `worldcrafter-10u4`, `worldcrafter-zdud`).
6. **Delivery (Diagnostics & Counterfactuals):** Add deterministic pacing oscilloscope and counterfactual world-change evaluator (`worldcrafter-meyc`, after `worldcrafter-zdud`, `worldcrafter-dgiq`).
7. **Delivery (Simulation Engine):** Build epistemically blindfolded actor simulator and Narrative Director multi-pass engine + Co-author tool (`worldcrafter-cwqk`, after `worldcrafter-zdud`, `worldcrafter-meyc`).
8. **Delivery & Verification (Simulation UI + Assembled Checks):** Wire D&D simulation pass into "What happens next" and Scene tools, and run full end-to-end verification (`worldcrafter-0tvf`, after `worldcrafter-vrfy`, `worldcrafter-cwqk`).

**Explicitly out of scope:**
- Converting `beat` into a nested Slate container node inside `content/schema.ts` (we keep the flat content tree and sidecar `anchors` map; see [decisions.md](decisions.md)).
- Imperative or state-mutating world rules (rules are strictly pure read-only checkers; no Twine-style inline passage code).
- Connecting Story Trees (`app/src/trees/`) to the World bible or building a playable game runtime (`worldcrafter-okm8`).
- Bundling the full TypeScript compiler (`tsc`) into the browser app.
- Resolving the unrelated sync history backlog (`worldcrafter-giw1` / `worldcrafter-9xrl` / `worldcrafter-ezlm`) or Scratchpad `Process` migration (`worldcrafter-qltf`).

Details live in [decisions.md](decisions.md), [design.md](design.md), and [architecture.md](architecture.md).

## Authority

Sumeet decided on 2026-12-28:
- Frame Demiurge's story model explicitly as an executable behavioral spec ("TLA+ for stories": neither an AST of prose nor an inert whiteboard diagram) governed by the Local vs. Non-Local boundary and gradual formalization.
- Promote beats to strongly typed records in the story bible (keeping typed links optional per beat so local mood beats stay light) and rework the scene editor to a Notion-style beat experience inside the single Plate editor.
- Support custom TypeScript world rulesets and D&D-style simulation tools (blindfolded character agents + Narrative Director pass) in this mission.
- Plan, review, merge the mission, and spin up a Claude Fable 5.2 lead thread to implement it.

**Irreversible steps that wait for Sumeet:**
- Running D1 migrations (`app/migrations/`) or modifying live Cloudflare production data.
- Deploying to production if any check fails or if sync compatibility regresses.
- Renaming persisted IndexedDB, localStorage, or lock keys (`AGENTS.md`).
- Committing any private story text or credentials into this public repository.

**Off-limits shortcuts:**
- Never run a dev server or watch command (`vite`, `bun --watch`).
- Never allow user/agent world rules to mutate storage, read `localStorage`/IndexedDB, or make network calls.
- Never allow `actor-sim.ts` to pass concealed facts, other actors' private beliefs, or future events to a simulated actor.
- Never use `any` or silent type-error suppressions (`AGENTS.md`).
- Follow Sumeet's model-by-role rules: Claude Fable 5.2 leads Claude Opus 5.6 implementers; Gemini 4 Neon reviews (or GPT-6.3 Astra / fresh cross-lab reviewer when unavailable). Push `master` after `atelier merge` (`git push origin master`) when all checks pass.

## Result

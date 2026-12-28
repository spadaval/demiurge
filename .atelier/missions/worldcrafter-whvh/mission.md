---
schema: atelier.mission
schema_version: 3
id: worldcrafter-whvh
title: "Executable Story Spec: Typed Beats, Notion-Style Beat Editor, World Rules, and Simulation Tools"
status: open
labels: []
lead: mcp:launch:082053e945cb760035cddc90ec128ed8eeb2aee0a3c8191b2808ba558886520f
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
2. **Beats are untyped text trapped in document annotations.** `Beat` records live in `StorageAdapter.annotations` (`passage-beats:<documentId>`) with free-text `learns` and `holdsBack` strings (`app/src/app/passages-model.ts`). They are invisible to `storyRecords`, `worldStateAt`, `sceneCheck`, `contradictions`, `trace`, and the co-author tools. In the editor, beats hang in a separate margin track on wide screens rather than offering inline Notion-style beat headers, drag-and-drop card reordering, and collapsible zoom-up-a-level editing inside the single Plate editor.
3. **World laws live in opaque strings.** Every contradiction check in `app/src/story/contradictions.ts` is hardcoded. World-specific rules (magic costs, travel-time bounds, co-location, institutional authority) live in plain-text `Fact.text` and `WorldEntity.notes`, and `TimeEvent` has no `tags` or `location` for rules to inspect.
4. **No forward simulation or backward counterfactual/pacing tooling.** Demiurge computes epistemic state per scene (`worldStateAt`, `sceneWorldContext`), but has no epistemically blindfolded actor simulation ("Play actor X"), no Narrative Director (GM) pass combining honest character moves with unresolved promises, clocks, Fronts, and canon anchors, no deterministic pacing signals, and no explicit-patch counterfactual evaluator.

## Outcome

Demiurge acts as a gradual, executable behavioral spec ("TLA+ for stories") paired with an uninterrupted writing page and agent-driven simulation tools, working cleanly on both target screens (4K desktop `3840x2160` and Galaxy Z Fold 7 inner display `875x915`):

- **One clear written philosophy:** `docs/philosophy.md`, `docs/rebuild/story-model.md`, and `PRODUCT.md` state the executable behavioral-spec model, the Local vs. Non-Local razor, gradual opt-in formalization, and how subtext and divergent character perception map onto `implies`, `withholds`, `Version`, and `Knowledge` without reducing prose to an AST.
- **First-class typed beats and spec extensions:** `Beat` lives in `storyRecords` with optional typed refs (`depicts`, `pressures`, `reveals`, `implies`, `withholds`, `plants`, `paysOff`, `reliesOn`) and optional `flashback` while keeping plain-text beats valid for local mood beats. `TimeEvent` supports optional `tags`, `location`, and `canon`; `Scene` supports optional `reliesOn`; `Etude` supports optional `trajectory` (Fronts). Ordered beat links feed `worldStateAt`, `beatWorldContext`, `sceneCheck`, `questionState`, `unusedSetUps`, `contradictions`, `trace`, `layers/bible`, and Co-author tools. `blockId -> beatId` anchors remain atomic with prose in `passage-beats:<documentId>` (preserving History paragraph restoration, Undo, `editProse`, and item-by-item sync merge of `Scene.beats`), and every read/write path handles legacy annotation beats consistently.
- **Notion-style beat UX in one Plate editor:** Keeping the flat content schema untouched, inline `contentEditable={false}` beat headers replace the margin track at both widths, preserving every existing beat state and keyboard shortcut from `DESIGN.md:466-481` while adding typed link pills, drag-and-drop reordering (including order-only Undo for unwritten beats), per-beat collapse, a collapsible `Beats` card deck, and an uninterrupted `Text` page.
- **Pure sandboxed TypeScript world rulesets:** Writers and the Co-author define `StoryRule` records (`(world: RuleWorld) => RuleFinding[]`) written in TypeScript, stripped via lazy-loaded `sucrase` and executed inside Demiurge's existing zero-network, zero-storage Web Worker sandbox (`script-sandbox.ts`) over a pre-serialized JSON-safe `RuleWorldSnapshot`. Synchronous `storyContradictions` stays fast for all 7 existing callers, while an async `WorldRulesService` feeds Continuity, the World Rules page, and Co-author `check`. The CLI never executes untrusted stored rules in-process.
- **Structural pacing signals and explicit-patch counterfactuals:** Pure `pacing.ts` computes per-scene structural deltas, zero-delta stretches, unpaid plants, aging questions, and thread gaps (for Continuity diagnostics and the Narrative Director's board). `counterfactual.ts` evaluates explicit hypothetical patches on an in-memory world copy, separating synchronous story diffs from async rule execution and distinguishing `ruleErrors`/`skippedRules` from resolved findings.
- **D&D-style character simulation and Narrative Director pass:** An epistemically blindfolded actor simulator (`actor-sim.ts`) constructs an actor-only packet (respecting `Version` precedence, stripping future drive turns and uncertain inventory, excluding unrestricted author notes by default, using closed-world `Fact` filtering, and sending zero tools). A multi-pass orchestrator (`simulate.ts`) runs honest actor turns followed by a Narrative Director (GM) pass combining those moves with unresolved promises, clocks, active Fronts, canon anchors, and pacing signals, exposed in Co-author and inside "What happens next" / Scene tools to produce reviewable typed beats or upstream retcon options.

## Success criteria

1. **Documentation alignment (`worldcrafter-fo4x`):** `docs/philosophy.md`, `docs/rebuild/story-model.md` (with its stale top banner removed), and `PRODUCT.md` clearly document the executable behavioral-spec model, Local vs. Non-Local boundary, gradual formalization, and subtext mapping, with zero internal contradictions across those three files. `cd app && bun run check` passes.
2. **Spec extensions on existing records (`worldcrafter-8xec`):** `TimeEvent.tags`/`location`/`canon`, `Scene.reliesOn`, and `Etude.trajectory` are defined, parsed, command-backed, and registered across all mandatory storage, Undo, Trash, cascade, article-folding, read/query, and `proposalSnapshot` points. Untouched worlds write zero new keys. Parameterized `scripts/sync-builds-trial.ts` retains `405ec020` coverage and verifies `d2b622d0` untouched two-way interop plus clean post-feature fail-closed reload.
3. **Typed Beat migration, History, Undo, and Sync (`worldcrafter-10u4`):** `Beat` (`StoryRecordKind`: `"beat"`, key `beat/<encodedSceneId>/<encodedBeatId>`, ref `beat:<sceneId>/<beatId>`) and `Scene.beats` are registered across all 9 mandatory points PLUS History/Undo/Sync (`undo/undo.ts` `beatsBack` & `isEmptyPassages`, `undo/plan.ts` cross-collection beat+anchor coupling, `storage/change-log.ts` anchor splitting with `beats: []`, `undo/describe.ts`, `undo/agreed.ts`, `agent/prose-tools.ts` v1 preservation, `workspace/document-session.ts` atomic `SidecarWrites` + `Scene.beats`, `sync/combine/merge.ts` item-by-item `Scene.beats` merge, `agent/proposals.ts` `proposalSnapshot` omitting empty `beats`). One shared read projection and one shared `ensureSceneBeatsMigrated` write path handle legacy beats across open editors, closed-scene Co-author writes, simulation accepts, and offline sync merges without resurrecting deletions. `docs/rebuild/history.md` and `docs/rebuild/sync.md` are updated. `trial-steps.ts` exercises migrated beats, `Scene.beats`, and anchors; `combine-trial.ts` sweeps pass with zero new failures beyond pre-existing `worldcrafter-dgc0` (seed 986, explicitly documented), and `sync-builds-trial.ts` verifies `d2b622d0` interop and fail-closed reload.
4. **Ordered beat roll-up, tracing, and Co-author integration (`worldcrafter-zdud`):** `effectiveSceneLinks` and ordered per-beat `beatWorldContext` / `toldBeforeBeat` feed `learning.ts`, `scene-check.ts`, `world-state.ts`, `scene-evidence.ts`, `story.ts:questionState`, `threads.ts:unusedSetUps`, `queries.ts`, `layers/bible.ts`, and `beat-drafting.ts` (so Beat 1 never leaks Beat 3's reveal). `storyContradictions` catches intra-scene beat chronology inversions (unless `flashback: true`), intra-scene plant/reveal inversions, and unmet `reliesOn` (`Ref`-based). `trace.ts` pinpoints affected beats and anchored blocks. `beat-drafting.ts` and `beat-telling.tsx` work over `storyRecords` beats. Co-author `write`, `read`, `search`, and `check` support beats and the new fields, keeping total serialized prompt + tool schema overhead `<= 16,500` chars (`eval-coauthor.ts --measure-only`, explicit mission-end ceiling across all items).
5. **Notion-style Beat Editor in single Plate editor (`worldcrafter-vrfy`):** Inline `contentEditable={false}` beat headers replace the margin track at both widths without changing `content/schema.ts`, preserving every existing beat state and shortcut in `DESIGN.md:466-481` while adding typed link pills + picker, drag-and-drop and keyboard reordering (including Undo/Redo of order-only unwritten beat reorders), per-beat collapse, `Beats` card deck, and chrome-free `Text` mode. Extended headless Chrome checks (`check:arrows`, `check:undo`, plus a dedicated beat-editor browser trial) exercise a beat-seeded scene (written, collapsed, unwritten beats, AI text, unanchored prose) on both `3840x2160` and `875x915` with touch; `bun run shots <dir>` inspects both screens with dedicated beat-editor fixtures.
6. **Sandboxed TypeScript World Rules engine (`worldcrafter-dgiq`):** `StoryRule` (`StoryRecordKind`: `"rule"`) is registered across all 9 mandatory points + `proposalSnapshot` + sync/combine trials. `app/src/story/rules.ts` uses lazy-loaded `sucrase` (`transforms: ["typescript"]`, measured chunk size reported in Report; fallback to plain JS with JSDoc if > 200 KB gzipped) and an injected `RuleSandbox` (browser: `script-sandbox.ts`; tests: `scriptInPlace` on trusted fixtures only) executing synchronous-in-worker `(world: RuleWorld) => RuleFinding[]` rules over a pre-serialized JSON-safe `RuleWorldSnapshot` (no `Map`s; preserves `ValueState` certainty/candidates/reasons). `storyContradictions` stays synchronous; async `WorldRulesService` caches `(findings, errors, lastRunAt)` in memory. CLI (`scripts/story.ts`) lists enabled rules as `"not executed outside browser sandbox"` and never runs stored rules in-process (verified by CLI test with an infinite-loop rule). Starter templates (co-location, held-object, canon-anchor check) pass through the real browser bridge. Co-author `write`/`read`/`search`/`check` document the `RuleWorld` API and keep total prompt + tool overhead `<= 16,500` chars. Extended `bun run check:script` verifies network/storage/DOM isolation and loop termination in headless Chrome.
7. **World Rules UI & Continuity integration (`worldcrafter-oblq`):** World Rules page (toggle, code editor, Run/Test, Add starter rule, Delete/Undo) and Continuity integration combining sync `storyContradictions` + async `WorldRulesService` findings/errors ship following `DESIGN.md`, with explicit `shots.ts` fixtures passing on 4K and Z Fold.
8. **Pacing signals & explicit-patch counterfactual evaluator (`worldcrafter-meyc`):** Pure `app/src/story/pacing.ts` reports per-scene structural deltas, zero-delta stretches, unpaid plants, aging questions, and thread gaps. `app/src/story/counterfactual.ts` separates sync `evaluateStoryDiff` from async `evaluateCounterfactual` (applying an explicit `WriteArgs` / `StoryCommand[]` patch in memory, distinguishing `ruleErrors`/`skippedRules` from `resolvedRuleFindings`, and reporting `affectedCanonAnchors`, `shiftedDisclosures`, and `pacingDelta`). Exposed in Continuity/Pacing diagnostics and Co-author `check`/`run` helpers within the `<= 16,500` char ceiling; leaves `worldcrafter-9vtb` open for Sumeet.
9. **Epistemic actor simulator & Narrative Director engine (`worldcrafter-cwqk`):** `app/src/story/actor-sim.ts` requires an explicit `atEvent` or placed scene (refusing unplaced scenes cleanly), applies `learning.ts` Version precedence (suppressing raw event summaries when the actor believes a competing `Version`), strips future `DriveTurn`s, includes only `status === "holds"` state/inventory, applies a closed-world default for `Fact`s lacking `Knowledge` records (documented and tested; `worldcrafter-lfyv` stays open), excludes `Actor.notes` by default, and separates actor-visible `situation` from author-only `directorNotes`. `app/src/agent/simulate.ts` runs Player calls with `tools: []` and empty chat history followed by a Narrative Director pass over existing provider/role bindings with `AbortSignal` cancellation, stored inspectable requests, and zero silent canon writes. Co-author exposes `simulate` within the `<= 16,500` char ceiling. Outgoing `LlmRequest` tests verify every isolation rule.
10. **Simulation UI (`worldcrafter-0tvf`):** "What happens next" and Scene tools expose **Simulate** (actor chips, actor-visible situation field, author-only Director notes field, Run/Stop, request links, expandable blindfolded actor moves, editable Director typed beats + retcon suggestions, Regenerate Director, Accept in one Undo batch, Discard), with `shots.ts` fixtures on 4K and Z Fold, and updated `PRODUCT.md` / `DESIGN.md`.
11. **Assembled verification (`worldcrafter-2qic`):** On assembled `master`, `cd app && bun run check`, `bun run build`, `bun run check:script`, `bun run check:arrows`, `bun run check:undo`, `bun run check:regenerate`, `bun run check:first-prose`, `bun run check:co-author <dir>`, `bun run check:sync <dir>`, the new beat-editor browser trial, `combine-trial.ts` (ordinary + deletion sweeps with zero new failures beyond `worldcrafter-dgc0`), `sync-builds-trial.ts` (both `405ec020` and `d2b622d0` suites), `eval-coauthor.ts --measure-only` (`<= 16,500` chars), and `bun run shots <dir>` (4K and Z Fold, visually inspected) all pass, plus a fresh read-only agent walkthrough of the Beat Editor, Rules UI, and Simulation flow reports no blockers.

**For Sumeet to judge:** Whether inline typed beat headers + drag-and-drop/collapsible `Beats` view feel smooth without disturbing pure prose flow on 4K and Z Fold 7, whether writing/editing TS world rules feels ergonomic, and whether the blindfolded actor + Narrative Director simulation produces genuinely surprising, in-character scene proposals on a complex multi-actor story.

**Not proven when this closes:**
- **In-browser full TypeScript static type-checking of rules:** Browser execution strips TypeScript syntax via lazy-loaded `sucrase` (no bundled `typescript` compiler); syntax and runtime errors are reported cleanly, while static type-checking is not run in-browser.
- **Free-text spoiler scanning in actor simulation:** Typed records (`Fact`, `Event`, `Version`, `Knowledge`, `DriveTurn`, `EntityState`, `tools`) are mechanically filtered and tested, but free-text prose typed by the writer into `situation` or `Actor.summary` is not semantically parsed for accidental spoilers.
- **Live paid-model accuracy on new Co-author schemas (`beats`, `rules`, `simulate`) and creative simulation quality:** Deterministic schema/round-trip/stub-LLM tests and `--measure-only` char budgets run automatically; live paid-model `eval-coauthor.ts` runs and creative story-quality judgment on a long-form manuscript remain for Sumeet.
- **Playable Story Trees wired to the World bible:** Story Trees remain isolated from the bible in this mission.
- **Silent reads of new record kinds on older builds (`d2b622d0`):** Older devices fail closed cleanly with the reload prompt once a world writes `beat`, `rule`, or the new optional fields.

## Scope

In dependency order (strictly serialized on schema/storage/sync hotspots, editor components, and `DESIGN.md`/`styles.css`):

1. **Unblocked (Docs):** Document executable behavioral-spec philosophy, Local vs. Non-Local boundary, and update `story-model.md` (`worldcrafter-fo4x`).
2. **Unblocked (Spec Fields Enabler):** Add `TimeEvent.tags`/`location`/`canon`, `Scene.reliesOn`, and `Etude.trajectory` with registrations, `proposalSnapshot`, and parameterized `sync-builds-trial.ts` (`worldcrafter-8xec`).
3. **Walking Skeleton (Typed Beats + History/Undo/Sync):** Promote `Beat` to `storyRecords` with shared legacy migration and full History/Undo/Sync integration (`worldcrafter-10u4`, after `worldcrafter-8xec`).
4. **Delivery (Beat Engine + Co-author):** Wire ordered beat visibility, roll-ups, intra-scene checks, surgical `trace`, drafting/telling, and Co-author tools (`worldcrafter-zdud`, after `worldcrafter-10u4`).
5. **Delivery (Editor UX):** Build Notion-style inline typed beat headers, drag-and-drop reordering, collapsible `Beats` view, and beat-seeded browser trials (`worldcrafter-vrfy`, after `worldcrafter-zdud`).
6. **Delivery (TS Rules Engine):** Add `StoryRule` records, lazy `sucrase` + sandboxed `RuleWorldSnapshot` runner, async `WorldRulesService`, starter templates, CLI non-execution guard, Co-author rule tools, and `check:script` isolation test (`worldcrafter-dgiq`, after `worldcrafter-zdud`).
7. **Delivery (Rules UI):** Build World Rules page and Continuity custom-rule findings integration (`worldcrafter-oblq`, after `worldcrafter-dgiq`).
8. **Delivery (Pacing & Counterfactuals):** Add deterministic `pacing.ts` signals and explicit-patch `counterfactual.ts` evaluator (`worldcrafter-meyc`, after `worldcrafter-zdud`, `worldcrafter-dgiq`).
9. **Delivery (Simulation Engine):** Build epistemically blindfolded `actor-sim.ts` and multi-pass `simulate.ts` + Co-author tool (`worldcrafter-cwqk`, after `worldcrafter-zdud`, `worldcrafter-meyc`).
10. **Delivery (Simulation UI):** Wire D&D simulation pass into "What happens next" and Scene tools (`worldcrafter-0tvf`, after `worldcrafter-vrfy`, `worldcrafter-cwqk`).
11. **Verification:** Run full assembled verification and fresh read-only usability walkthrough (`worldcrafter-2qic`, after `worldcrafter-0tvf`, `worldcrafter-oblq`).

**Explicitly out of scope:**
- Converting `beat` into a nested Slate container node inside `content/schema.ts` (we keep the flat content tree and sidecar `anchors` map; see [decisions.md](decisions.md)).
- Imperative or state-mutating world rules, or executing stored world rules in-process in the CLI.
- Connecting Story Trees (`app/src/trees/`) to the World bible (`worldcrafter-okm8`).
- Bundling the full TypeScript compiler (`typescript`) into the browser app.
- Closing human-decision backlog items `worldcrafter-lfyv` (knowledge transmission defaults across the whole app) or `worldcrafter-9vtb` (proposing downstream repairs after a change), or resolving unrelated sync/process items (`worldcrafter-giw1`, `worldcrafter-dgc0`, `worldcrafter-qltf`).

Details live in [decisions.md](decisions.md), [design.md](design.md), and [architecture.md](architecture.md).

## Authority

Sumeet decided on 2026-12-28:
- Frame Demiurge's story model explicitly as an executable behavioral spec ("TLA+ for stories": neither a prose AST nor an inert diagram) governed by the Local vs. Non-Local boundary and gradual formalization.
- Promote beats to strongly typed records in the story bible (keeping typed links optional per beat so local mood beats stay light) and rework the scene editor into a Notion-style beat experience inside the single Plate editor.
- Include custom TypeScript world rulesets and D&D-style simulation tools (blindfolded character agents + Narrative Director pass) in this mission.
- Plan, review, merge the mission, and spin up a Claude Fable 5.2 lead thread to implement it.

**Planner inferences included under "all of this" (easy to strike or narrow by amendment):**
- `Scene.reliesOn` / `Beat.reliesOn` (`Ref`-based prerequisites), deterministic `pacing.ts` signals (feeding the Narrative Director's GM board and Continuity), and explicit-patch `counterfactual.ts` diffing are included as supporting pieces for TS rules and the Narrative Director. Both `worldcrafter-9vtb` (proposing downstream repairs) and `worldcrafter-lfyv` (world-wide knowledge propagation rules) remain open for Sumeet to settle separately.

**Irreversible steps that wait for Sumeet:**
- Running D1 migrations (`app/migrations/`) or modifying live Cloudflare production data.
- Deploying to production if any check fails or if sync compatibility regresses.
- Renaming persisted IndexedDB, localStorage, or lock keys (`AGENTS.md`).
- Committing any private story text or credentials into this public repository.

**Off-limits shortcuts:**
- Never run a dev server or watch command (`vite`, `bun --watch`).
- Never execute untrusted stored `StoryRule` code in-process via `scriptInPlace` in the CLI or app; `scriptInPlace` is restricted strictly to unit tests running trusted test fixtures.
- Never allow user/agent world rules to mutate storage, read `localStorage`/IndexedDB, or make network calls.
- Never pass concealed facts, competing raw event summaries, future drive turns, uncertain inventory, `Actor.notes`, or tools (`tools: []`) to a simulated Player actor.
- Never use `any` or silent type-error suppressions (`AGENTS.md`).
- Follow Sumeet's model-by-role rules: Claude Fable 5.2 leads Claude Opus 5.6 implementers; Gemini 4 Neon reviews (or GPT-6.3 Astra / fresh cross-lab reviewer when unavailable). Push `master` after `atelier merge` (`git push origin master`) when all checks pass.

## Result

## Plan responses

- 1-4kfa.1: fixed in 83b5f9d330120466387a19c740d410b93799591f
- 1-4kfa.2: fixed in 83b5f9d330120466387a19c740d410b93799591f
- 1-4kfa.3: fixed in 83b5f9d330120466387a19c740d410b93799591f
- 1-4kfa.4: fixed in 83b5f9d330120466387a19c740d410b93799591f
- 1-4kfa.5: fixed in 83b5f9d330120466387a19c740d410b93799591f
- 1-4kfa.6: fixed in 83b5f9d330120466387a19c740d410b93799591f
- 1-4kfa.7: fixed in 83b5f9d330120466387a19c740d410b93799591f
- 1-4kfa.8: fixed in 83b5f9d330120466387a19c740d410b93799591f
- 1-4kfa.9: fixed in 83b5f9d330120466387a19c740d410b93799591f
- 1-4kfa.10: fixed in 83b5f9d330120466387a19c740d410b93799591f
- 1-aq1b.1: fixed in 83b5f9d330120466387a19c740d410b93799591f
- 1-aq1b.2: fixed in 83b5f9d330120466387a19c740d410b93799591f
- 1-aq1b.3: fixed in 83b5f9d330120466387a19c740d410b93799591f
- 1-aq1b.4: fixed in 83b5f9d330120466387a19c740d410b93799591f
- 1-aq1b.5: fixed in 83b5f9d330120466387a19c740d410b93799591f
- 1-aq1b.6: fixed in 83b5f9d330120466387a19c740d410b93799591f
- 1-aq1b.7: fixed in 83b5f9d330120466387a19c740d410b93799591f
- 1-aq1b.8: fixed in 83b5f9d330120466387a19c740d410b93799591f

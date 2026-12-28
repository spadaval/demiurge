# Decisions — Mission `worldcrafter-whvh`

Architectural and product forks settled for `worldcrafter-whvh` on 2026-12-28.

---

## Fork 1: Where do Beats live, and where do paragraph anchors live?

- **Option A (keep beats in `annotations` and add ref arrays there):** Avoids a new `StoryRecordKind`, but keeps beats completely outside `Story`, `worldStateAt`, `contradictions`, `trace`, `trash`, `wiki` folding, `story.json` CLI export, and Co-author `read`/`write`/`check`.
- **Option B (move BOTH `Beat` and `anchors` into `storyRecords`):** Puts Plate block IDs inside the story bible, violating `data-model-boundaries.md` Boundary 1 and splitting document content saves from anchor saves across separate collections during live editor typing/splits/undo.
- **Option C (Chosen — split spec from DOM anchors):** Move `Beat` definitions into `storyRecords` (`StoryRecordKind`: `"beat"`, key `beat/<sceneId>/<beatId>`) and beat order onto `Scene.beats?: string[]` (falling back deterministically when records arrive apart during sync). Keep `anchors: Record<blockId, beatId | null>` in the document's sidecar `AnnotationRecord` (`passage-beats:<documentId>`), saved atomically with `StoredDocument` by `DocumentSession`.
- **Rationale:** Beats are narrative structure (spec) and belong in `Story` so every query, contradiction check, trace, CLI command, and Co-author tool sees them. Paragraph anchors are editor plumbing tied to Plate block IDs and must stay atomic with prose saves. Legacy `BeatsData` annotations holding old untyped beats migrate lazily/idempotently on first write (and project transparently on read) without breaking untouched worlds or old builds.

## Fork 2: Single Plate editor vs. separate Plate editor per beat vs. nested `beat` Slate container

- **Option A (separate Plate editor per beat):** Clean beat isolation, but creates browser `contenteditable` walls breaking cross-beat drag selection, smooth arrow keys, Backspace merges across beats, scene-wide Ctrl-Z, and mounts 15 to 25 heavy Plate instances per scene.
- **Option B (nested `{ type: "beat", children: [...] }` container in `content/schema.ts`):** Native Slate container, but puts structure IDs into the content tree (reversing `worldcrafter-4vxp`), forces `ai_segment` nesting inside `beat`, migrates every stored document, and requires custom Slate edge handling for Backspace/Enter/paste across beat walls.
- **Option C (Chosen — single flat Plate editor + Notion-style inline beat chrome):** Keep one Plate editor and the flat content schema untouched. Render inline `contentEditable={false}` beat headers above each beat's first anchored block (plus empty-beat header slots for unwritten beats) with drag handles calling `reorderBeats`, collapse toggles hiding anchored blocks in place, and inline typed link badges. `Beats` view collapses prose into a draggable card deck; `Text` view hides all beat chrome.
- **Rationale:** Delivers the full Notion-style structural editing UX (zoom up a level, drag-and-drop cards, inline typed contracts) while preserving continuous prose editing, single-stack Undo, `ai_segment`, `block-edits.ts`, and stored document compatibility.

## Fork 3: Custom world ruleset language and execution model

- **Option A (bespoke rule DSL):** Clean static grammar, but adds parser/formatter/prompt-teaching overhead and hits expressiveness walls on graph travel times, faction quorums, or custom magic math.
- **Option B (TypeScript with full `typescript` compiler in browser):** Real-time type-checking in browser, but bloats the offline PWA bundle by several megabytes.
- **Option C (imperative rules that mutate world state):** Turns rules into hidden side-effect scripts that conflict with Undo, Worldlines, and sync.
- **Option D (Chosen — pure read-only TypeScript rules, runtime type-stripped in the existing Worker sandbox):** Rules are pure `(world) => RuleFinding[]` functions stored as `StoryRule` records in `storyRecords`. Before execution in `script-sandbox.ts`'s opaque-origin iframe + Web Worker (`default-src 'none'`, zero storage, zero network, strict timeout), TypeScript syntax is stripped with a tiny pure-JS stripper (`ts-blank-space` or equivalent zero-WASM stripper). Rules never mutate state; failures report `rule_error` without blocking the world.
- **Rationale:** LLMs write fluent TS immediately, the hardened browser sandbox already exists, pure rules compose seamlessly with `contradictions.ts` and `counterfactual.ts`, and bundle size stays minimal.

## Fork 4: How to represent Canon Anchors and Fronts without schema bloat

- **Option A (two brand-new top-level `StoryRecordKind`s: `CanonAnchor` and `Front`):** Duplicates `TimeEvent` and World `Etude` concepts, bloats the 9-point registration surface and Co-author `write` tool schema.
- **Option B (Chosen — lightweight optional fields on existing records):**
  - `TimeEvent.canon?: boolean` marks a fixed future canon anchor event (combined with `Scene.reliesOn` / `TimeEvent.location` / `tags` and custom rules to report when upstream edits break reachability).
  - `Etude.trajectory?: string` (on `scope: "world"` Etudes) records a *Front* ("what happens next if nobody intervenes").
- **Rationale:** Reuses existing timeline, World Etude, and Co-author concepts with near-zero schema weight while giving the Narrative Director and counterfactual checker exact structured hooks.

## Fork 5: D&D-style simulation architecture (Player passes + Narrative Director)

- **Option A (single prompt roleplaying all characters at once):** Cheap (one model call), but suffers from omniscient bleed where Character A subtly reacts to Character B's secrets or the author's planned plot twist.
- **Option B (autonomous simulation mutating canon directly):** High risk of unwanted world corruption and slop-cannon drift.
- **Option C (Chosen — epistemically blindfolded per-actor passes + GM/Director synthesis, reviewable before apply):**
  1. `actor-sim.ts` builds a strict per-actor context packet from `worldStateAt` + `sceneWorldContext`, mechanically excluding everything that actor cannot know or believe (tested for zero leaks).
  2. Each selected actor runs a separate model call under that blindfold (parallelizable, cancellable, logged in inspectable requests) to produce an honest move + reasoning.
  3. The Narrative Director (GM) pass receives those honest moves plus the full author board (unresolved `ReaderQuestion`s, unused `plants`, `Count` clocks, active `Etude` Fronts, `canon` anchors, pacing oscilloscope) and outputs reviewable candidate typed beats (plus optional upstream retcon suggestions when honest behavior diverges from a `canon` anchor).
  4. Nothing writes to canon until the writer accepts (as one Undoable batch) or the Co-author explicitly applies it.
- **Rationale:** Preserves true epistemic isolation (the core value of running separate character passes), turns divergence into actionable upstream retcon advice rather than character puppeting, and keeps human judgment firmly in the loop.

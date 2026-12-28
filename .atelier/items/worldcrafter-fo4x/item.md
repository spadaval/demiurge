---
schema: atelier.item
schema_version: 3
id: worldcrafter-fo4x
title: Document executable behavioral-spec philosophy, Local vs. Non-Local boundary, and update story-model.md
status: in_review
mission: worldcrafter-whvh
labels: []
priority: high
blocked_by: []
implementers:
- thread:delegated-task:command%3Amcp%3A3b32e0af-a748-4a35-bbc1-0f90e496a977%3Adelegate-task%3Acddeb35a-d28b-4488-a73a-3130aab39a26
ready: null
trivial: null
caused_by: null
created_at: 2026-12-28T06:56:38.598Z
---

## Goal

Establish one clear, up-to-date architectural statement of Demiurge's story-engine philosophy so every writer, agent, and future item works from the same boundary: Demiurge's story model is an **executable behavioral specification** ("TLA+ for stories"), neither a lossless prose AST nor a passive whiteboard diagram.

Owes mission criterion 1:
- Rewrite `docs/philosophy.md` (currently 16 lines from November 2026) to capture both the existing AI-native / demarcated-AI-block principles and the core story-engine thesis:
  - Agents absorb CRPG-style state maintenance so a structured model feels as easy as plain text.
  - **Specification vs. Implementation:** the story bible is the executable non-local contract; prose is the richer implementation anchored to it, never compiled from it.
  - **Local vs. Non-Local razor:** model only commitments that constrain other scenes (events, state transitions, ownership, counts, knowledge/beliefs, disclosures, world laws, canon anchors); leave local emotional texture, sentence rhythm, and reader-dependent ambiguity in prose.
  - **Gradual formalization:** partial/unconnected sketches are normal and completeness is an anti-goal (referencing `RETIRED_GAP_KINDS`).
  - **Subtext and perception:** authorial subtext is the gap between model truth and surface prose (`implies`/`withholds`), reader ambiguity stays uncollapsed (`leftOpen`), and divergent character perception is modeled as competing `Version`s + `Knowledge` rather than linguistic parsing.
  - **Forward simulation + backward verification:** epistemically blindfolded character simulation plus Narrative Director / invariant checking lets writers edit upstream world state instead of puppeting characters.
- Clean up `docs/rebuild/story-model.md`: remove the stale top warning banner ("No longer sets the product's direction... The current mission is World first"), reconcile the intro with the live typed store, and add a concise section pointing to the Local vs. Non-Local and gradual-formalization boundary.
- Update `PRODUCT.md` ("Product Purpose" and "Product Principles") to record Sumeet's 2026-12-28 direction cleanly without widening it or breaking existing capability descriptions.

## Ready for review

- [x] `docs/philosophy.md` preserves the existing AI-native action and demarcated-AI-block principles and clearly states the executable behavioral-spec model, Local vs. Non-Local boundary, gradual formalization, subtext/perception mapping, and forward-simulation + backward-verification loop.
- [x] `docs/rebuild/story-model.md` no longer carries the stale "No longer sets the product's direction" banner, accurately reflects the current typed-store architecture, and documents the spec-vs-prose and Local vs. Non-Local line without contradicting `docs/philosophy.md`.
- [x] `PRODUCT.md` records Sumeet's 2026-12-28 direction in "Product Purpose" and aligns "Product Principles" without contradicting `docs/philosophy.md` or `docs/rebuild/story-model.md`.
- [x] `cd app && bun run check` passes.

## Scope

In: `docs/philosophy.md`, `docs/rebuild/story-model.md`, `PRODUCT.md`.
Out: Code changes, schema changes, UI changes, or renaming persisted storage/Atelier identifiers.

## Report

The three documents now state one philosophy. `docs/philosophy.md` holds the reasoning, `docs/rebuild/story-model.md` has a short version that links to it, and `PRODUCT.md` records the 2026-12-28 direction with Sumeet's two quotes verbatim. Only documents changed.

**What to know first**

- `docs/philosophy.md` is also the word list for `app/scripts/measure-requests.ts` and `app/scripts/measure-history/browser.ts`. It now has far more words, so the next run of `measure:requests` or `measure:history` may give somewhat different sizes from those in `docs/rebuild/sync.md` and `docs/rebuild/history.md`. I didn't run either one or change them, because code is out of scope.
- I changed one sentence of an existing principle. The page said that turning AI content into regular paragraphs deletes all its AI metadata. The app removes the marking and keeps the request's record, as `PRODUCT.md` and `docs/rebuild/data-model-boundaries.md` say, so the page now says that.

**Where each thesis point is in `docs/philosophy.md`**

- Agents maintain state: "Agents do the bookkeeping".
- Specification and implementation: the section of that name.
- Local and non-local: "What to model", which asks "could another scene be wrong because of this?"
- Gradual formalization: "Formalize gradually", with `RETIRED_GAP_KINDS`.
- Subtext and perception: the section of that name.
- Forward simulation and backward checking: "Simulate forward, check backward". What isn't built is under "Planned".

**Other stale claims corrected in `docs/rebuild/story-model.md`**

- It listed a character with no drive as a gap, which `RETIRED_GAP_KINDS` retired.
- It said only the writer changes prose after its beat changes. The app now has the Writing model adjust that beat's text, as `PRODUCT.md` says.
- It listed tools without saying which exist. Each is now named by its function, or marked planned or an idea.
- It said bible records have no aliases, named the scene fields `book` and `chapter` (they are `bookId` and `chapterId`), and counted five singleton records, leaving out `worldMetadata` and `scratchpad`.

**Choices**

- Typed beats, world rules, simulation, pacing signals and what-if checks are described as planned, with no field or type names, since none exist yet. `PRODUCT.md` says that pacing signals, what-if checks and the record of what a scene relies on are the planner's inferences and not Sumeet's requests.
- The unreliable narrator stays out of scope, as decided before. The sentence now separates narration, which is true, from a character's account, which can be false, so that it agrees with `Version` and `Knowledge`.

**How I checked**

- I read the three files against each other for each thesis point and searched them for "stale", "compiled", "complete" and "planned" to compare the sentences that use them.
- I searched `app/src` for each single-word identifier in backticks on a line I added, and all exist. A script found both quotes word for word in `mission.md` and found no broken relative file links.
- I did not have another reader try the documents; that is left to the review.
- `cd app && bun run check` exited 0 on the final text of the three documents:

```
 6554 pass
 0 fail
 393204 expect() calls
Ran 6554 tests across 269 files. [321.64s]
```

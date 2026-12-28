---
schema: atelier.item
schema_version: 3
id: worldcrafter-fo4x
title: Document executable behavioral-spec philosophy, Local vs. Non-Local boundary, and update story-model.md
status: building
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

- [ ] `docs/philosophy.md` preserves the existing AI-native action and demarcated-AI-block principles and clearly states the executable behavioral-spec model, Local vs. Non-Local boundary, gradual formalization, subtext/perception mapping, and forward-simulation + backward-verification loop.
- [ ] `docs/rebuild/story-model.md` no longer carries the stale "No longer sets the product's direction" banner, accurately reflects the current typed-store architecture, and documents the spec-vs-prose and Local vs. Non-Local line without contradicting `docs/philosophy.md`.
- [ ] `PRODUCT.md` records Sumeet's 2026-12-28 direction in "Product Purpose" and aligns "Product Principles" without contradicting `docs/philosophy.md` or `docs/rebuild/story-model.md`.
- [ ] `cd app && bun run check` passes.

## Scope

In: `docs/philosophy.md`, `docs/rebuild/story-model.md`, `PRODUCT.md`.
Out: Code changes, schema changes, UI changes, or renaming persisted storage/Atelier identifiers.

---
schema: atelier.item
schema_version: 3
id: worldcrafter-0tvf
title: Wire D&D simulation pass into What happens next and Scene tools
status: building
mission: worldcrafter-whvh
labels: []
priority: high
blocked_by:
- worldcrafter-vrfy
- worldcrafter-cwqk
- worldcrafter-oblq
implementers:
- thread:delegated-task:command%3Amcp%3A3bb16c62-8d8d-4a79-88ec-5167bf979368%3Adelegate-task%3A748e0095-ca4c-4190-9b15-150bd620328f
ready: null
trivial: null
caused_by: null
created_at: 2026-12-28T06:57:13.029Z
---

## Goal

Surface the D&D-style blindfolded actor + Narrative Director simulation flow cleanly inside "What happens next" and Scene tools, letting writers inspect honest actor moves and Director proposals before committing typed beats in one Undoable batch.

See [design.md](../../missions/worldcrafter-whvh/design.md) §§3 and 4.

Owes mission criterion 10:
- Integrate **Simulate** into `app/src/app/next-scene.tsx` ("What happens next", beside **Suggest**) and Scene planning/editor tools:
  - Actor selector chips (pre-populated from scene/recent actors), **Room situation** input (actor-visible context), collapsible **Director notes** input (author-only guidance), **Run** / **Stop** (with departure guard for in-flight runs), and request-inspection links for every stored player/Director call.
  - Clear prompt when a scene has no placed opening event (refusing to guess chronology).
  - Expandable blindfolded actor move rows (action, spoken/internal line, reasoning, `wouldChangeMindIf`) + Director synthesis displaying editable proposed typed beats and any upstream `retconSuggestions`.
  - **Accept as scene / beats** commits the new scene or typed beats into `storyRecords` (migrating legacy beats via `ensureSceneBeatsMigrated` if needed) in one Undoable batch; **Regenerate Director** re-runs only the GM pass over the same actor moves; **Discard** clears cleanly.
- Follow `DESIGN.md` Obsidian & Bone rules (zero explanatory subtitles, responsive on `3840x2160` and `875x915` with `44px` touch targets), add explicit `shots.ts` fixtures for the simulation strip, and update `PRODUCT.md` and `DESIGN.md`.

- Lead's notes, 2026-12-28. These change the flow in the Goal above and in `design.md` section 3; where they disagree, these are right. See `notes.md` ("The simulation's Accept step") and `architecture.md` section 10.
  - **No Accept and no Discard.** Sumeet said on 2026-12-24: "No approval, versioning instead. That's a general policy everywhere." A decision card about this step, left for him when the mission started, was not answered by the time this item began, so the item follows his standing rule. When a run ends, the Director's beats go into the scene as unwritten typed beats, in one change through `proposalCommands` and `executeStoryPlan`, with the app's Undo beside them. From "What happens next" that change also adds the scene, as pressing a Suggest idea does today. The beats are then edited where every beat is edited, in the beat editor; the strip has no second editor for them.
  - **Regenerate Director** runs only the Director's call again over the same moves and replaces the beats the last run added, as one change with Undo, and only those beats the writer has not changed or written under since. Say what it does when some were changed.
  - **Retcon options are buttons.** Choosing one of several is a choice, not an approval. Each shows what `check` says the edit would add, resolve or move, and pressing one makes that edit as one change with Undo. One marked `not_checked` says so and offers no button.
  - **The strip shows what a run did and what it left out:** each Player's move, the Director's summary, anything in `dropped`, a failed or cancelled call, and a link to each stored request.
  - The engine shows no progress until it ends. The strip needs a running state with Stop and nothing more elaborate.

## Ready for review

- [ ] **Simulate** is wired into "What happens next" and Scene tools with actor chips, separate actor-visible situation and author-only Director notes, Run/Stop + departure guards, stored request inspection, expandable blindfolded actor rows, the Director's beats landing in the scene as one change with Undo (through `proposalCommands` and `executeStoryPlan`), retcon options as checked buttons, and Regenerate Director, with no Accept or Discard step (lead's notes).
- [ ] Unplaced scenes cleanly prompt for story-time placement instead of guessing an epistemic cutoff.
- [ ] `PRODUCT.md` and `DESIGN.md` document typed beats, Notion-style Beat Editor, custom TS world rules, pacing/counterfactual diagnostics, and D&D simulation; `shots.ts` includes simulation fixtures passing on 4K (`3840x2160`) and Z Fold (`875x915`) with zero overflow and visual screenshot inspection.
- [ ] `cd app && bun run check` and `cd app && bun run build` pass.

## Scope

In: Simulation UI (`next-scene.tsx`, scene tools, CSS), `PRODUCT.md`/`DESIGN.md` updates, component tests, and `shots.ts` simulation fixtures.
Out: Full assembled mission verification & fresh usability walkthrough (`worldcrafter-2qic`).

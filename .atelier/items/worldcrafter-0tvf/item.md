---
schema: atelier.item
schema_version: 3
id: worldcrafter-0tvf
title: Wire D&D simulation pass into What happens next and Scene tools
status: changes_requested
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

- [x] **Simulate** is wired into "What happens next" and Scene tools with actor chips, separate actor-visible situation and author-only Director notes, Run/Stop + departure guards, stored request inspection, expandable blindfolded actor rows, the Director's beats landing in the scene as one change with Undo (through `proposalCommands` and `executeStoryPlan`), retcon options as checked buttons, and Regenerate Director, with no Accept or Discard step (lead's notes).
- [x] Unplaced scenes cleanly prompt for story-time placement instead of guessing an epistemic cutoff.
- [x] `PRODUCT.md` and `DESIGN.md` document typed beats, Notion-style Beat Editor, custom TS world rules, pacing/counterfactual diagnostics, and D&D simulation; `shots.ts` includes simulation fixtures passing on 4K (`3840x2160`) and Z Fold (`875x915`) with zero overflow and visual screenshot inspection.
- [x] `cd app && bun run check` and `cd app && bun run build` pass.

## Scope

In: Simulation UI (`next-scene.tsx`, scene tools, CSS), `PRODUCT.md`/`DESIGN.md` updates, component tests, and `shots.ts` simulation fixtures.
Out: Full assembled mission verification & fresh usability walkthrough (`worldcrafter-2qic`).

## Report

A writer can now run a scene before writing it: **Simulate** is beside Suggest in What happens next, and in every scene's bar. The moves, the Director's summary and the changes upstream are kept in memory only, so they are gone after a reload. The beats, the requests and what was typed stay.

### What a run does

- The Director's beats go into the scene as unwritten beats, in one change with Undo. From What happens next the same change adds the scene and its event. Nothing asks for approval.
- The situation is under Characters as "What they all see and hear". The notes are under Director as "Secret from the characters", behind a dashed edge. Tests and the browser trial read the outgoing requests: the situation is in all of them and the notes only in the Director's.
- Run becomes Stop. A stopped run keeps the moves that came and writes nothing, unless the Director had already answered; then the beats land. Leaving during a run uses the guard that generation uses.
- A scene without a place in story time shows At or After, an event, and Place the scene. Run is unavailable until then. No event is chosen in advance, for the next scene either.
- Each change upstream says what it would break, resolve or move. Make this change is one change with Undo. One that wasn't checked says why and has no button.

### What Regenerate Director does

It asks only the Director, over the same moves and situation, with the notes now in the field. The Director isn't shown the beats it replaces.

| When | Result |
|---|---|
| A beat is as it landed | It is replaced. The new beats go at the end |
| A beat was reworded, relinked, moved (of two swapped, both), written under, linked to, or is being edited | It stays and is named. The new beats go after it |
| Text is being generated in the scene | Every beat stays |
| The call fails, is stopped or can't be read | Nothing changes, and the failure is shown |
| The answer has no beats | The old beats stay, and that is said |
| The run had been undone | The scene and beats are added again |
| The first Director call failed or was stopped | It asks for the first time, and the beats land |

Replacing is one change, and its Undo brings the old beats back. The writer's own beats are never touched.

### Changed outside the screen

- `agent/simulate.ts` has a new export, `directAgain`, because the engine could only run everybody again. `simulate` does what it did.
- `undo/describe.ts`: a scene changed only through its beats was listed under one beat's name. It now goes by its own, in the co-author's list too.
- `shots.ts` now also fails when a page scrolls sideways inside its pane or the app's frame can be scrolled. It had passed both faults in this strip, which are fixed.
- The demo model answers Simulate.

### Checked

On the branch with `master` at `8a0d21b3` merged in, which had no conflicts: `bun run check` (7123 pass, 0 fail), `bun run build`, `check:beats`, `check:first-prose`, the new `check:simulation` at 3840 and 875, and `shots` (555 pictures). A test of `editEffects` was added after that and run alone, with the type check. The co-author's prompt and tools measure 15,951. No real model was called.

### Known limits

- Running again without Undo adds more beats after the earlier ones, and the strip then has only the newest change's Undo. History has the earlier one.
- The reason an edit wasn't checked, and a link that was left out, are in the engine's words and can name a ref.
- What a change upstream says it would do is from when the run ended. Pressing it plans it again on the story as it is.
- On the Fold the toast covers part of the scene's bar while it shows, as it does everywhere.

### Round 2

All four findings of round 1 held. Each was reproduced in a test that failed before its fix.

- **A stopped run could start again and never stop** (`1-kx4v.1`). A call that ended a moment after Stop set the run back to running, and the guard then blocked leaving the world. Each Run, and each asking of the Director again, now has one `Work` object in `simulations.ts` that holds its Stop and is the only way to write how far the run is and what came of it. Once the work is over, whatever still settles changes nothing. Tests cover a late call after Stop, Run pressed while stopping and again after, late calls during and after the Director's second answer, and leaving the scene during a run. The stub in `check:simulation` now ends a stopped call 25 ms late.
- **A new change upstream showed the last answer's check** (`1-kx4v.2`). Each is now keyed by the suggestion itself, and everything a run shows by the run, so a second Run starts with its moves closed. When the Director's second call fails, the first answer's summary, left-out parts and changes stay on purpose, because its beats do.
- **Write could be drafting a beat that was replaced** (`1-kx4v.3`). While Write works in the scene every beat stays, also one the page hasn't shown yet.
- **A moved beat could be deleted if two answers gave it the same ID** (`1-kx4v.4`). A beat is compared with the last answer that put it there. Answers that were undone don't count.

`bun run check` (7131 pass, 0 fail), `bun run build` and `check:simulation` at 3840 and 875 pass. `shots`, `check:beats` and `check:first-prose` were not run again.

### Responses

- 1-kx4v.1: fixed in b7bb49dda9e7559ecd72ddfa70ee0e362c7d54bc
- 1-kx4v.2: fixed in b7bb49dda9e7559ecd72ddfa70ee0e362c7d54bc

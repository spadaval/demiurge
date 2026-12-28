---
schema: atelier.item
schema_version: 3
id: worldcrafter-0tvf
title: Wire D&D simulation pass into What happens next and Scene tools
status: open
mission: worldcrafter-whvh
labels: []
priority: high
blocked_by:
- worldcrafter-vrfy
- worldcrafter-cwqk
- worldcrafter-x45c
- worldcrafter-oblq
implementers: []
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

## Ready for review

- [ ] **Simulate** is wired into "What happens next" and Scene tools with actor chips, separate actor-visible situation and author-only Director notes, Run/Stop + departure guards, stored request inspection, expandable blindfolded actor rows, editable proposed typed beats + `retconSuggestions`, Regenerate Director, one-Undo Accept (using `ensureSceneBeatsMigrated`), and Discard.
- [ ] Unplaced scenes cleanly prompt for story-time placement instead of guessing an epistemic cutoff.
- [ ] `PRODUCT.md` and `DESIGN.md` document typed beats, Notion-style Beat Editor, custom TS world rules, pacing/counterfactual diagnostics, and D&D simulation; `shots.ts` includes simulation fixtures passing on 4K (`3840x2160`) and Z Fold (`875x915`) with zero overflow and visual screenshot inspection.
- [ ] `cd app && bun run check` and `cd app && bun run build` pass.

## Scope

In: Simulation UI (`next-scene.tsx`, scene tools, CSS), `PRODUCT.md`/`DESIGN.md` updates, component tests, and `shots.ts` simulation fixtures.
Out: Full assembled mission verification & fresh usability walkthrough (`worldcrafter-2qic`).

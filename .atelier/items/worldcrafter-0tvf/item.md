---
schema: atelier.item
schema_version: 3
id: worldcrafter-0tvf
title: Wire D&D simulation pass into What happens next and Scene tools, and verify end-to-end
status: open
mission: worldcrafter-whvh
labels: []
priority: high
blocked_by:
- worldcrafter-vrfy
- worldcrafter-cwqk
implementers: []
ready: null
trivial: null
caused_by: null
created_at: 2026-12-28T06:57:13.029Z
---

## Goal

Surface the D&D-style character + Narrative Director simulation flow cleanly inside "What happens next" and Scene tools, and perform full assembled end-to-end verification across all mission pillars (typed beats, Notion-style Beat Editor, TS world rules, pacing/counterfactuals, and simulation).

See [design.md](../../missions/worldcrafter-whvh/design.md) §§3 and 4 and mission criteria 4 through 8.

Owes mission criterion 8:
- Integrate **Simulate** into [next-scene.tsx](../../../app/src/app/next-scene.tsx) ("What happens next", beside **Suggest**) and scene planning/editor tools:
  - Actor selector chips (pre-populated from scene/recent actors), optional situation input, **Run** / **Stop**, and link to inspect every stored player/Director request.
  - Expandable blindfolded actor move cards (action, line, reasoning) + Director synthesis showing editable proposed typed beats and any upstream `retconSuggestions`.
  - **Accept as scene / beats** commits the new scene or typed beats into `storyRecords` in one Undoable batch; **Regenerate Director** reruns only the GM synthesis over the same honest player moves; **Discard** clears without touching canon.
  - Follows `DESIGN.md` Obsidian & Bone rules (zero explanatory subtitles, responsive on 4K `3840x2160` and Z Fold `875x915` with `44px` touch targets, departure guards for in-flight runs).
- Update `PRODUCT.md` and `DESIGN.md` with the shipped capabilities and UI rules.
- Run full assembled verification on `master`:
  - `cd app && bun run check` and `cd app && bun run build`
  - Headless browser trials: `bun run check:script`, `bun run check:arrows`, `bun run check:undo`, `bun run check:regenerate`, `bun run check:first-prose`, `bun run check:co-author`, `bun run check:sync`
  - Sync & merge trials: `bun scripts/combine-trial.ts` and `bun scripts/sync-builds-trial.ts`
  - Visual screenshots: `bun run shots <dir>` on 4K (`3840x2160`) and Z Fold (`875x915`), visually inspected
  - Fresh read-only usability walkthrough of the new Beat Editor, World Rules UI, Pacing/Counterfactual view, and Simulation flow (with only a writer's goal, not the code or brief).

## Ready for review

- [ ] **Simulate** is wired into "What happens next" and Scene tools: writers can select actors, run/stop blindfolded Player passes + Director pass, inspect stored requests, review actor moves, Director beats, and retcon suggestions, regenerate the Director pass, and accept proposed typed beats in one Undoable batch (or discard).
- [ ] `PRODUCT.md` and `DESIGN.md` accurately document typed beats, Notion-style Beat Editor, custom TS world rules, pacing/counterfactual diagnostics, and D&D simulation.
- [ ] Full assembled checks pass: `bun run check`, `bun run build`, `bun run check:script`, `bun run check:arrows`, `bun run check:undo`, `bun run check:regenerate`, `bun run check:first-prose`, `bun run check:co-author`, `bun run check:sync`, `combine-trial.ts`, `sync-builds-trial.ts`, and `bun run shots` (4K and Z Fold, visually inspected with zero overflow or covered controls).
- [ ] A fresh read-only agent tries the new Beat Editor, World Rules UI, and Simulation flow with only a writer's goal and reports no blocking usability issues.

## Scope

In: Simulation UI wiring (`next-scene.tsx`, scene tools, CSS), `PRODUCT.md`/`DESIGN.md` updates, component/browser tests, and full assembled verification of mission `worldcrafter-whvh`.
Out: Connecting Story Trees to the World bible, full in-browser `tsc` bundling, or unrelated backlog missions (`worldcrafter-ezlm`, `worldcrafter-qltf`).

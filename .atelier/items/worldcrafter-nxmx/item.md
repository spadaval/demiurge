---
schema: atelier.item
schema_version: 3
id: worldcrafter-nxmx
title: Unify worldStateAt and scene context projection on holds.ts with write, read, search and Check scene
status: changes_requested
mission: worldcrafter-4jvf
labels: []
priority: high
blocked_by:
- worldcrafter-jpmc
implementers:
- thread:delegated-task:command%3Amcp%3A928fcc0a-bdc4-4327-81b5-dc2230fde373%3Adelegate-task%3Aimpl-worldcrafter-nxmx-r1
- thread:delegated-task:command%3Amcp%3A928fcc0a-bdc4-4327-81b5-dc2230fde373%3Adelegate-task%3Afix-worldcrafter-nxmx-r2
ready: null
trivial: null
caused_by: null
created_at: 2026-12-25T22:54:39.436Z
---

## Goal

Build the unified temporal resolver (`worldStateAt` + `sceneWorldContext`) directly on `app/src/time/holds.ts`'s existing `stateAt` engine, wire Schema v2 into Co-author `write`, `read`, `search`, `Check scene`, and spoiler-free scene context slips, and update `PRODUCT.md` and `docs/rebuild/story-model.md` so documentation reflects the settled model.

See mission [architecture.md](../../missions/worldcrafter-4jvf/architecture.md) §4 for exact resolver signatures, `sceneEventId` anchoring, telling-order Story Etudes, and legacy `StoredFacts` coexistence rules.

Owes mission criteria 7 and 8:
- Extract/share `stateAt`'s core in `app/src/time/holds.ts` (`holds` | `absent` | `uncertain` with `candidates` and all 6 `Uncertainty` reasons: `during`, `unordered`, `unordered_changes`, `unknown_event`, `same_event`, `contradiction`) so legacy `StoredFacts` and new Schema v2 records share ONE temporal evaluation engine.
- Implement pure story-time `worldStateAt(story, chronology, eventId)` in `app/src/story/world-state.ts` (World Etudes derived status, Memberships, Relationships, `EntityState`, inverse `heldBy` Inventory, Drives, Counts — zero UI/storage imports, reusable by future IF `worldcrafter-okm8`).
- Implement scene-aware telling-order `sceneWorldContext(story, chronology, sceneId)` anchored at `sceneEventId(documentId)`:
  - Resolves telling-order Story Etudes (from linked scenes in `story.scenes` order) and Reader Knowledge separately from story time, so two scenes retelling the same event on opposite sides of an arc or revelation receive distinct contexts.
  - Handles unanchored scenes (`placementHint`/uncertainty), multi-event `scene.depicts`, and transfer-spanning scenes via `during`/`same_event`/`unordered` uncertainty rather than silently picking an ID-sorted first/last element.
  - Feeds `gatherWorldContext` (`app/src/context/gather.ts`) with `EntityState` taking precedence over legacy `StoredFacts` on identical `(subject, attribute)` while untouched legacy entries continue working.
  - Proves via outgoing slip tests on (a) a retelling across a reveal/arc boundary, (b) an unanchored scene, and (c) a scene spanning a transfer that later secrets and uncertain future values never leak.
- Wire Schema v2 kinds (`Relationship`, `EntityState`, `Etude`/`EtudeLink`, `Count.about`, unified with `Membership`) into Co-author `write`, `read`, `search`, `inspect.ts`, and `Check scene` (updating whichever `Check scene` prompt/hook is active on `master` relative to `worldcrafter-qltf` so it targets narrowed typed kinds instead of catch-all `Fact`).
- Update `PRODUCT.md` (lines 23, 42, 132) and `docs/rebuild/story-model.md` (line 140) to document the narrowed `Fact` job and event-anchored `EntityState`.

## Ready for review

- [x] `app/src/time/holds.ts`'s `stateAt` core (`holds` | `absent` | `uncertain` with `candidates` and all 6 `Uncertainty` reasons: `during`, `unordered`, `unordered_changes`, `unknown_event`, `same_event`, `contradiction`) is shared cleanly between legacy `StoredFacts` and Schema v2 records, verified by unit tests covering `absent` and all 6 uncertainty reasons.
- [x] Pure story-time `worldStateAt(story, chronology, eventId)` in `app/src/story/world-state.ts` resolves World Etudes derived status (`active` | `dormant` | `ended` | `uncertain`), Memberships, Relationships, `EntityState`, inverse `heldBy` Inventory, Drives, and Counts with zero UI/storage imports.
- [x] Scene-aware telling-order `sceneWorldContext(story, chronology, sceneId)` anchors at `sceneEventId(documentId)`, resolves telling-order Story Etudes (from linked scenes in `story.scenes` order) and Reader Knowledge separately from story time, surfaces explicit uncertainty/placement hints for unanchored, multi-event `depicts`, and transfer-spanning scenes, feeds `gatherWorldContext` (`app/src/context/gather.ts`) with `EntityState` taking precedence over legacy `StoredFacts` on identical `(subject, attribute)` while preserving untouched legacy entries, and is verified by outgoing scene-slip tests on (a) a retelling across a reveal/arc boundary, (b) an unanchored scene, and (c) a scene spanning a transfer asserting zero future-secret or uncertain-future leaks.
- [x] Schema v2 kinds (`Relationship`, `EntityState`, `Etude`/`EtudeLink`, `Count.about`, unified with `Membership`) are wired into Co-author `write` (keeping total prompt + tool schema chars `<= 14,000` via `bun scripts/eval-coauthor.ts --measure-only`), `read`, `search`, `inspect.ts`, and `Check scene` (updating whichever `Check scene` prompt/hook is active on `master` to target typed Schema v2 homes instead of catch-all `Fact`). Also fix `removeEtudeLink` (deferred from `worldcrafter-jpmc`) so removing an `EtudeLink` whose target was deleted on another device succeeds cleanly.
- [x] `PRODUCT.md` (lines 23, 42, 132 or current equivalents) and `docs/rebuild/story-model.md` document the narrowed `Fact` job and event-anchored `EntityState` / `Relationship` / `Etude` / `Count.about`.
- [x] `cd app && bun run check`, `bun run build`, `bun scripts/eval-coauthor.ts --measure-only` (`<= 14,000` combined chars), and `bun scripts/check-private-terms.ts --range master..HEAD` pass.

## Scope

In: Shared `holds.ts` core, `world-state.ts` (`worldStateAt` + `sceneWorldContext`), `gather.ts` coexistence, outgoing slip tests, Co-author `write`/`read`/`search`/`inspect`/`Check scene` wiring, and `PRODUCT.md` / `docs/rebuild/story-model.md` updates.
Out: Schema v2 storage/sync registrations (`worldcrafter-jpmc`), Dossier/Etudes UI & lazy `notes` conversion (`worldcrafter-gdym`), and final real-model evals (`worldcrafter-pq2y`).

## Report

A scene can now revisit an event without giving away a later revelation. Both the co-author's prose request and the generated scene slips use the state that holds during the scene. The disclosure rules cover structured records. They cannot identify a secret copied into free-form notes or manuscript text.

- Legacy facts and Schema v2 records share `valueAt` in `holds.ts`. Tests cover absence, all six reasons for uncertainty, candidate provenance, world arcs and inverse inventory.
- `worldStateAt` uses story time alone. `sceneWorldContext` adds manuscript order for reader knowledge and Story Etudes. It keeps a saved scene placement and otherwise uses a temporary opening only when the chronology establishes one. A change within the depicted span leaves the state uncertain.
- Outgoing request tests cover a retelling, an unplaced scene and a transfer. They check that later secrets and uncertain values stay out, including through aliases and knowledge links. An EntityState shadows the matching legacy field even when its value is uncertain. Unrelated legacy fields remain available.
- Co-author writes, reads, searches, inspection and Check scene use the typed records. Membership retains its existing storage and `memberOf` field. Removing a link to a target another device deleted now succeeds. The Trash tests still protect suspended links and records.
- `bun scripts/eval-coauthor.ts --measure-only` counted 1,941 characters in the system prompt and 11,282 in tool definitions, or 13,223 combined. The serialized tools array measured 11,290 characters, or 13,231 with the prompt. No live model runs were needed.
- `bun run check` passed all 6,370 tests across 263 files. `bun run build` passed. `bun scripts/check-private-terms.ts --range master..HEAD` exited successfully but skipped the scan because this machine has no denylist.
- The full `bun run check:fast` passed with the TypeScript cache warm. An earlier parallel run exceeded the merge stress test and markup streaming time limits. Both passed in the serial suite and the final parallel suite without changes to either test or its limits.

### Responses

- 1-zppa.1: fixed in 2490a436b94b5c8999af5a0c193dbcc6dcdec1ae
- 1-zppa.2: fixed in 2490a436b94b5c8999af5a0c193dbcc6dcdec1ae
- 1-zppa.3: fixed in 2490a436b94b5c8999af5a0c193dbcc6dcdec1ae
- 1-zppa.4: fixed in 2490a436b94b5c8999af5a0c193dbcc6dcdec1ae
- 1-zppa.5: fixed in 06c3589ae83e36b0f6dbf3e2c0ba2db2bb609efa

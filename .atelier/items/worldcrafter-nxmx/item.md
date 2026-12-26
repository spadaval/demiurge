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
- thread:delegated-task:command%3Amcp%3A928fcc0a-bdc4-4327-81b5-dc2230fde373%3Adelegate-task%3Afix-worldcrafter-nxmx-r3
- thread:delegated-task:command%3Amcp%3A928fcc0a-bdc4-4327-81b5-dc2230fde373%3Adelegate-task%3Afix-worldcrafter-nxmx-r4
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

I took over after the third review and the lead's ruling to fix 3-2913.3. A later reveal no longer erases an earlier clue from the prose request or World cards.

- Concealment stops at the record the scene or reader has already seen. A version can appear before its event, a fact before its subject and a planted question before its answer. The prose reader list now keeps labels past 60 characters. Planning still uses the short form.
- A knowledge label includes the actor and the subject, so it stays concealed if either would disclose a different secret. A planted count reserved for a later reveal still carries only its reference, keeping both its label and value private.
- Seven new tests reproduced the loss before the fix. They check the outgoing scene text, reader history and World cards for all five review cases, a payoff and a long fact about a subject withheld earlier. The implied knowledge test now checks every card in both earlier scenes for the hidden fact.
- `bun run check` passed all 6,436 tests across 265 files. The full `bun run check:fast` and `bun run build` passed. `bun scripts/eval-coauthor.ts --measure-only` measured 13,377 characters, or 13,385 with the serialized tools array. No live models ran.
- `bun scripts/check-private-terms.ts --range master..HEAD` exited successfully but skipped the scan because the denylist is absent.

### Round 3

I took over after the second review. A prose request now keeps the scene's own links and the reader's earlier clues without giving away a later reveal.

- For 2-d57d.6, revealing or withholding knowledge also hides what the character knows, including nested knowledge. The projection follows references through the chosen answer, versions of an event, other characters' knowledge, and facts and counts about hidden subjects. The same rule governs World card facts and aliases.
- For 2-d57d.7, the opening state no longer decides which links the writer or reader sees. A link whose description would disclose a secret keeps just its reference. The opening also checks nested knowledge so that one character's belief cannot assert knowledge another gains during the scene.
- Twelve new tests inspect outgoing prose requests and World cards. They cover Ivo knowing the same candidate, version or event as Mara, Ann's fact about the hidden cellar, the unchanged lighthouse arrival, unordered and absent placement, new and expired beliefs, implied knowledge and planted counts.
- `bun run check` passed all 6,429 tests across 265 files. The full `bun run check:fast` and `bun run build` passed. The co-author measured 13,377 characters, or 13,385 with the serialized tools array. No live models ran.
- `bun scripts/check-private-terms.ts --range master..HEAD` exited successfully but skipped the scan because this machine has no denylist.

### Round 2

I took over after the first review and merged master at `837d067c` before making the round 2 fixes. The scene keeps its own clues and the reader's earlier knowledge without importing a later scene's disclosure.

- Prose requests and Check scene share the same evidence for depicted events, cast, clues and pressures. The projection follows a hidden question to its chosen answer, a hidden event to its versions, and hidden subjects through chains of knowledge and counts. Outgoing tests cover all three paths and the earlier scenes that show a clue or cast a character before the reveal.
- `worldStateAt` reads story time. `sceneWorldContext` adds manuscript order for reader knowledge and Story Etudes. Legacy facts and typed records share the comparison in `sourcesAt`. The legacy path keeps authority and reveal provenance. When unordered origins agree on a value, `valueAt` returns that value without picking a source. A want alive at the opening survives in the slip even if the scene resolves it. Transfers during a scene still leave ownership uncertain.
- Prose uses the reader-order viewpoint marks, including Ivo's belief about the wreck. Requests omit hidden versions, held-back text and the planning query's count history. Stub requests test the confession from both Ivo's and Mara's viewpoints. Earlier tests cover a retelling, an unplaced scene, a transfer, aliases and legacy field precedence.
- Co-author write, read, search, inspection and Check scene use the typed records. Membership keeps its `memberOf` field. The remove tool takes search refs for relationships, states, Etudes and individual Etude links. Tests move Mara's state from the storm to the wreck, check all-or-nothing removal and keep an Etude when removing one link. Removing an orphan link still works and Trash still protects suspended records.
- Deferred limits remain. A saved placement with no constraints can mask the depicted opening (finding 6). Relationships and EntityStates cannot be reveal or withhold targets (finding 7). An undated bond may appear whenever both ends are visible. A scheduled reveal on a legacy field does not hide an EntityState that replaces it. Free-form notes and manuscript text can also contain secrets.
- `bun scripts/eval-coauthor.ts --measure-only` reported 1,941 prompt characters and 11,436 tool characters, or 13,377 combined. With the serialized tools array the total is 13,385. No live model runs were used.
- `bun run build`, `bun run check` (6,417 tests across 265 files) and the full `bun run check:fast` passed. The first parallel run measured 31.13 CPU seconds against the markup streaming test's 30-second limit. The test times sending after context assembly. Both storage modes passed in the serial suite and the final parallel suite without changes to the test or its limit.
- `bun scripts/check-private-terms.ts --range master..HEAD` exited successfully but skipped the scan because the denylist is absent.

### Responses

- 1-zppa.1: fixed in 2490a436b94b5c8999af5a0c193dbcc6dcdec1ae
- 1-zppa.2: fixed in 2490a436b94b5c8999af5a0c193dbcc6dcdec1ae
- 1-zppa.3: fixed in 2490a436b94b5c8999af5a0c193dbcc6dcdec1ae
- 1-zppa.4: fixed in 2490a436b94b5c8999af5a0c193dbcc6dcdec1ae
- 1-zppa.5: fixed in 06c3589ae83e36b0f6dbf3e2c0ba2db2bb609efa
- 2-d57d.6: fixed in 627be97eeb4860dce0689d7f54094398c8c11117
- 2-d57d.7: fixed in 627be97eeb4860dce0689d7f54094398c8c11117
- 3-2913.3: fixed in cac70c6986661a5781d008d22f3cf0217c364b8b

## Rulings

- Round 3: fix, by mcp:launch:f1e573ab7c00bb0f19e03b026201b27c2d3f51c1fc4b00e9bf67c03cd74a5bd8, 2026-12-26T05:29:06.971Z: Fix 3-2913.3 in sceneVisibility so revealed/planted/implied/paid-off records keep their text and World cards while distinct concealed secrets stay hidden

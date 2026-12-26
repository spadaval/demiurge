# Architecture — Mission `worldcrafter-4jvf`

Codebase-verified module contracts, storage/sync/undo/read registration points, unified temporal resolver built on `app/src/time/holds.ts`, cross-build compatibility boundary, and shared hotspot serialization inspected at `405ec020` (`master`).

---

## 1. Verified Baseline Measurements & Root Causes (`405ec020`)

- **Co-author prompt & tool schemas:**
  - `app/src/agent/prompt.ts`: `defaultSystemPrompt("plan")` = `9,731` chars (`CRAFT_GUIDANCE` from `.agents/skills/story-sketch/craft.md` = `4,111` chars locked by `app/src/agent/prompt.test.ts`; `TOOL_MECHANICS` = `5,399` chars).
  - `app/src/agent/co-author-tools.ts` + `app/src/story/write-schema.ts`: 7 tool schemas = `12,833` chars (`write` = `8,753` chars; other 6 tools = `4,080` chars). Total baseline = `22,564` chars.
  - Non-`write` floor after removing `craft.md` = `9,700` chars. Realistic targets: `~11k–12k` chars after `worldcrafter-kv1y` (before Schema v2) and `<= 14k` chars after `worldcrafter-nxmx` adds Schema v2 kinds.
- **Undated timeline diagnosis:**
  - `app/src/agent/proposal-plan.ts:26` (`PROPOSAL_MUTATIONS`) exposes only legacy mutations whose `addEvent` (`app/src/story/tools.ts:895`) accepts `{ id, label, summary }` with no positions/constraints/participants/causes. Folding `Process` into the Co-author is owned by `worldcrafter-qltf` (`worldcrafter-9t1b`); until `worldcrafter-qltf` lands, multi-era dating is proven through the Co-author's `write` directly.
- **Existing temporal resolver (`app/src/time/holds.ts`):**
  - `holdsAtEvent(chronology, entries, event)` and `holdsAt(chronology, entries, scene)` ALREADY evaluate base value + event-anchored changes via `stateAt(chronology, fact, event, at)` returning `{ status: "holds" | "absent" | "uncertain", candidates, reasons }` with all 6 uncertainty reasons (`during`, `unordered`, `unordered_changes`, `unknown_event`, `same_event`, `contradiction`).
  - Generation already consumes this via `gatherWorldContext` (`app/src/context/gather.ts:124`) anchored at `sceneEventId(documentId)`.
- **Stored `"Main"` name (`app/src/storage/versions.ts:311`):**
  - `mainVersion()` stores `name: "Main"` in the version record, and `app/src/app/history-control.tsx:112` tests `name !== "Main"` (`versions-dialog.tsx:421,1031`). `worldcrafter-bdt3` introduces `displayWorldlineName(version)` (`version.id === MAIN && version.name === "Main" ? "Prime" : version.name`), replaces string checks with `version.id === MAIN`, rejects creating a duplicate `"Prime"`/`"Main"` name, and leaves stored `WorldVersion.name` untouched so `worldcrafter-6sjz` merges cleanly.
- **Fail-closed parser on old builds (`405ec020`):**
  - `storyFromRecords` (`app/src/story/store.ts:296`) fails closed on unknown `StoryRecordKind` with `"Reload this tab to update the app"`.
  - `checkEventKeys` (`app/src/story/story.ts:1512`) and `checkCount` (`app/src/story/story.ts:1093`) fail closed on unknown keys (`parentEventId`, `about`).
  - **Cross-build compatibility contract:** New builds MUST NOT write new kinds/fields until the writer explicitly uses them (preserving full two-way sync with `405ec020` on untouched worlds). Once a new device writes `eraConfig`/`parentEventId` (`worldcrafter-1tm3`) or Schema v2 kinds/`count.about` (`worldcrafter-jpmc`), an older build (`405ec020`) fails closed cleanly with the reload boundary without damaging server data and reopens cleanly after updating. Extended `app/scripts/sync-builds-trial.ts` tests BOTH paths.

---

## 2. Schema Contracts

### 2.1 Time Slice (`worldcrafter-1tm3`)

1. **`EraConfig` (singleton `StoryRecordKind`: `"eraConfig"`, key `"eraConfig"`):**
   ```ts
   export interface Era {
     readonly id: string;
     readonly label: string;        // e.g. "BT", "AT"
     readonly name: string;         // e.g. "Before Tide"
     readonly direction: "backward" | "forward";
     readonly epoch: number;        // anchor year on WORLD_FRAME clock
     readonly present?: number;
   }
   export interface EraConfig {
     readonly eras: readonly Era[]; // small whole-value array
   }
   ```
   - Pure parse/format layer over existing numeric `Position.start` / `Position.end` (`app/src/time/timeline.ts:62`). Zero migration of stored `Position` records.

2. **Fractal `TimeEvent` (`app/src/time/timeline.ts:55`):**
   ```ts
   export type TimeEvent = {
     id: EventId;
     label: string;
     summary: string;
     parentEventId?: EventId;
   };
   ```
   - **Command validation:** Local commands reject a `parentEventId` that doesn't exist or forms a cycle (`eventWithin` check matching `folderWithin` in `app/src/story/commands.ts:2379`).
   - **Deterministic sync cycle-breaking & missing-parent rule:** Two offline devices can nest `A` under `B` and `B` under `A` (touching different `event` records, so `TOGETHER` cannot prevent it), or one can delete `P` while another nests `C` under `P`. Therefore:
     - `storyFromJson` and `storyFromRecords` MUST NOT refuse to open a world containing a synced cycle or dangling `parentEventId`.
     - A pure normalization/projection step (`resolveEventHierarchy(events)`) breaks any cycle deterministically at the **lexicographically largest `EventId`** in the cycle (treating that edge as severed root and emitting a non-blocking `TimelineProblem` so the writer sees and fixes it) and treats any dangling `parentEventId` as root.
     - Both merge orders (`A→B` then `B→A`, and reverse), concurrent delete vs reparent, and Undo after sync are verified by tests.
   - **Chronology compilation:** Each non-cyclic `child.parentEventId === parent.id` compiles as implicit `child during parent` containment; explicit `Constraint` (`relation: "during"`) remains available for overlapping non-tree spans.
   - **`removeEvent` (`app/src/story/commands.ts:1624`):** Reparents children of the removed event to `removed.parentEventId` (or root), matching folder deletion semantics (`app/src/story/commands.ts:1976`).

### 2.2 World Engine Schema v2 (`worldcrafter-jpmc`)

All growing collections are stored **one record per entry** with identity-built keys (`storyRecordId` in `app/src/story/store.ts:142`) so `splitRecord` (`app/src/storage/change-log.ts`) never suffers whole-array merge conflicts.

1. **`Relationship` (`StoryRecordKind`: `"relationship"`, key `relationship/<id>`):**
   ```ts
   export interface Relationship {
     readonly id: string;
     readonly from: Ref;
     readonly to: Ref;
     readonly kind: string;          // normalized forward predicate, e.g. "mentors", "rival of"
     readonly inverseKind?: string;  // optional inverse for asymmetric ties, e.g. "mentored by"
     readonly note: string;
     readonly since?: EventId;
     readonly until?: EventId;
   }
   ```
   - `Membership` (`app/src/story/story.ts`) stays stored untouched (~23 consuming modules including `app/src/story/learning.ts:485`); UI and `write` unify `Membership` and `Relationship`.
   - When `inverseKind` is omitted, `kind` is read symmetrically on both ends; asymmetric ties supply `inverseKind` so both dossiers read grammatically (`from` sees `kind to`, `to` sees `inverseKind from`). Normalize `kind`/`inverseKind` (trimmed, collapsed whitespace, lowercase).

2. **`EntityState` (`StoryRecordKind`: `"entityState"`, tagged identity keys):**
   - **Baseline key:** `entityState/<subjectKind>/<subjectId>/<normalizedAttribute>/baseline`
   - **Event key:** `entityState/<subjectKind>/<subjectId>/<normalizedAttribute>/event/<encodedEventId>`
   - Distinct tagged path segments guarantee an event literally named `"baseline"` (`.../event/baseline`) NEVER collides with the initial starting state (`.../baseline`).
   ```ts
   export const RESERVED_STATE_ATTRIBUTES = ["location", "heldBy", "status"] as const;
   export interface EntityState {
     readonly id: string;
     readonly subject: Ref;
     readonly attribute: string;     // normalized canonical key
     readonly event?: EventId;       // omitted = baseline starting condition
     readonly value: Ref | string;   // value (never delta)
     readonly note?: string;
   }
   ```
   - `normalizeStateAttribute`: trims, collapses whitespace/separators, canonicalizes reserved aliases (`"held by"`/`"held_by"`/`"heldBy"` → `"heldBy"`, `"loc"`/`"location"` → `"location"`, `"status"` → `"status"`), lowercases custom keys.
   - `heldBy` lives on objects/items (`subject = object:...`, `value = actor:...`); an actor's Inventory is the inverse query over `heldBy`.

3. **`Etude` & `EtudeLink` (`StoryRecordKind`: `"etude"` key `etude/<id>`, `"etudeLink"` key `etudeLink/<etudeId>/<targetKind>/<targetId>`):**
   ```ts
   export interface Etude {
     readonly id: string;
     readonly title: string;
     readonly summary: string;
     readonly scope: "world" | "story";
     readonly since?: EventId;
     readonly until?: EventId;
     readonly outcome?: "resolved" | "abandoned";
   }
   export interface EtudeLink {
     readonly etudeId: string;
     readonly target: Ref; // event, scene, actor, entity, object, drive, openQuestion
   }
   ```
   - **Derived status:** Never stored. World Etudes derive `dormant` / `active` / `ended` (`outcome ?? "resolved"`) / `uncertain` at story-time event `E` from `since`/`until`. Story Etudes derive extent from linked scenes in telling order (only evaluated in scene-aware telling-order projection).
   - **Orphan resilience:** Views and `storyFromJson` tolerate/skip orphan `EtudeLink` records whose `etudeId` was deleted concurrently on another device.

4. **`Count.about` (`app/src/story/story.ts`):**
   - Optional `about?: Ref[]` (small whole-value array) linking numeric ranks, faction standings, or supplies to entities/factions.

---

## 3. Mandatory 9-Point Registration Checklist

Every new `StoryRecordKind` (`eraConfig` in `worldcrafter-1tm3`; `relationship`, `entityState`, `etude`, `etudeLink` in `worldcrafter-jpmc`) MUST be registered in all **9** places:

1. **Schema & parser:** `app/src/story/story.ts` and `app/src/time/timeline.ts`.
2. **Storage adapter projection:** `STORY_RECORD_KINDS`, `storyToRecords`, `recordsToStory` in `app/src/story/store.ts:88-315`.
3. **Undo reference graph:** `RecordData` and `RULES` in `app/src/undo/references.ts:62` (compile-time exhaustive).
4. **History wording:** `KINDS` map in `app/src/undo/describe.ts:122` (not caught by `tsc`, must be explicitly tested).
5. **Sync field groups:** `TOGETHER` in `app/src/sync/combine/merge.ts:75` (evaluate compound invariants such as `EntityState` `value`+`note` or `Etude` `until`+`outcome`).
6. **Trash read projection:** `activeStory` in `app/src/story/trash.ts:82` (exclude trashed refs from `Relationship`, `EntityState`, `EtudeLink`, `Count.about`).
7. **`removeEvent` cascade:** `app/src/story/commands.ts:1624` (reparent `parentEventId`, clear `since`/`until`, remove/clean event-anchored `EntityState` with Undo round-trip).
8. **Article folding:** `app/src/story/wiki.ts:490` (rewrite `Ref` fields; if folding produces two `EntityState` rows sharing `(into, attribute, taggedEventKey)`, target `into` wins deterministically and dropped source value is appended to `note` — tested with both `/baseline` and `/event/baseline`).
9. **Read, query & model-inspection side:** `app/src/story/render.ts`, `app/src/story/queries.ts`, `app/src/agent/inspect.ts`, `app/src/story/edit-report.ts`, and Co-author `read` & `search` (in `worldcrafter-nxmx` for Schema v2).

---

## 4. Unified Temporal Resolver (`worldStateAt` + `sceneWorldContext` on `holds.ts`)

Instead of duplicating `app/src/time/holds.ts`, `worldcrafter-nxmx` extracts/shares `stateAt`'s exact evaluation core (`holds` | `absent` | `uncertain` with `candidates` and all 6 `Uncertainty` reasons: `during`, `unordered`, `unordered_changes`, `unknown_event`, `same_event`, `contradiction`):

1. **Pure Story-Time Resolver (`app/src/story/world-state.ts` — reusable by future IF `worldcrafter-okm8`):**
   ```ts
   export type ValueState<T> =
     | { readonly status: "holds"; readonly value: T; readonly since: EventId | null }
     | { readonly status: "absent"; readonly since: EventId | null }
     | { readonly status: "uncertain"; readonly candidates: readonly { value: T | null; since: EventId | null }[]; readonly reasons: readonly Uncertainty[] };

   export interface WorldStateSnapshot {
     readonly eventId: EventId;
     readonly worldEtudes: readonly { etude: Etude; status: "active" | "dormant" | "ended" | "uncertain"; reasons?: readonly Uncertainty[] }[];
     readonly memberships: readonly { membership: Membership; state: ValueState<true> }[];
     readonly relationships: readonly { relationship: Relationship; state: ValueState<true> }[];
     readonly entityStates: ReadonlyMap<string, ReadonlyMap<string, ValueState<EntityState>>>;
     readonly inventory: ReadonlyMap<string, readonly ValueState<EntityState>[]>; // inverse heldBy
     readonly drives: readonly { drive: Drive; state: ValueState<true> }[];
     readonly counts: readonly { count: Count; state: ValueState<number> }[];
   }

   export function worldStateAt(story: Story, chronology: Chronology, eventId: EventId): WorldStateSnapshot;
   ```
   - Strictly story-time: does NOT compute telling-order Story Etudes or reader knowledge.
2. **Scene-Aware Telling-Order Projection (`sceneWorldContext(story, chronology, sceneId)`):**
   - **Story-time anchor:** Uses `sceneEventId(documentId)` (matching `holds.ts` & `app/src/context/gather.ts:124`) rather than picking an arbitrary element from sorted `scene.depicts`.
   - **Unanchored / multi-event `depicts` / transfer spans:** If the scene has no placement yet, reports `placementHint` / uncertainty explicitly. If the scene spans a transfer or depicts multiple events with conflicting state, `holds.ts`'s `during` / `same_event` / `unordered` reasons surface the uncertainty rather than picking an ID-sorted first/last event.
   - **Telling-order slice:** Computes active **Story `Etude`s** (from linked scenes in `story.scenes` order) and **Reader Knowledge** (`learning.ts` / `revealedBy`), so two scenes retelling the same event on opposite sides of a revelation or arc get distinct, accurate telling-order contexts.
   - **Spoiler-free outgoing slip invariant:** Outgoing scene slips (`gatherWorldContext`) include only values that `hold` at `sceneEventId` AND are permissible for the scene's telling position; later secrets and uncertain future values are strictly excluded (verified by tests on retellings, unanchored scenes, and transfer-spanning scenes).
   - **Legacy `StoredFacts` coexistence:** `gatherWorldContext` reads both legacy `StoredFacts` and new `EntityState`; when both define the same `(subject, normalizedAttribute)`, `EntityState` takes precedence while untouched legacy entries continue working unchanged.

---

## 5. Deterministic Lazy `notes` → Plate Conversion (`worldcrafter-gdym`)

- **Dossier v1 (`worldcrafter-31xw`):** Renders `notes` directly in the main column whenever `documentId === undefined` (zero writes on view).
- **Schema v2 (`worldcrafter-gdym`):** On first prose edit of an entity with non-empty `notes` and `documentId === undefined`, creates the Plate document in the same transaction using deterministic IDs derived from `articleRef` (`doc:article:${ref.kind}:${ref.id}` on first conversion, `doc:article:${attempt}:${ref.kind}:${ref.id}` for retries `>= 2` so retries never collide with IDs ending in `:2`, and `BLOCK_ID_CHARS`-compatible paragraph block IDs `blk-${encodedDocId}-${index}` so older builds can open and save converted articles), sets `documentId`, and clears `notes`. Two offline devices editing the same entity converge on one document ID during sync instead of minting duplicates.
- `write` accepts `body` only when an entity has no prose document yet; `editProse` modifies existing prose.

---

## 6. Prompt & Tool Diet & Eval Serialization (`worldcrafter-4c92` → `worldcrafter-1tm3` → `worldcrafter-kv1y` → `worldcrafter-pq2y`)

- **Strict serialization of `write` & `write-schema.ts`:**
  1. `worldcrafter-4c92` establishes the from-scratch fixture and `N = 5` real-model baseline on pre-change `master` (covering all kinds `worldcrafter-kv1y` will tier: `counts`, `versions`, `candidates`, `readerQuestions`, `deliberateGaps`, containers).
  2. `worldcrafter-1tm3` adds `eraConfig` and `parentEventId` to `write`.
  3. `worldcrafter-kv1y` re-measures pre-diet baseline on post-`1tm3` `master`, moves `CRAFT_GUIDANCE` (`4,111` chars) into an opt-in `"Story Sketch / Brainstorm"` preset, dedupes `TOOL_MECHANICS`, compacts & tiers `write` toward `~11k–12k` chars, and exposes `Tool schemas` size in `"What is sent"`. Local `llama.cpp` fallback is implemented **only** if a reachable `llama.cpp` endpoint (`DEMIURGE_EVAL_LOCAL_URL`) is actually measured; otherwise one hosted-validated encoding ships and a follow-up item is filed.
  4. `worldcrafter-nxmx` extends `write` (and `read`/`search`/`Check scene`) with Schema v2 kinds.
  5. `worldcrafter-pq2y` re-runs the exact `N = 5` eval on the assembled build (size target `<= 14k` chars + new-kind classification accuracy) plus the end-to-end braindump→`Check scene` before/after continuity eval.

---

## 7. Shared Hotspot Files & Sibling-Mission Coordination

- **Hotspots serialized by the item DAG:**
  - `styles.css`, `controls.css`, `DESIGN.md`: `worldcrafter-o645` first, then scoped additions in `8kq9`, `syza`, `kv1y`, `31xw`, `gdym`.
  - `story.ts`, `store.ts`, `commands.ts`, `write.ts`, `write-schema.ts`: strictly linear `4c92` → `1tm3` → `kv1y` → `jpmc` → `nxmx` → `pq2y`.
  - `rail.tsx`, `router.tsx`, `pages.tsx`: `bdt3` copy only → `31xw` (retire Cast) → `gdym` (add Etudes).
- **Sibling missions:**
  - **`worldcrafter-ezlm` (`worldcrafter-giw1` building):** Sync history engine. `worldcrafter-jpmc` runs `combine-trial.ts` and `sync-builds-trial.ts` against assembled `master`.
  - **`worldcrafter-9t1b` (`worldcrafter-qltf`, `worldcrafter-kdz0`, `worldcrafter-swgq`):** `worldcrafter-qltf` owns folding Scratchpad `Process` & bookkeeping into Co-author messages; `worldcrafter-kv1y` updates `DESIGN.md` for the foot-anchored landing state while preserving open/closed persistence, active conversation persistence, and `Unfinished` leaving-the-world guards so `worldcrafter-kdz0` & `worldcrafter-swgq` integrate cleanly. `worldcrafter-nxmx` updates `Check scene`'s target guidance wherever active on `master`.
  - **`worldcrafter-mtnr` (`worldcrafter-9xrl`, `worldcrafter-6sjz`):** `worldcrafter-bdt3` uses a non-destructive display helper keyed on `MAIN` and keeps stored `WorldVersion.name` & ID `main` untouched so `worldcrafter-9xrl` and `worldcrafter-6sjz` merge cleanly.
  - **`worldcrafter-khao`:** Resolved empirically by `worldcrafter-4jvf`; closed by `worldcrafter-pq2y` with Sumeet's recorded 2026-12-25 decision.

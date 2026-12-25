# Architecture — Mission `worldcrafter-4jvf`

Codebase-verified module contracts, storage/sync/undo registration points, pure resolver signature, and shared hotspot files inspected at `405ec020` (`master`).

---

## 1. Verified Baseline Measurements & Root Causes (`405ec020`)

- **Co-author prompt & tool schemas:**
  - `app/src/agent/prompt.ts`: `defaultSystemPrompt("plan")` is `9,731` chars (`CRAFT_GUIDANCE` verbatim from `.agents/skills/story-sketch/craft.md` = `4,111` chars, locked by `app/src/agent/prompt.test.ts`; `TOOL_MECHANICS` = `5,399` chars).
  - `app/src/agent/co-author-tools.ts` + `app/src/story/write-schema.ts`: 7 tool schemas total `12,833` chars (`write` = `8,753` chars, including 139 repetitions of `"type":"string"` ≈ `2.1k`; the other 6 tools = `4,080` chars). Total baseline = `22,564` chars.
  - Non-`write` floor after removing `craft.md` = `5,620 + 4,080 = 9,700` chars. Realistic post-diet target = `~11k–12k` chars (keeping one `write` tool for atomic forward-ref `kind:id` validation).
- **Undated timeline diagnosis:**
  - `app/src/agent/proposal-plan.ts:26` (`PROPOSAL_MUTATIONS`) exposes only legacy mutations whose `addEvent` (`app/src/story/tools.ts:895`) takes `{ id, label, summary }` and has no tools for positions, constraints, causes, participants, knowledge, or counts. Folding Process into Co-author (`worldcrafter-qltf` in `worldcrafter-9t1b`) fixes ingestion through `write` (which already supports `when` and `order`).
- **Article & event views:**
  - `app/src/app/article-page.tsx` + `app/src/app/inspector.css:768-860`: `.article-page` renders `1fr | 640px | 1fr` with unedged `.infobox`; entities with `notes` and `documentId === undefined` show an empty center column.
  - `app/src/app/record-page.tsx`: read-only event view printing `"Touched by"` and `event_unreferenced` gaps on backstory events.
  - `app/src/app/planning-cast.tsx`: duplicates People/Organizations folders solely to list `Drive` records.

---

## 2. Schema Contracts

### 2.1 Time Slice (`worldcrafter-1tm3`)

1. **`EraConfig` (singleton story record `eraConfig`):**
   ```ts
   export interface Era {
     readonly id: string;
     readonly label: string;        // short code, e.g. "BF", "AF"
     readonly name: string;         // display name, e.g. "Before Fall"
     readonly direction: "backward" | "forward";
     readonly epoch: number;        // anchor year on WORLD_FRAME clock
     readonly present?: number;     // optional "now" year marker
   }
   export interface EraConfig {
     readonly eras: readonly Era[]; // small whole-value array
   }
   ```
   - Pure parse/format layer over existing numeric `Position.start` / `Position.end` (`app/src/time/timeline.ts:62`). Zero migration of stored `Position` records.
   - Stored as a singleton `StoryRecordKind` (`"eraConfig"`, key `"eraConfig"`).

2. **Fractal `TimeEvent` (`app/src/time/timeline.ts:55`):**
   ```ts
   export type TimeEvent = {
     id: EventId;
     label: string;
     summary: string;
     parentEventId?: EventId;
   };
   ```
   - Validation in `app/src/time/timeline.ts` and `app/src/story/commands.ts`: `parentEventId`, if present, must reference an existing `TimeEvent` and form no cycle (`eventWithin` check matching `folderWithin` in `app/src/story/commands.ts:2379`).
   - Chronology compilation (`app/src/time/`): treats `child.parentEventId === parent.id` as implicit `child during parent` containment while leaving explicit `Constraint` (`relation: "during"`) available for overlapping non-tree spans.
   - `removeEvent` (`app/src/story/commands.ts:1624`): reparents deleted event's children to `deleted.parentEventId` (or clears `parentEventId` to top level), matching folder deletion semantics (`app/src/story/commands.ts:1976`).

### 2.2 World Engine Schema v2 (`worldcrafter-jpmc`)

All growing collections are stored **one record per entry** with identity-built keys (`storyRecordId` in `app/src/story/store.ts:142`) so `splitRecord` (`app/src/storage/change-log.ts`) never suffers whole-array merge conflicts across synced devices.

1. **`Relationship` (`StoryRecordKind`: `"relationship"`, key `relationship/<id>`):**
   ```ts
   export interface Relationship {
     readonly id: string;
     readonly from: Ref;
     readonly to: Ref;
     readonly kind: string;      // e.g. "sibling of", "rival of", "subsidiary of"
     readonly note: string;
     readonly since?: EventId;
     readonly until?: EventId;
   }
   ```
   - `Membership` (`app/src/story/story.ts`) stays stored untouched so all ~23 consuming modules (including `app/src/story/learning.ts:485`) continue working with zero migration; UI and `write` unify `Membership` and `Relationship`.
   - Boundary rule: enduring ties only; never one-off events (`Event`), never geographic `location` or `heldBy` (`EntityState`).

2. **`EntityState` (`StoryRecordKind`: `"entityState"`, identity key `entityState/<subjectKind>/<subjectId>/<normalizedAttribute>/<eventId | "baseline">`):**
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
   - Attribute normalization helper (`normalizeStateAttribute`): trims, collapses whitespace/separators, maps aliases (`"held by"` / `"held_by"` / `"heldBy"` → `"heldBy"`, `"loc"` / `"location"` → `"location"`, `"status"` → `"status"`), lowercases custom keys so duplicate records never split on casing/spacing.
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
   - **Derived status:** Never stored. For a World Etude at story-time `eventId`: `dormant` (before `since`), `active` (at/after `since` and before `until`), or `ended` (`outcome ?? "resolved"`, at/after `until`), or `uncertain` if ordering against `since`/`until` is unresolved.
   - **Two clocks:** `scope: "world"` spans story-time (`since`/`until`); `scope: "story"` spans telling order via linked scenes.
   - **Orphan resilience:** If an Etude is deleted on Device A while Device B adds an `EtudeLink`, `storyFromJson` tolerates or views silently skip orphan `EtudeLink` records whose `etudeId` is absent.

4. **`Count.about` (`app/src/story/story.ts`):**
   - Optional `about?: Ref[]` (small whole-value array, matching `Fact.about`) linking numeric ranks, faction standings, or supplies directly to entities/factions.

---

## 3. Mandatory Registration Checklist for Every New Record Kind

Every new `StoryRecordKind` (`eraConfig` in `worldcrafter-1tm3`; `relationship`, `entityState`, `etude`, `etudeLink` in `worldcrafter-jpmc`) MUST be registered in all seven places:

1. **Schema & parser:** `app/src/story/story.ts` (`Story`, `newStory`, `storyFromJson`, `storyToJson`) and `app/src/time/timeline.ts` (for `TimeEvent.parentEventId`).
2. **Storage adapter projection:** `STORY_RECORD_KINDS`, `storyToRecords`, `recordsToStory` in `app/src/story/store.ts:88-315`.
3. **Undo reference graph:** `RecordData` and `RULES` in `app/src/undo/references.ts:62` (enforced by TypeScript exhaustiveness).
4. **Sync field groups:** `TOGETHER` in `app/src/sync/combine/merge.ts:75` (evaluate compound fields such as `EntityState` `value`+`note` or `Etude` `until`+`outcome` so split edits never produce invalid states).
5. **Trash read projection:** `activeStory` in `app/src/story/trash.ts:82` — exclude relationships, entity states, counts (`about`), and `EtudeLink` targets referencing trashed records so trashed actors/objects/entities never leak into views or `worldStateAt`.
6. **`removeEvent` cascade:** `app/src/story/commands.ts:1624` — clear `since`/`until` on `Relationship` & `Etude`, clear/remove `EntityState` anchored to removed `event` (or promote/clean deterministically and test round-trip Undo), and reparent `TimeEvent.parentEventId`.
7. **Article folding (`app/src/story/wiki.ts:490`):** Rewrite `Ref` fields in `Relationship`, `EntityState`, `EtudeLink`, and `Count.about` when folding `from` into `into`. When folding produces two `EntityState` records sharing `(into, attribute, event ?? "baseline")`, **target (`into`) wins deterministically** and the dropped source value is appended to the surviving record's `note` (never silently discarded, never throwing duplicate-key errors).
8. **Cross-build sync trial:** Run `bun scripts/sync-builds-trial.ts` and `bun scripts/combine-trial.ts` to verify an older build and the new build sync cleanly without corrupting each other.

---

## 4. Pure World State Resolver (`worldStateAt`)

New pure module `app/src/story/world-state.ts` (zero storage writes, zero UI imports, directly reusable by future IF `worldcrafter-okm8`):

```ts
export type TemporalCertainty = "certain" | "uncertain";

export interface ResolvedValue<T> {
  readonly value: T;
  readonly certainty: TemporalCertainty;
  readonly candidates?: readonly T[]; // populated when partial order leaves ambiguity
}

export interface WorldStateSnapshot {
  readonly eventId: EventId;
  readonly activeEtudes: readonly { etude: Etude; status: "active" | "dormant" | "ended" | "uncertain" }[];
  readonly memberships: readonly { membership: Membership; certainty: TemporalCertainty }[];
  readonly relationships: readonly { relationship: Relationship; certainty: TemporalCertainty }[];
  readonly entityStates: ReadonlyMap<string, ReadonlyMap<string, ResolvedValue<EntityState>>>; // refKey -> attr -> state
  readonly inventory: ReadonlyMap<string, readonly ResolvedValue<EntityState>[]>; // holderRefKey -> held objects
  readonly drives: readonly { drive: Drive; certainty: TemporalCertainty }[];
  readonly counts: readonly { count: Count; value: ResolvedValue<number | string> }[];
}

export function worldStateAt(story: Story, eventId: EventId): WorldStateSnapshot;
```

- **Keyed strictly by `EventId`** (never scene index). A scene resolves its story-time anchor via `scene.depicts`.
- Uses the compiled chronology partial order (`app/src/time/`): if two `EntityState` updates for the same `(subject, attribute)` are mutually unordered relative to `eventId`, `certainty` is `"uncertain"` and both appear in `candidates` (never picking arbitrarily by array index).
- Reader knowledge (`app/src/story/learning.ts`) stays on telling order (`story.scenes`).

---

## 5. Deterministic Lazy `notes` → Plate Body Conversion (`worldcrafter-jpmc`)

- **Dossier v1 (`worldcrafter-31xw`):** Read-only/direct display of `notes` in the center column whenever `documentId === undefined` (zero writes on view).
- **Schema v2 (`worldcrafter-jpmc`):** On the first prose edit of an entity with non-empty `notes` and `documentId === undefined`, create the Plate document using **deterministic IDs derived from `articleRef`** (e.g., `doc:article:${ref.kind}:${ref.id}` and deterministic paragraph block IDs `blk:${docId}:${index}`) inside the same storage transaction that sets `documentId` and clears `notes`. Two offline devices editing the same entity independently converge on the same document ID during sync instead of minting orphan duplicates.
- `write` tool accepts `body` only when an entity has no prose document yet; `editProse` modifies existing prose.

---

## 6. Prompt & Tool Diet Architecture (`worldcrafter-kv1y`)

- **`app/src/agent/prompt.ts` & `app/src/agent/prompt.test.ts`:** Extract `CRAFT_GUIDANCE` (`4,111` chars) into an opt-in `"Story Sketch / Brainstorm"` prompt preset; update `prompt.test.ts` to assert preset inclusion rather than default inclusion. Dedupe repeated `kind:id` and clearing rules across `TOOL_MECHANICS` and `write`.
- **`app/src/story/write-schema.ts` & `app/src/agent/co-author-tools.ts`:**
  - Keep **one `write` tool** for atomic forward-ref `kind:id` resolution.
  - Tier specialized kinds (`counts`, `versions`, `candidates`, `readerQuestions`, `deliberateGaps`, containers) behind concise on-demand schema reference (`read` / help hint) while keeping core worldbuilding kinds always documented.
  - Compact repetitive JSON Schema definitions; detect grammar-constrained local provider profiles (e.g., `llama.cpp` endpoints) and fall back automatically to full JSON Schema (still benefiting from removing `craft.md` and deduping prompt text) if compact encoding degrades grammar-constrained eval scores.
- **`app/src/app/context-viewer.tsx` / `app/src/agent/`:** Pass actual serialized tool schema character length into the Agent Slip (`"What is sent"`) alongside system prompt and world context.
- **Assumption:** Local `llama.cpp` grammar-constrained profiles may reject compact/untyped `write` schemas. *Verified by:* running `worldcrafter-4c92`'s real-model eval harness in `worldcrafter-kv1y` against configured models (and documenting exact local-profile fallback behavior).

---

## 7. Shared Hotspot Files & Sibling-Mission Coordination

- **Hotspot files touched by multiple items (avoid parallel edits on overlapping files):**
  - `app/src/app/styles.css`, `app/src/app/controls.css`, `DESIGN.md` (`worldcrafter-o645` first, then minor additions in `worldcrafter-1tm3`, `worldcrafter-kv1y`, `worldcrafter-31xw`, `worldcrafter-jpmc`).
  - `app/src/story/story.ts`, `app/src/story/store.ts`, `app/src/story/commands.ts`, `app/src/story/write.ts`, `app/src/story/write-schema.ts` (strictly serialized via dependency chain `worldcrafter-1tm3` → `worldcrafter-jpmc` and `worldcrafter-kv1y` → `worldcrafter-jpmc`).
  - `app/src/app/rail.tsx`, `app/src/app/router.tsx`, `app/src/app/pages.tsx` (`worldcrafter-bdt3` copy only, `worldcrafter-31xw` retiring Cast, `worldcrafter-jpmc` adding Etudes).
- **Coordination with active sibling missions:**
  - **`worldcrafter-ezlm` (`worldcrafter-giw1` building):** Sync history engine. Our sync registrations live in `worldcrafter-jpmc` (last item) and run `bun scripts/sync-builds-trial.ts` against assembled `master`.
  - **`worldcrafter-9t1b` (`worldcrafter-qltf`, `worldcrafter-kdz0`, `worldcrafter-swgq`):** `worldcrafter-qltf` owns converting Scratchpad `Process` and `Check scene` bookkeeping into Co-author messages and deleting staged review. `worldcrafter-kv1y` must not duplicate `worldcrafter-qltf`; `worldcrafter-jpmc` updates `Check scene`'s target record guidance in whichever location is active on `master` when `worldcrafter-jpmc` starts (`bookkeeping.ts` or the ready-made Co-author message). `worldcrafter-bdt3` lands early so `worldcrafter-swgq` inherits `Worldlines` / `Prime`.
  - **`worldcrafter-mtnr` (`worldcrafter-9xrl`, `worldcrafter-6sjz`):** `worldcrafter-bdt3` leaves internal IDs (`main`, `WorldVersion`) intact so `worldcrafter-9xrl` and `worldcrafter-6sjz` merge cleanly.
  - **`worldcrafter-khao`:** Resolved by `worldcrafter-jpmc`; the mission lead closes `worldcrafter-khao` with its result once `worldcrafter-jpmc` merges.

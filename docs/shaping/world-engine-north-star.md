# North Star Brief: Demiurge as a World-State Engine & Authoring Studio

**Date:** 2026-12-25 (Rev 4 — settled after Round 2 review and v1–v5 interactive UX comps)  
**Status:** Settled — entering mission execution  
**Base commit inspected:** `405ec020` (`master`)

---

## 1. The Core Thesis & Success Measure

> **The words on the page are 5% of what makes a story great. The other 95% is the living, structured world beneath the surface.**

Novelists historically kept that 95%—relationships, faction standings, inventories, histories, agendas, secrets, active conflicts, and causal consequences—inside their heads only because maintaining a sprawling structured graph by hand was prohibitively tedious. With an AI co-author acting directly on the same typed graph as the writer—backed by transparent context and undo-everything history—maintaining a deep, computable world model is finally achievable.

### Product Identity
- **What Demiurge is:** An **AI-native world-state engine and authoring studio for deep stories**—combining a CRPG-grade structured world model, a serene literary prose editor, and an AI co-author that reads and mutates both directly.
- **Primary target:** Deep, coherent **linear fiction with multiverse author-branching ("Worldlines")**—forking a world to explore alternative directions, edit world state and scenes freely, compare against Prime, and merge winning changes back.
- **Relationship to Interactive Fiction (IF):** We are **not** targeting IF directly, and IF does not fall out of Worldlines automatically (Worldlines are alternatives with one canon; IF makes `Story.scenes` a graph where every route is canon). What linear fiction and future IF (`worldcrafter-okm8`) share is the **pure World State Resolver** (`worldStateAt`)—so designing that resolver cleanly now leaves the door open without distorting the primary authoring UX.

### How We Measure Success (Addressing `worldcrafter-03rp` & Principle 6)
Previous rounds (`worldcrafter-03rp`, `docs/rounds/README.md`) showed that blind short-story judge panels did not move with bible size. Demiurge's thesis is about **long-form multi-era coherence and authoring leverage**, so success is measured directly on realistic long-form worlds:
1. **Real-model tool & extraction eval (baseline before prompt edits → verified after Co-author diet):** Counted pass/fail eval suite on real models (including fast and local models) covering multi-record creation, dating 40 events from a braindump via `write`, cross-referencing, wrong-home classification (Fact vs. Relationship vs. State vs. Etude vs. Drive), and prose edits. Bar: **pass rate at or above baseline**, with total prompt + tool size reported transparently.
2. **Continuity catch rate (before/after Schema v2 eval):** Measured on realistic multi-era worlds—catching genuine structural contradictions (e.g., a character joining a faction already marked defunct in an earlier era, an actor using an item held elsewhere, a scene revealing a secret a viewpoint character does not yet know).
3. **Authoring fluency (baseline recorded on stress-test fixture, re-tested after Timeline, Dossier, and Schema v2):** Timed, step-counted walkthroughs across **both** target screens (4K desktop `3840×2160` and Z Fold inner display `875×915`): ingesting a 10k-char braindump, dating/grouping 40 events across custom eras, scrolling through an entity's temporal evolution and zooming into nested days/beats, and drafting a scene without future spoilers.

### Recorded Decisions Explicitly Superseded or Coordinated
- **`worldcrafter-khao` (Replace catch-all `Fact`):** Settled empirically against a real synced multi-era world export (40 events, 22 actors, 22 entities, 21 facts): **20 of 21 facts** were duplicated entity lore (7), event summaries or mutable state changes (9), relationships/locations (3), or calendar configuration (1). Only **1 of 21** was a genuine plot-tracked secret (`Knowledge`/`reveals` target). `Fact` stays additive (no destructive bulk migration) and narrows to plot-tracked Truths/Secrets while typed primitives take over the other jobs.
- **2026-12-19 Shaping Brief No-Go #6 (*"no RPG trackers"*):** Amended. Structured world-state tracking (`Relationship`, `EntityState`, `Etude`, `Count.about`) is core to the 95% Iceberg Thesis. Visual prompt canvases, executable lorebook scripts, and SillyTavern compatibility remain out of scope.
- **`worldcrafter-2y4g` (Dropping time-anchored entity state):** Amended. Rather than rigid per-kind templates (which cause World Anvil–style form fatigue), we add one minimal, sync-safe, value-based `EntityState` record keyed by `(subject, normalizedAttribute, event ?? "baseline")`.
- **`worldcrafter-qltf` (already open in `worldcrafter-9t1b`):** Owns making Scratchpad `Process` and `Check scene` bookkeeping ready-made messages to the Co-author and retiring staged review (`worldcrafter-ipub`). This work does not duplicate `worldcrafter-qltf`; our Co-author diet and Schema v2 work coordinate directly with it so `Check scene` targets the narrowed typed kinds once Schema v2 lands.
- **Remaining approval flows (explicit end state):** Bible/world mutations apply directly with Undo. **Inline AI prose segments** (`Accept` / `Regenerate`) stay because prose voice requires author judgment.
- **`DESIGN.md` rules explicitly rewritten by the Obsidian & Bone Visual Rework:**
  - *Warm graphite (`#18191c`) & amber-only tint* → crisp **Obsidian & Bone** surface hierarchy (`#090a0d` rail, `#0e1015` ground, `#151821` elevated, `#f7f7f5` bone ink, `#b5bcc9` secondary, `#6c7486` muted) with semantic crisp accents (`#7dd3fc` time/sky, `#6ee7b7` mint gains, `#f87171` red warnings/conflicts, `#fbbf24` gold active arcs).
  - *No borders/edges separating on-page regions* → crisp `1px` architectural hairlines separate macro regions and sticky navigation bars (never wrapped as boxes around individual list rows).
  - *No second panel beside the page* → wide screens support a docked `.side-panel` for the Timeline's Event Editor while preserving a clean single-column flow on the Z Fold. Entity Dossiers intentionally use **zero internal sidebar** (full-width scroll-driven flow + sticky Horizon Bar).
  - *"Lists to read, not a dashboard"* → preserved strictly as anti-clutter discipline (zero 4-column SaaS KPI strips, zero glowing gradient banners, zero box-inside-box noise), while enabling scannable wide-screen tables and structured scroll-driven Dossiers.

---

## 2. Empirical Diagnosis (Grounded in Real Synced World + Code)

Inspecting a real synced multi-era world alongside the current codebase at `405ec020` pinpointed every root cause:

1. **Why a 40-event multi-era timeline rendered alphabetically under "No date yet":**
   - Every record came from a single `Scratchpad Process` run (`40 events`, `22 actors`, `22 entities`, `21 facts`, `19 memberships`, `15 drives`, `3 objects`, with `0 positions`, `0 constraints`, `0 causes`, `0 participants`, `0 knowledge`, `0 counts`, `0 versions`, `0 openQuestions`).
   - **Root cause:** `PROPOSAL_MUTATIONS` (`app/src/agent/proposal-plan.ts:26`) only exposes the legacy mutation subset whose `addEvent` accepts only `{ id, label, summary }` (`app/src/story/tools.ts:895`). Process has **no tool at all** for positions, constraints, causes, participants, knowledge, or counts. Folding Process into the Co-author (`worldcrafter-qltf`, using `write` which already has `when` and `order`) fixes ingestion; adding `EraConfig` adds human-readable custom eras (`60 BF` / `100 AF`) over numeric positions.
2. **Why articles show an empty center column and a right-hand junk drawer (`app/src/app/article-page.tsx`, `app/src/app/inspector.css:768-860`):**
   - All 47 entities in the real world have `summary: undefined`, `documentId: undefined`, and their entire bio dumped into `notes` (duplicated again in `facts`).
   - `.article-page` uses `1fr | 640px | 1fr` with zero edge on `.infobox`, and `.page-head`'s `⋯` visually attaches to `Motivations` in the adjacent column.
3. **22.6k-character baseline prompt + tool bloat (`app/src/agent/prompt.ts`, `app/src/agent/co-author-tools.ts`, `app/src/story/write-schema.ts`):**
   - `defaultSystemPrompt("plan")` is **9,731 chars** (`4,111` chars of verbatim `.agents/skills/story-sketch/craft.md` locked by `prompt.test.ts` + `5,399` chars of `TOOL_MECHANICS` + preamble).
   - Tool JSON schemas add **12,833 chars** (`write` alone is **8,753 chars**; the other six tools are **4,080 chars**) and are hidden from "What is sent."
4. **Co-author sidebar friction (`app/src/app/co-author-view.tsx`, `app/src/app/co-author.css`):**
   - Landing on the conversation list puts the composer at the top over 70% dead void (with `NextSlip` overlaying beneath it), then jumps the composer to the bottom inside a thread. The active model selector is buried inside "What is sent."
5. **Read-only Event dump & redundant `Cast` page (`app/src/app/record-page.tsx`, `app/src/app/planning-cast.tsx`):**
   - Event pages cannot inline-edit `Story time`, participants, causes, or scenes; they display raw graph wording (`Touched by → Cast: ...`) directly above a contradictory `Gaps: Nothing in the story is linked to it yet` nag on backstory events.
   - `Cast` is a pre-Wiki fossil duplicating `People` and `Organizations` folders solely to list `Drive` records.
6. **Flat visual presentation & static wiki trap:**
   - Uniform `#18191c` matte grey surfaces feel unfinished, and static snapshot wikis break down whenever a character transforms across eras (forcing either unreadable text dumps or flat tables full of `until X` / `from X` / `always` noise).

---

## 3. Target Architecture

### Pillar 1 — Disciplined, Sync-Safe World Engine Schema

Keep the existing strengths (`Actor`, `WorldEntity`, `StoryObject`, `Membership`, `Drive`, `Event`, `Cause`, `Knowledge`, `Version`, `Count`, `OpenQuestion`, `Candidate`, `Scene`, and under-the-hood `Frame`/`Correspondence`). Extend the event-anchored pattern with **3 new record kinds + 3 small additions**—with **strict single-home rules** so no field becomes a new junk drawer:

#### Record Boundary Rules (One Home Per Concept)
| Concept | Canonical Home | Explicit Rule (Not Elsewhere) |
|---|---|---|
| **Fact / Truth** *(narrowed)* | `Fact` | Discrete world rule or plot-tracked secret that `Knowledge`, `Version`, or scene `reveals`/`withholds` points at. Not entity lore, not ties, not event summaries. |
| **Event** *(+ fractal `parentEventId`)* | `Event` + `Participant` | Something that *happened* at a point or span in story time (e.g., *"X rescued Y"*), optionally nested under `parentEventId` for fractal zoom (Era → War/Arc → Day → Beat). Never duplicated as a `Relationship`. |
| **Membership** | `Membership` *(kept stored)* | Belonging to an organization/group (`since`/`until` events). Kept stored as-is to avoid migrating ~23 consuming modules (`learning.ts:485`); unified with `Relationship` in the UI and `write` layer. |
| **Relationship** *(new)* | `Relationship` | Enduring interpersonal/inter-entity bond or role (`child of`, `rival of`, `shell corp of`, `mentored by`), with optional `since`/`until` events. Never one-off events, never geographic `location`, never `heldBy`. |
| **EntityState** *(new)* | `EntityState` | Mutable state value anchored to an optional `event` (`undefined` = baseline starting condition): reserved normalized keys **`location`** (where an entity is), **`heldBy`** (on objects/items; inverse view = Inventory), and **`status`** (alive/defunct/healed/faulty), plus normalized free-text attributes. Stores **values, never deltas**. |
| **Count** *(+ `about`)* | `Count` | Numeric quantities, supplies, ranks, and faction reputations (`Count.about?: Ref[]`). Numeric ranks/reputations live here, never in `EntityState`. |
| **Drive** | `Drive` | One actor's specific want, stakes, method, collisions, and turning points. |
| **Etude** *(new)* | `Etude` + `EtudeLink` | A multi-element situation or narrative arc grouping multiple events, scenes, entities, drives, and open questions (e.g., a war/crisis on the World side, or an Act/B-plot questline on the Story side). Distinct from a single `Drive` (one actor's want) and a single `Event` (one occurrence). |
| **EraConfig** *(new)* | `EraConfig` | World-level named eras (`label`, `name`, `direction: "backward" | "forward"`, `epoch`, optional `present`) parsing/formatting numeric positions (`60 BF` ↔ `-60`). Zero position migration. |

#### Exact Sync-Safe Shapes
1. **Fractal `TimeEvent` (`app/src/time/timeline.ts`, Time slice):** Add optional `parentEventId?: EventId` (validated acyclic; compiled as containment in chronology while `during` constraints remain for loose overlapping spans).
2. **`EraConfig` (Time slice):** Singleton world record holding named eras (`{ eras: Era[] }`); small whole-value array.
3. **`Relationship` (Schema v2 slice):** `{ id, from: Ref, to: Ref, kind: string, note: string, since?: EventId, until?: EventId }` — one record per tie.
4. **`EntityState` (Schema v2 slice):** One record per entry, keyed deterministically by `(subject, normalizedAttribute, event ?? "baseline")`: `{ id, subject: Ref, attribute: string, event?: EventId, value: Ref | string, note?: string }`.
   - `attribute` is normalized (trimmed, canonicalized; `heldBy`, `location`, `status` reserved) so `"heldBy"` and `"held by"` never create duplicate records.
   - `event?: EventId` optional: omitted means **baseline / starting condition** before any event overrides it.
   - Values (not deltas) survive event re-dating and partial orders.
5. **`Etude` + `EtudeLink` (Schema v2 slice):**
   - `Etude`: `{ id, title: string, summary: string, scope: "world" | "story", since?: EventId, until?: EventId, outcome?: "resolved" | "abandoned" }`.
   - **Status is derived, not stored:** At any story-time event `E`, a World Etude is `dormant` (before `since`), `active` (after `since` and before `until`), or `ended` (`outcome ?? "resolved"`, after `until`).
   - **Two clocks stay clean:** `scope` is an organizational label (`world` vs. `story`). World Etudes derive extent from story-time `since`/`until`; Story Etudes derive narrative extent from their linked scenes in telling order.
   - `EtudeLink`: Individual identity-keyed records (`etudeLink/<etudeId>/<targetRef>`) linking an Etude to events, scenes, entities, drives, or open questions—matching `participant` (`app/src/story/store.ts:236`) so concurrent edits across devices never conflict on an array. Views silently skip orphan links whose Etude was deleted on another device.
6. **Small whole-value arrays (explicitly acknowledged):** `Count.about` and `EraConfig.eras` are small, rarely contested arrays stored as whole fields; all growing collections (`Relationship`, `EntityState`, `EtudeLink`) are one record per entry.

#### Unifying Entity Body, Sync/Undo/Trash Registrations & Resolver
- **One Canonical Entity Body:** The Plate document (`documentId`) is the single body.
  - **Dossier v1 immediate fix:** Show `notes` in the main body column whenever `documentId` is absent.
  - **Schema v2 lazy conversion:** On first edit of an entity with `notes` and no `documentId`, convert `notes` into a Plate document using **deterministic document and block IDs** derived from `articleRef` so concurrent devices never mint duplicate documents. `write` accepts `body` only when an entity has no prose yet; `editProse` modifies existing prose.
- **Events as State-Transition Views:** No new record stored. `"What changes here"` is computed from all `Membership`, `Relationship`, `EntityState`, `Etude`, `Count` value, `Knowledge`, and `Drive` turns anchored to that `EventId` (replacing `"Touched by"`).
- **Prose vs. State Disagreement Rule:** Prose is the writer's voice; bible state is the world's claim. Neither silently overwrites the other; disagreements surface as non-blocking continuity findings via `check` / `Check scene` / Co-author.
- **Required Registrations for Every New Kind:**
  - `RULES` in `app/src/undo/references.ts`
  - Field groups (`TOGETHER`) in `app/src/sync/combine/merge.ts`
  - `activeStory` cascade in `app/src/story/trash.ts:82` (trashed entities excluded from relationships, state, and Etudes)
  - `removeEvent` cascade in `app/src/story/commands.ts:1624` (clearing/handling `parentEventId`, `since`, `until`, and `EntityState.event`)
  - Article folding in `app/src/story/wiki.ts:490` (deterministic winner rule when folding two articles produces two `EntityState` rows for the same `(attribute, event)`: target article wins, source value preserved in note or conflict)
  - Cross-build sync verification via `bun scripts/sync-builds-trial.ts`.
- **Pure World State Resolver (`worldStateAt`):**
  - **Story Time — `worldStateAt(story, eventId)`:** Pure, unstored function keyed by `EventId` (never by scene index) returning active World Etudes, active Memberships & Relationships, resolved `EntityState` (plus inverse `heldBy` Inventory), active Drives, and `Count` values as of `eventId`. Unordered state relative to `eventId` is explicitly reported as **uncertain** (`docs/rebuild/story-time.md`). A scene supplies its story-time anchor through `scene.depicts`.
  - **Telling Order — Reader Knowledge:** Continues to run in manuscript telling order (`read at` / `story.scenes`).

---

### Pillar 2 — Visual Direction: "Obsidian & Bone" + Scroll-Driven Temporal UX

Settled through 5 interactive comps tested against real multi-era world data on both target screens (**4K desktop `3840×2160`** and **Z Fold inner display `875×915`; `~499px` page width with co-author open**):

- **Obsidian & Bone Palette & Restraint:**
  - Deep crisp surfaces: `--rail: #090a0d`, `--ground: #0e1015`, `--surface-1: #151821`, `--surface-2: #1c202c`.
  - Crisp typography ink: `--ink: #f7f7f5` (bone), `--ink-2: #b5bcc9`, `--ink-3: #6c7486`.
  - Clean semantic accents (zero muddy brown/olive washes): `--time: #7dd3fc` (sky for dates, active markers, zoom links), `--gain: #6ee7b7` (mint for acquisitions/gains), `--danger: #f87171` (red for warnings/losses/conflicts), `--arc: #fbbf24` (gold for active Etudes/turns).
  - **Anti-Slop Rules:** Zero 4-column SaaS KPI strips, zero glowing gradient `ENTERED VIA` callout banners, zero nested boxes around individual rows, zero redundant right-hand status sidebars that only repeat events already on screen.
- **Entity Pages — Scroll-Driven Temporal Dossier (Zero Internal Sidebar):**
  - **Slim Sticky Horizon Bar:** Sits cleanly across the top of the scrolling entity page with a continuous hairline scroll-progress bar, clickable Era jump strip, and live active Era + date coordinate readout. Preserves 100% of page width on both 4K and Z Fold (even with the Co-author open).
  - **Timeless Masthead & Core Overview:** Full-width masthead (`Name`, kind, timeless 1-line summary, `⋯` anchored to the header) and body (`documentId`, or `notes` rendered immediately when no document exists).
  - **Animate-on-Scroll Era Chapters:** Each era/phase of the entity's life unfolds vertically with self-drawing architectural hairlines (respecting `prefers-reduced-motion`). No robotic `Key: Value` rows or `always`/`until X`/`from X` table clutter.
  - **Verb-First Predicates:** State transitions and ties read in natural verb-first grammar—`obtained`, `joined`, `relocated`, `worsened`, `learned`, `pursuing`, `bonded`—so inventory, location, condition, and faction changes scan like a living chronicle rather than a database dump.
  - **Inline Fractal Zoom:** Clicking any multi-day/composite event expands its nested child events (`parentEventId`: Era → Day → Hour/Beat) smoothly inline with animated reveal—zero extra sidebar needed.
- **World Timeline — Complementary Fractal Outliner / Table + Docked Event Editor:**
  - Grouped strictly by **Era** (with **Etude** as a filter once Schema v2 lands, never as spine headers since an event can link to multiple Etudes).
  - Supports expanding/collapsing fractal `parentEventId` hierarchy, inline dating, wide-screen scannable Table view (wide screens only; no horizontal scroll on Fold), and drag-to-order rewriting only affected adjacent `before` constraints.
  - **Unified Event Editor:** Built once—full page on deep links & Z Fold, docked in `.side-panel` on wide screens—with inline-editable When (Era + Year or relative), Parent Event, Summary, Participants, `"What changes here"` (computed transitions), Causality, Accounts, and Scenes. Deletes `"Touched by"` wording and backstory `event_unreferenced` gap nags.

---

### Pillar 3 — Prompt & Tool Diet (Keep One `write`, Realistic ~11k–12k Target)

Current baseline is **22,564 chars** (`9,731` prompt + `8,753` `write` + `4,080` other 6 tools). Even with `craft.md` removed, the non-`write` baseline is `9,700` chars (`5,620` prompt + `4,080` other tools).

- **Keep one `write` tool** to preserve atomic forward-ref validation (`kind:id` in one call); single-turn Undo already covers multi-step agent runs.
- **Diet levers (target: ~11k–12k chars total, down from ~22.6k):**
  1. Move the 4,111-char `craft.md` essay (and its `prompt.test.ts` lock) out of the default prompt into an optional **"Story Sketch / Brainstorm" preset**.
  2. Dedupe `kind:id` and clearing instructions repeated across `TOOL_MECHANICS`, `write`'s description, and field descriptions.
  3. **Compact & tier `write`:** Keep core kinds always documented and specialized kinds (`counts`, `versions`, `candidates`, `readerQuestions`, `deliberateGaps`, containers) on demand; strip redundant JSON Schema boilerplate (`"type":"string"` alone is ~2,100 chars).
  4. **Local-model grammar fallback:** Measure compact encoding against local `llama.cpp` grammar-constrained decoding. If compact encoding breaks grammar-constrained local models, ship compact encoding for hosted/tool-calling providers and keep full JSON Schema (with `craft.md` removed + deduped prompt) as an automatic fallback for grammar-constrained local profiles.
  5. **Co-author Sidebar Polish:** Fix landing state (open directly into the active page's conversation or a fresh thread for it so the composer stays permanently anchored at the foot; thread list behind the existing header toggle), add quiet inline model selector (`376px+`, folded into composer menu on Fold), and expose **tool schema size** inside `"What is sent"`.
- **Coordination with `worldcrafter-qltf`:** `worldcrafter-qltf` (`worldcrafter-9t1b`) owns folding Scratchpad `Process` and bookkeeping into Co-author messages and retiring staged review (`worldcrafter-ipub`).

---

### Pillar 4 — Multiverse Vocabulary: Named Moments vs. Worldlines vs. Future IF

Lock and update `docs/glossary.md` **immediately** (before `worldcrafter-swgq` and `worldcrafter-6sjz` cement "version"/"Main" further), scoped strictly to **UI copy and docs**—keeping internal IDs (`main`, `WorldVersion`, `check:versions`) unchanged:

1. **Named Moments** *(existing glossary term—no third word like "Snapshots")*: Read-only bookmarks along a worldline's history for inspection and rollback (`restoreWorld`).
2. **Worldlines** *(renaming UI "Versions"; default worldline named `Prime`)*: Divergent PR-style full-world branches built directly on `worldcrafter-mtnr`'s mergeable branch engine—frees the word `"Version"` for its existing story-model meaning (conflicting accounts of an event, `app/src/story/story.ts:391`).
   - Full branching workflow (`"Branch worldline from this scene"`, reload-free switch, fork-copy optimization, Story Trees read-only scene context + adoption) follows after `worldcrafter-ezlm` & `worldcrafter-9xrl` land.
3. **Canon Branching (Future IF — `worldcrafter-okm8`):** Explicitly **not** Worldlines; deferred, sharing only the pure `worldStateAt` resolver.

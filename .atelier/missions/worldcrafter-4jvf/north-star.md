# North Star Brief: Demiurge as a World-State Engine & Authoring Studio

**Date:** 2026-12-25 (Rev 5 — aligned with mission `worldcrafter-4jvf` after two-lab plan review)  
**Status:** Settled — entering mission execution (`worldcrafter-4jvf`)  
**Base commit inspected:** `405ec020` (`master`)

---

## 1. The Core Thesis & Success Measure

> **The words on the page are 5% of what makes a story great. The other 95% is the living, structured world beneath the surface.**

Novelists historically kept that 95%—relationships, faction standings, inventories, histories, agendas, secrets, active conflicts, and causal consequences—inside their heads only because maintaining a sprawling structured graph by hand was prohibitively tedious. With an AI co-author acting directly on the same typed graph as the writer—backed by transparent context and undo-everything history—maintaining a deep, computable world model is finally achievable.

### Product Identity
- **What Demiurge is:** An **AI-native world-state engine and authoring studio for deep stories**—combining a CRPG-grade structured world model, a serene literary prose editor, and an AI co-author that reads and mutates both directly.
- **Primary target:** Deep, coherent **linear fiction with multiverse author-branching ("Worldlines")**—forking a world to explore alternative directions, edit world state and scenes freely, compare against Prime, and merge winning changes back.
- **Relationship to Interactive Fiction (IF):** We are **not** targeting IF directly, and IF does not fall out of Worldlines automatically (Worldlines are alternatives with one canon; IF makes `Story.scenes` a graph where every route is canon). What linear fiction and future IF (`worldcrafter-okm8`) share is the **pure story-time World State Resolver** (`worldStateAt`, unified with `app/src/time/holds.ts`)—so designing that resolver cleanly now leaves the door open without distorting the primary authoring UX.

### How We Measure Success (Addressing `worldcrafter-03rp` & Principle 6)
Previous rounds (`worldcrafter-03rp`, `docs/rounds/README.md`) showed that blind short-story judge panels did not move with bible size. Demiurge's thesis is about **long-form multi-era coherence and authoring leverage**, so success is measured directly on realistic long-form worlds:
1. **Real-model `N = 5` tool & extraction eval (pre-change baseline → post-diet → final assembled Schema v2):** Repeated-trial (`N = 5`, `temperature: 0` where supported) pass/fail eval suite on named real models (using env-var credentials under a `$5` cap; never reading keys from server exports) over a **from-scratch** multi-era fixture, covering 40-event braindump dating via `write`, atomic forward-ref creation, every tiered record kind (`counts`, `versions`, `candidates`, `readerQuestions`, `deliberateGaps`, containers), Schema v2 home classification, and prose edits. Bar: mean pass rate non-inferior to baseline (within `-2 percentage points` / observed spread) with exact prompt + tool schema sizes reported (`~11k–12k` post-diet, `<= 14k` assembled vs `22.6k` baseline).
2. **End-to-end before/after continuity eval:** Both base (`405ec020`) and assembled builds ingest the **same from-scratch braindump via Co-author** (zero hand-entered `EntityState` records) and run `Check scene` on drafted scenes containing 6–8 seeded structural contradictions plus 1–2 premature-secret control cases, reporting caught/seeded and false alarms for both.
3. **Two-screen visual & interaction verification:** Verified via `bun run shots`, `bun run check:co-author`, automated WCAG AA contrast tests, and Sumeet's walkthrough on **both** target screens (4K desktop `3840×2160` and Z Fold inner display `875×915`).

### Recorded Decisions Explicitly Superseded or Coordinated
- **`worldcrafter-khao` (Replace catch-all `Fact`):** Settled empirically against a real synced multi-era world export (40 events, 22 actors, 22 entities, 21 facts): **20 of 21 facts** were duplicated entity lore (7), event summaries or mutable state changes (9), relationships/locations (3), or calendar configuration (1). Only **1 of 21** was a genuine plot-tracked secret (`Knowledge`/`reveals` target). `Fact` stays additive (no destructive bulk migration) and narrows to plot-tracked Truths/Secrets while typed primitives take over the other jobs.
- **2026-12-19 Shaping Brief No-Go #6 (*"no RPG trackers"*):** Amended. Structured world-state tracking (`Relationship`, `EntityState`, `Etude`, `Count.about`) is core to the 95% Iceberg Thesis. Visual prompt canvases, executable lorebook scripts, and SillyTavern compatibility remain out of scope.
- **`worldcrafter-2y4g` (Dropping time-anchored entity state):** Amended. Rather than rigid per-kind templates (which cause World Anvil–style form fatigue), we add one minimal, sync-safe, value-based `EntityState` record with distinct tagged keys (`/baseline` vs `/event/<encodedId>`).
- **`worldcrafter-qltf` (already open in `worldcrafter-9t1b`):** Owns making Scratchpad `Process` and `Check scene` bookkeeping ready-made messages to the Co-author and retiring staged review (`worldcrafter-ipub`). Until `worldcrafter-qltf` lands, legacy `Process` remains undated while the Co-author's `write` directly dates multi-era braindumps.
- **Remaining approval flows (explicit end state):** Bible/world mutations apply directly with Undo. **Inline AI prose segments** (`Accept` / `Regenerate`) stay because prose voice requires author judgment.
- **`DESIGN.md` rules explicitly rewritten by the Obsidian & Bone Visual Rework:**
  - *Matte graphite (`#18191c`)* → crisp **Obsidian & Bone** surface hierarchy (`#090a0d` rail, `#0e1015` ground, `#151821` elevated, `#1c202c` hover, `#f7f7f5` bone ink, `#b5bcc9` secondary, `#848ea3` muted achieving `>= 4.5:1` WCAG AA on hover) with semantic accents (`--accent: #fbbf24` focus/chrome only, `--arc: #c084fc` Etudes, `--time: #7dd3fc` dates & Horizon Bar, `--good: #6ee7b7` positive/gains, `--danger: #f87171` destructive/losses).
  - *Motion ("Nothing slides or bounces")* → permits subtle, non-bouncing scroll-driven reveals, self-drawing hairlines, smooth era jump scrolling, and inline fractal zoom disclosures disabled cleanly under `prefers-reduced-motion: reduce`.
  - *No borders/edges separating regions & no second panel* → `1px` architectural hairlines separate macro regions and sticky navigation bars (never decorative boxes around list rows); wide screens allow a docked `.side-panel` on the World Timeline for the Event Editor while Entity Dossiers use **zero internal sidebar**.
  - *"Lists to read, not a dashboard"* → preserved strictly as anti-clutter discipline (zero 4-column SaaS KPI strips, zero glowing gradient banners, zero box-inside-box noise, sentence case everywhere).

---

## 2. Empirical Diagnosis (Grounded in Real Synced World + Code)

Inspecting a real synced multi-era world alongside the current codebase at `405ec020` pinpointed every root cause:

1. **Why a 40-event multi-era timeline rendered alphabetically under "No date yet":**
   - Every record came from a single `Scratchpad Process` run (`40 events`, `22 actors`, `22 entities`, `21 facts`, `19 memberships`, `15 drives`, `3 objects`, with `0 positions`, `0 constraints`, `0 causes`, `0 participants`, `0 knowledge`, `0 counts`, `0 versions`, `0 openQuestions`).
   - **Root cause:** `PROPOSAL_MUTATIONS` (`app/src/agent/proposal-plan.ts:26`) only exposes the legacy mutation subset whose `addEvent` accepts only `{ id, label, summary }` (`app/src/story/tools.ts:895`). Process has **no tool at all** for positions, constraints, causes, participants, knowledge, or counts. Folding Process into the Co-author (`worldcrafter-qltf`, using `write` which already has `when` and `order`) fixes ingestion; adding `EraConfig` adds human-readable custom eras (`14 BT` / `12 AT`) over numeric positions.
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

Keep the existing strengths (`Actor`, `WorldEntity`, `StoryObject`, `Membership`, `Drive`, `Event`, `Cause`, `Knowledge`, `Version`, `Count`, `OpenQuestion`, `Candidate`, `Scene`, and under-the-hood `Frame`/`Correspondence`). Extend the event-anchored pattern with **3 new record kinds + 3 small additions**—with **strict single-home rules**:

#### Record Boundary Rules (One Home Per Concept)
| Concept | Canonical Home | Explicit Rule (Not Elsewhere) |
|---|---|---|
| **Fact / Truth** *(narrowed)* | `Fact` | Discrete world rule or plot-tracked secret that `Knowledge`, `Version`, or scene `reveals`/`withholds` points at. Not entity lore, not ties, not event summaries. |
| **Event** *(+ fractal `parentEventId`)* | `Event` + `Participant` | Something that *happened* at a point or span in story time, optionally nested under `parentEventId` for fractal zoom (Era → War/Arc → Day → Beat) with deterministic sync cycle-breaking. Never duplicated as a `Relationship`. |
| **Membership** | `Membership` *(kept stored)* | Belonging to an organization/group (`since`/`until` events). Kept stored as-is to avoid migrating ~23 consuming modules (`learning.ts:485`); unified with `Relationship` in the UI and `write` layer. |
| **Relationship** *(new)* | `Relationship` | Enduring interpersonal/inter-entity bond with normalized `kind` and optional `inverseKind` (`mentors` / `mentored by`, or symmetric `rival of`), with optional `since`/`until` events. Never one-off events, never geographic `location`, never `heldBy`. |
| **EntityState** *(new)* | `EntityState` | Mutable state value anchored to an optional `event` (`undefined` = baseline starting condition), stored under distinct tagged keys (`/baseline` vs `/event/<encodedId>`): reserved normalized keys **`location`**, **`heldBy`** (inverse view = Inventory), and **`status`**, plus normalized custom keys. Stores **values, never deltas**. |
| **Count** *(+ `about`)* | `Count` | Numeric quantities, supplies, ranks, and faction reputations (`Count.about?: Ref[]`). Numeric ranks/reputations live here, never in `EntityState`. |
| **Drive** | `Drive` | One actor's specific want, stakes, method, collisions, and turning points. |
| **Etude** *(new)* | `Etude` + `EtudeLink` | Multi-element situation or narrative arc grouping events, scenes, entities, drives, and open questions. Status derived (`dormant`/`active`/`ended`/`uncertain`); `scope: "world" | "story"` separates story-time from telling-order; identity-keyed `EtudeLink` records tolerate concurrent deletion. |
| **EraConfig** *(new)* | `EraConfig` | World-level named eras (`label`, `name`, `direction: "backward" | "forward"`, `epoch`, optional `present`) parsing/formatting numeric positions (`14 BT` ↔ `-14`). Zero position migration. |

#### Cross-Build Compatibility, Registrations & Unified Temporal Resolver
- **Honest cross-build boundary:** Older builds (`405ec020`) fail closed on unknown `StoryRecordKind` (`app/src/story/store.ts:296`) and unknown `event`/`count` keys (`story.ts:1512,1093`). New builds write no new kinds/fields until explicitly used (preserving full two-way interop with `405ec020` on untouched worlds); once new features are written, older devices fail closed cleanly with the reload boundary without damaging server data.
- **Mandatory 9-point registration:** Every new record kind registers in `story.ts`, `store.ts`, `undo/references.ts`, `undo/describe.ts`, `sync/combine/merge.ts`, `trash.ts` (`activeStory`), `commands.ts` (`removeEvent`), `wiki.ts` (article folding), and read/query/inspect modules (`render.ts`, `queries.ts`, `inspect.ts`, `edit-report.ts`).
- **Unified Temporal Engine (`app/src/time/holds.ts`):** `worldStateAt(story, chronology, eventId)` (pure story-time) and `sceneWorldContext(story, chronology, sceneId)` (scene-aware telling-order anchored at `sceneEventId(documentId)`) share `holds.ts`'s `stateAt` core (`holds` | `absent` | `uncertain` with all 6 uncertainty reasons). Later secrets and uncertain future values never leak into outgoing scene slips.

---

### Pillar 2 — Visual Direction: "Obsidian & Bone" + Scroll-Driven Temporal UX

Settled through comps v1–v5 and committed as [comp-dossier.html](../../.atelier/missions/worldcrafter-4jvf/comp-dossier.html), targeting **4K desktop (`3840×2160`)** and **Z Fold inner display (`875×915`; `~499px` page width with co-author open)**:

- **Obsidian & Bone Palette:** `--rail: #090a0d`, `--ground: #0e1015`, `--raised: #151821`, `--hover: #1c202c`, `--ink: #f7f7f5`, `--ink-2: #b5bcc9`, `--ink-3: #848ea3` (`>= 4.5:1` WCAG AA on hover), `--accent: #fbbf24`, `--arc: #c084fc`, `--time: #7dd3fc`, `--good: #6ee7b7`, `--danger: #f87171`.
- **Entity Pages — Scroll-Driven Temporal Dossier (Zero Internal Sidebar):** Slim sticky Horizon Bar (continuous scroll progress + clickable Era jump strip + live active Era/date coordinate), timeless masthead & immediate `notes`/document body, animate-on-scroll Era chapters (`prefers-reduced-motion` respected), **verb-first predicates** (`obtained`, `joined`, `relocated`, `worsened`, `learned`, `pursuing`, directional `Relationship`, `entered`/`resolved`), and inline animated fractal zoom disclosures.
- **World Timeline — Complementary Era-Grouped Fractal Spine / Table + Docked Event Editor:** Grouped strictly by Era (with Etude as a filter), inline dating, drag-to-order constraint rewriting, wide-screen Table (hidden on Fold), and unified Event Editor (docked `.side-panel` on wide screens; full page on Fold/deep links) with `"What changes here"`.

---

### Pillar 3 — Prompt & Tool Diet & Co-Author Relief

- Keep **one `write` tool** for atomic forward-ref validation; move `craft.md` (`4,111` chars) to an opt-in `"Story Sketch / Brainstorm"` preset; dedupe `TOOL_MECHANICS`; compact & tier `write` (`~11k–12k` post-diet, `<= 14k` assembled with Schema v2 vs `22.6k` baseline); ship a local `llama.cpp` fallback **only** if a reachable endpoint is actually measured.
- Fix Co-author landing state (composer permanently anchored at foot, opening active page's conversation or fresh thread while preserving thread list & `Unfinished` guards), quiet model selector inline at `>= 480px` message-box width (4K) and in composer menu below `480px` (Fold), and expose **Tool schemas** size in `"What is sent"`.

---

### Pillar 4 — Multiverse Vocabulary: Named Moments vs. Worldlines vs. Future IF

- UI copy & docs rename `Versions` → **Worldlines**, `Main` → **Prime** (sentence case) via a non-destructive `displayWorldlineName` helper keyed on `MAIN` (leaving stored `WorldVersion.name` and internal IDs `main`, `WorldVersion`, `check:versions` untouched so `worldcrafter-6sjz` & `worldcrafter-9xrl` merge cleanly). Keep **Named moments** (never `"Snapshots"`), and defer the full Worldlines branching workflow until `worldcrafter-9xrl` lands.

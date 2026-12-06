# Objective
Decide how Demiurge represents and organizes worldbuilding knowledge — characters, organizations, places, cultures, magic systems, lore, and computable story logic — so writers can build rich, navigable worlds while keeping deterministic continuity checks and grounded AI context.

## Values
- **V1 (Expressive worldbuilding):** A writer can capture messy, rich, associative lore (places, cultures, magic systems, character voice, history) naturally in prose and browse it without fighting rigid forms.
- **V2 (Computable continuity):** The app can deterministically check timelines, spans, dramatic irony, counts, planted/paid-off objects, and contradictions without relying on an LLM to re-read dozens of essays.
- **V3 (Single source of truth):** Facts live in one canonical place so prose and structured story logic don't silently drift out of sync or force double data entry.
- **V4 (Navigable scale):** As a world grows from 5 notes to 100+ entities across a novel or series, a writer (and agent) can still find things quickly and see how they relate.

## Reality
- **R1** `[ours|obs]` The canonical story bible (`app/src/story/story.ts:34-120, 170-310`) stores typed relational records: `Actor` (`person` | `organization`), `Drive`, `StoryObject`, `Count`, `Event`/Timeline, `Fact`, `OpenQuestion`, `ReaderQuestion`, `Scene`, `Knowledge`, `Version`.
- **R2** `[ours|obs]` `app/src/story/` has no dedicated entity types for `place`, `culture`, `magic_system`, `technology`, `natural_law`, or `species`, and `Actor` only carries a plain `notes: string` field rather than a rich Plate document (`story.ts:36-41`, `worldcrafter-r7vd/mission.md:26`).
- **R3** `[ours|obs]` The October `app/src/world/` system still exists in storage (`worldEntries` collection in `storage/types.ts:23, 120-124`) with 10 flat `Kind`s (`note`, `scene`, `person`, `place`, `organization`, `culture`, `magic_system`, `technology`, `natural_law`, `species`) and templates (`world/kinds.ts:9-100`), linked 1:1 to Plate prose `documents`.
- **R4** `[ours|obs]` There is no UI to create new `worldEntries` articles and no parent/child folder or category hierarchy; `rail.tsx:454-500` only lists existing entries flat by `Kind` (populated only by `?demo`).
- **R5** `[ours|obs]` `Scene` already links a typed bible record to a Plate prose document via optional `documentId?: string` (`story.ts:181`), and `Actor` detail sheets already expect an "Open entry" link (`DESIGN.md:365`).
- **R6** `[ours|obs]` All 68 story commands, 11 queries, contradiction checks, and deterministic scene context packets run purely on `app/src/story/` (`worldcrafter-r7vd/mission.md:65-67`).
- **R7** `[ext|obs]` Speculative-fiction worlds contain large amounts of non-actor lore (magic rules, geography, cultures, factions, history) that writers naturally author and read as wiki-style articles with prose, headings, and internal links (Sumeet critique 2026-12-06; prior art: Novelcrafter Codex, World Anvil, Obsidian vaults in `docs/rebuild/prior-art-2026.md:9-18, 60`).
- **R8** `[ext|obs]` Pure wiki prose cannot support deterministic timeline spans, dramatic-irony checks, or contradiction detection without an LLM re-reading everything (`docs/rebuild/prior-art-2026.md:62-64`; `PRODUCT.md:23-26`).
- **R9** `[ours|inf]` Keeping both freeform prose articles *and* typed structured records for the same entity creates a drift risk whenever one is edited without updating the other.
- **R10** `[ext|inf]` Deeply nested arbitrary folder trees invite premature taxonomy bikeshedding, while a completely flat list breaks down once a world passes ~30–50 articles.

## Links
- `R1 + V2` — Typed relational records power deterministic spans, dramatic irony, counts, and contradiction detection (`R6`).
- `R6 + V2` — The entire agent toolset and deterministic context builder already run on `app/src/story/`.
- `R2 - V1` — Cramming places, cultures, magic systems, and character depth into `notes: string` or flat `Fact` records breaks natural worldbuilding (`R7`).
- `R3 + V1` — Prose Plate documents with entity kinds let writers express rich lore naturally.
- `R3 x R1` — Two parallel world models (`worldEntries` vs. `storyRecords`) split identity and confuse both UI and storage (`R4`).
- `R4 - V4` — Flat, uncreatable entry lists don't scale or let writers organize a real world.
- `R5 + V3` — Linking a typed record to a Plate document via `documentId` already proves the hybrid pattern works for `Scene`.
- `R7 + V1` — Writers expect wiki-like articles for places, cultures, magic systems, people, and organizations.
- `R8 - V2` — Relying on wiki prose alone forfeits computable continuity.
- `R9 - V3 [inf]` — Dual prose + structured fields can drift unless one side owns computable facts or the agent reconciles them.
- `R10 - V4 [inf]` — Both zero hierarchy and unbounded manual folder trees have scaling failure modes.

## Proposals (off-map)
- **P1 -> R1, R2, R3, R5 (Article + Structured Facets — the Wikipedia / Wikidata model):**
  Unify `world/` and `story/` into one **Entity / Article** model (replacing legacy `worldEntries`). Every world subject (`person`, `organization`, `place`, `culture`, `magic_system`, `technology`, `natural_law`, `species`, `object`, `note`) is a **World Article** backed by a Plate prose document (`documentId`, created on demand so quick sketches stay lightweight) *plus* typed relational **facets** in the story bible (e.g., `Actor` gets Drives/Memberships/Knowledge; `Object` gets plant/payoff; any article can be referenced by `Fact`, `Event`, `OpenQuestion`, `Version`, and `Talk`). Cross-cutting relational structures (`Timeline`, `Counts`, `Open Questions`, `Reader-Order`, `Contradictions`) remain **Bible Lenses** over the graph, not pretend prose essays.
- **P2 -> R1, R2, R3 (Pure Typed Bible — retire `worldEntries` completely):**
  Expand `app/src/story/` with a few more record kinds (`Place`, `Lore`) using plain `notes` fields; drop Plate documents for everything except `Scene`.
- **P3 -> R4, R10 (Kind + Optional Parent / Containment Hierarchy):**
  Organize World Articles in the IDE sidebar by **Kind** (People, Organizations, Places, Cultures, Magic Systems, Objects, Notes) with optional **parent-child nesting** within a kind (e.g., `Places › Saltcombe › The Pier`, `Organizations › The Guild › Harbor Watch`) — rather than arbitrary disconnected folders.
- **P4 -> R4, R10 (Arbitrary User Folders + Tags, like Obsidian/Scrivener):**
  Let the writer create arbitrary nested folders in `World` and put any article anywhere, independent of its typed `Kind`.
- **P5 -> R9 (Clear Split of Authority + Agent Upkeep):**
  Structured facets (timeline dates, drives, counts, knowledge, relations) are the single source of truth for computable checks and render as an **Infobox** at the top/side of the article; the Plate body holds rich narrative lore, appearance, voice, and texture. When prose contradicts the infobox, the agent flags it (or proposes an infobox update) rather than duplicating fields.

## What falls out

### Forces (real tensions)
1. **Rich prose lore (`V1`) ↔ Computable story logic (`V2`):** Prose is where magic systems, cultures, and character texture live; typed graphs are where spans, dramatic irony, and contradictions work. (`R1/R6` vs. `R2/R7/R8`).
2. **Prose freedom (`V1`) ↔ Zero drift (`V3`):** Letting a writer freely write lore in an article while keeping structured facts in the graph introduces drift risk (`R9`), whereas banning prose or locking it behind forms kills worldbuilding flow.
3. **Structured taxonomy (`V4`) ↔ Organic worldbuilding (`V1`):** Organizing by typed `Kind` + parent containment keeps the graph clean; arbitrary folders let writers group things by story arc or vibe (`R10`).

### Defaults (uncontested fixes — stand unless objected)
- **D1:** Retire the split between October `app/src/world/` (`worldEntries`) and November `app/src/story/` (`storyRecords`) — there must be **one** canonical World model (`R3 x R1`).
- **D2:** Keep cross-cutting relational views (`Timeline & Counts`, `Open Questions`, `Reader-Order`, `Contradictions`) as **computable Bible Lenses**, not prose articles (`R1/R6`).
- **D3:** Keep `documentId` optional on world entities (just like `Scene.documentId`), so the agent or writer can sketch a quick character/place/object in the graph without forcing an empty prose document until someone wants to write an article (`R5`).

### Forks (calls for Sumeet)
- **Fork A — What is a World "thing"?**
  - **A1 (Wikipedia + Wikidata / `P1` + `P5`):** Unified **World Articles** (Plate prose body + typed Infobox facets + `Talk` backstage) for all entity kinds (`person`, `organization`, `place`, `culture`, `magic_system`, `technology`, `natural_law`, `species`, `object`, `note`), backed by the relational graph for drives, events, knowledge, counts, and contradictions.
    - *Gains:* Natural wiki worldbuilding for magic systems, places, cultures, and characters (`V1`) while keeping 100% of `app/src/story/`'s computable checks (`V2`).
    - *Costs:* Adds a unified `Entity` / `Article` bridge in `app/src/story/` (extending `Actor`/`StoryObject` or adding non-actor entity records with `documentId`) and an Infobox UI; relies on clear prose-vs-infobox boundary + agent upkeep (`P5`) to manage drift (`R9`).
  - **A2 (Pure Typed Bible / `P2`):** Keep everything in `app/src/story/` as structured records with plain text `notes`; retire Plate prose articles for worldbuilding completely.
    - *Gains:* Zero prose-vs-graph drift (`V3`); smallest schema change.
    - *Costs:* Poor fit for deep lore like magic systems, cultures, and geography (`V1`).
- **Fork B (if A1) — How are World Articles organized in the IDE sidebar?**
  - **B1 (By Kind + optional Parent nesting / `P3`):** Top-level groups by `Kind` (`People`, `Organizations`, `Places`, `Cultures`, `Magic Systems`, `Objects`, `Notes`) with optional parent-child nesting (`Saltcombe › The Pier`).
    - *Gains:* Predictable structure for both human and agent; mirrors how entities already type into the graph (`V4`).
    - *Costs:* Can't mix a character, a place, and a magic rule inside one custom "Arc 2 Research" folder without using tags/links.
  - **B2 (Arbitrary nested folders + typed Kind / `P4`):** Freeform IDE folder tree (like Scrivener/Obsidian) where each article still declares its `Kind` for the graph.
    - *Gains:* Maximum organizational freedom (`V1`).
    - *Costs:* Adds folder CRUD/ordering state and can drift from the typed graph's mental model.

### Settled Calls (2026-12-06)

- **World (Diegetic — what exists and happens in-universe):**
  - Resurrect/evolve the **Wiki** system as the home for worldbuilding: Plate prose articles (`People`, `Organizations`, `Places`, `Cultures`, `Magic`, `Technology`, `Natural Laws`, `Species`, `Objects`, `History`, `Notes`) organized in **arbitrary nested folders, with pre-created starter folders at world creation time**.
  - **One canonical identity (no duplicate records):** A Character or Organization Wiki article *is* its `Actor` record in the graph; an Object article *is* its `StoryObject` record; non-actor entities (`place`, `culture`, `magic_system`, etc.) get first-class IDs referenceable by `Fact`, `Event`, `OpenQuestion`, `Scene`, and `Talk`.
  - **Wikipedia Article + Infobox + Talk model:** The main body is freeform Plate prose. Structured relational facets (`Drives`, `Memberships`, `Knowledge`, atomic `Fact`s, `Events`, `Counts`, and **"In the Manuscript"** backlinks) sit as a compact Infobox beside/above the prose — you only promote a claim to an atomic `Fact` (or let the agent extract it) when you want continuity/reveal tracking.
- **Story (Narrative — how *this* manuscript tells it):**
  - Owns the **Manuscript** (`Book › Chapter › Scene` in telling order), **Pacing & Beats** (`Reader-Order`, flashbacks, scene `viewpoint`, `pressures`), **Information Flow** (`reveals`, `implies`, `withholds`, `plants`, `paysOff`, `ReaderQuestions`), and **Drafting Continuity** (`OpenQuestions`, `Contradictions`, `DeliberateGaps`).
- **Bidirectional Links (World ↔ Story):**
  - Every Wiki article and atomic `Fact` shows **"In the Manuscript"** backlinks with direct jumps to the scene/paragraph where it is revealed, implied, planted, or mentioned.
  - Clicking an entity, fact, or margin note in the Manuscript jumps to (or split-opens) its Wiki article or record.
- **Defaults D1–D3 stand:** Retire the split October `worldEntries` vs. November `storyRecords` models into one canonical model; keep cross-cutting relational views (`Timeline & Counts`, `Open Questions`, `Reader-Order`, `Contradictions`) as computable lenses rather than prose essays; keep `documentId` optional so quick graph sketches don't force empty prose documents.

### Explicit No-Gos

- **No giant-table/form-only wiki pages.** A wiki article is freeform prose first, with an optional compact Infobox for structured facets; forcing every lore entry into rigid fields breaks expressive worldbuilding. *Stops holding if:* a specific record type (such as a pure `Count` or `Contradiction`) has no prose body of its own.
- **No duplicate Character/Entity identities across Wiki and Story.** Creating "Brannoc" once in the Wiki and again as an `Actor` in the Story guarantees drift and user frustration. *Stops holding if:* never — one canonical ID is structural.
- **No uncreatable or demo-only World entries.** Starter folders and article creation must work out of the box in real worlds, not only `?demo`. *Stops holding if:* never.

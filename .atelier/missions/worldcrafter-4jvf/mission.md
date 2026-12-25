---
schema: atelier.mission
schema_version: 3
id: worldcrafter-4jvf
title: "World-State Engine & Visual Rework: Obsidian & Bone, Fractal Timeline, Scroll-Driven Dossier, Co-Author Relief"
status: open
labels: []
lead: null
planners:
- 78fca7ae-022c-4500-9d90-92a5a94aa764
ready: null
created_at: 2026-12-25T22:38:30.293Z
---

## Why

Sumeet asked for this mission on 2026-12-25 after reviewing Demiurge against a real synced multi-era world and iterating through five visual prototypes: *"Yeah, I like it. Let's do it - get it into a mission and spin up a thread to implement."*

Demiurge's core thesis is that the words on the page are 5% of what makes a deep story work; the other 95% is the living, structured world graph underneath—relationships, faction standings, inventories, histories, agendas, secrets, active arcs, and causal consequences—maintained collaboratively with an AI co-author. Today, four concrete failures undermine that thesis:

1. **Undated flat timelines & read-only events:** Multi-era worlds have no custom era formatting or fractal event nesting, so timelines collapse into flat alphabetical lists and event pages show read-only `"Touched by"` dumps alongside false `"Nothing in the story is linked"` nags on backstory events.
2. **Broken article pages & flat visual styling:** Entity pages show an empty center column beside an unedged right-hand junk drawer (`notes` and catch-all `facts` duplicating each other), `Cast` duplicates People/Organizations folders, and uniform `#18191c` matte surfaces feel unfinished. Static snapshot wikis also break down whenever characters transform across eras.
3. **22.6k-char co-author prompt + tool bloat & sidebar friction:** `defaultSystemPrompt("plan")` (`9,731` chars, including `4,111` chars of verbatim `craft.md`) plus tool JSON schemas (`12,833` chars, hidden from `"What is sent"`) bloat every turn; the conversation-list landing state floats the composer at the top over dead void, and the model selector is buried.
4. **Catch-all `Fact` & missing temporal state:** Empirical audit of a real 21-fact world (`worldcrafter-khao`) showed 20 of 21 facts were duplicated bios, state changes, relationships, or calendar settings, with no typed home for enduring relationships, time-anchored entity state (`location`, `heldBy`, `status`), or multi-element narrative/world arcs (`Etudes`).

The shaping synthesis lives in [docs/shaping/world-engine-north-star.md](../../../docs/shaping/world-engine-north-star.md).

## Outcome

Demiurge looks and behaves like a crisp **Obsidian & Bone** world-state studio on both target screens (4K desktop `3840×2160` and Galaxy Z Fold 7 inner display `875×915`):

- **Worldlines vocabulary** is settled in UI and docs (`Worldlines`, `Prime`, `Named Moments`) before `worldcrafter-swgq` and `worldcrafter-6sjz` cement older wording.
- **Time is structured and navigable:** Worlds define custom eras (`EraConfig`), nest composite events fractally (`parentEventId`), browse an Era-grouped fractal World Timeline (plus wide-screen Table), and edit events inline in a unified Event Editor (full page or wide-screen `.side-panel`) showing computed `"What changes here"`.
- **Co-author is lean and grounded:** Total prompt + tool overhead drops from `~22.6k` toward `~11k–12k` chars without regressing real-model accuracy, `"What is sent"` honestly reports tool schema size, the composer stays permanently anchored at the foot, and the active model is visible inline.
- **Entity pages tell a living story over time:** Every article opens as a zero-sidebar **Scroll-Driven Temporal Dossier** with a slim sticky **Horizon Bar**, renders `notes` immediately when no Plate document exists, expands nested events via inline fractal zoom, and expresses state changes with **verb-first predicates** (`obtained`, `joined`, `worsened`, `learned`, `pursuing`) rather than flat `Key: Value` or `from`/`until`/`always` clutter. `Cast` is retired.
- **World state is computable:** `Relationship`, `EntityState`, `Etude` + `EtudeLink`, and `Count.about` (keeping `Membership` stored) feed a pure `worldStateAt(story, eventId)` resolver that powers living dossiers, the Etudes view, Timeline Etude filtering, narrowed `Check scene` targets, and spoiler-free scene context slips—all sync-safe and undo-safe.

## Success criteria

1. **Glossary & Worldlines rename (`worldcrafter-bdt3`):** `docs/glossary.md`, UI copy, and docs consistently use `Worldlines`, `Prime`, and `Named Moments`; internal IDs (`main`, `WorldVersion`, `check:versions`) and browser storage/lock keys remain untouched; `cd app && bun run check` passes.
2. **Real-model eval & stress-test baseline (`worldcrafter-4c92`):** An anonymized multi-era fixture (40+ events across backward/forward eras, 20+ entities, braindump text, zero private story text) and counted pass/fail Co-author eval harness exist and record baseline accuracy (including dating 40 events via `write` scored against years in the text) and timed authoring-fluency metrics on both screens.
3. **Obsidian & Bone visual system (`worldcrafter-o645`):** `app/src/app/styles.css`, `controls.css`, and `DESIGN.md` reflect the settled Obsidian & Bone tokens and architectural rules; `cd app && bun run build && bun run shots <dir>` passes with zero horizontal overflow, clipped controls, or lost scroll lines on 4K (`3840×2160`) and Z Fold (`875×915`), confirmed by visual inspection of the screenshots.
4. **Time you can see (`worldcrafter-1tm3`):** `EraConfig` parses/formats custom eras over numeric positions without migrating existing positions; `TimeEvent.parentEventId` enforces acyclicity and compiles into chronology; Era-grouped fractal Timeline, wide-screen Table, drag-to-order constraint rewriting, and unified Event Editor (`"What changes here"`) work; `"Touched by"` and backstory `event_unreferenced` nags are gone; browser check & `bun run shots` pass.
5. **Co-author relief (`worldcrafter-kv1y`):** Prompt + tool schema size is measured and reported in `"What is sent"`; default prompt drops `craft.md` to an optional preset; compacted/tiered `write` (with local `llama.cpp` grammar fallback) achieves pass rate at or above `worldcrafter-4c92`'s baseline on real models; composer stays permanently anchored at the foot; inline model selector works at `376px+` and folds cleanly on Fold; `bun run check:co-author <dir>` passes.
6. **Scroll-driven Entity Dossier v1 & Cast retirement (`worldcrafter-31xw`):** Entity pages render the zero-sidebar Scroll-Driven Dossier with sticky Horizon Bar, immediate `notes` display when no document exists, animate-on-scroll Era chapters (respecting `prefers-reduced-motion`), and inline fractal zoom disclosures; `Cast` is removed, Wiki Folder collection pages work as scannable indexes, and orphan/colliding drives have a clear home; `bun run shots` passes on 4K and Fold (including with Co-author open at `~499px`).
7. **World Engine Schema v2, `worldStateAt` & living dossiers (`worldcrafter-jpmc`):** `Relationship`, `EntityState`, `Etude` + `EtudeLink`, and `Count.about` are registered in `RULES` (`app/src/undo/references.ts`), `TOGETHER` (`app/src/sync/combine/merge.ts`), `activeStory` (`app/src/story/trash.ts`), `removeEvent` (`app/src/story/commands.ts`), and article folding (`app/src/story/wiki.ts`). `bun scripts/sync-builds-trial.ts` and `bun scripts/combine-trial.ts` pass. `worldStateAt(story, eventId)` reports uncertain state explicitly, living dossiers render verb-first predicates, the Etudes view & Timeline Etude filter work, lazy deterministic `notes`→Plate conversion preserves concurrent sync safety, `Check scene` targets the narrowed typed kinds, and a before/after continuity eval proves improved structural contradiction detection (e.g., defunct faction membership, item held elsewhere, premature secret reveal).
8. **Repository hygiene & verification:** `cd app && bun run check` and `cd app && bun run build` pass on every item and on assembled `master`. Zero private story names or lore exist anywhere in git history or fixtures.

**For Sumeet to judge:** Whether the Obsidian & Bone palette, Scroll-Driven Entity Dossier + Horizon Bar, Fractal World Timeline, and Co-author sidebar feel cohesive, crisp, and genuinely pleasant to work in across his 4K monitor and Z Fold 7—and whether authoring fluency on a real multi-era world feels markedly better.

**Not proven when this closes:** Multi-device branching UX for Worldlines (depends on `worldcrafter-9xrl`); Interactive Fiction multi-canon scene graphs (`worldcrafter-okm8`); models not included in the eval profile set; and arbitrary viewport widths between 4K and Z Fold beyond functional non-overflow.

## Scope

In dependency order:

1. **Mechanical (unblocked): Glossary & Worldlines rename** — `worldcrafter-bdt3`. Locks `Worldlines` / `Prime` / `Named Moments` in UI copy and docs before `worldcrafter-swgq` and `worldcrafter-6sjz` build on top.
2. **Enabler (unblocked): Stress-test fixture & real-model eval harness** — `worldcrafter-4c92`. Establishes the anonymized multi-era fixture, real-model `write` eval baseline, and authoring-fluency baseline before prompt/schema changes.
3. **Visual Foundation (unblocked): Obsidian & Bone tokens & `DESIGN.md`** — `worldcrafter-o645`. Lands the visual system once so every new screen builds directly in the target style.
4. **Walking Skeleton / Delivery: Time you can see** — `worldcrafter-1tm3` (after `worldcrafter-o645`). `EraConfig`, fractal `parentEventId`, Era-grouped fractal Timeline + wide-screen Table, unified docked/page Event Editor, `"What changes here"`.
5. **Delivery: Co-author relief** — `worldcrafter-kv1y` (after `worldcrafter-4c92`, `worldcrafter-o645`). Prompt & `write` tool diet, foot-anchored composer, inline model selector, tool schema visibility in `"What is sent"`.
6. **Delivery: Scroll-driven Entity Dossier v1 & Cast retirement** — `worldcrafter-31xw` (after `worldcrafter-o645`, `worldcrafter-1tm3`). Zero-sidebar temporal dossier, Horizon Bar, inline fractal zoom, immediate `notes` body, `Cast` retirement, Folder index pages.

   **Recommended checkpoint for Sumeet:** Once `worldcrafter-31xw` lands, let Sumeet inspect the visual rework, Timeline, Co-author, and Dossier v1 on 4K and Fold (while `worldcrafter-jpmc` proceeds or incorporates taste tweaks cleanly).
7. **Delivery: World Engine Schema v2, `worldStateAt` & living dossiers** — `worldcrafter-jpmc` (after `worldcrafter-1tm3`, `worldcrafter-kv1y`, `worldcrafter-31xw`). `Relationship`, `EntityState`, `Etude` + `EtudeLink`, `Count.about`, full Sync/Undo/Trash/fold wiring, `worldStateAt`, verb-first predicates, Etudes view, lazy deterministic `notes`→Plate conversion, narrowed `Check scene`, and continuity eval. Resolves `worldcrafter-khao` (which the lead closes once `worldcrafter-jpmc` merges).

**Explicitly out of scope:**
- **Worldlines full branching workflow** (`"Branch worldline from this scene"`, reload-free switch, fork-copy optimization, Story Trees read-only scene context & page adoption) — deferred until `worldcrafter-9xrl` (blocked on `worldcrafter-giw1` in `worldcrafter-ezlm`) and `worldcrafter-mtnr` land.
- **Folding Scratchpad `Process` and bookkeeping into Co-author messages & retiring staged reviews** — already owned by `worldcrafter-qltf` in `worldcrafter-9t1b`; this mission coordinates with it and never duplicates it.
- **Interactive Fiction / multi-canon `Story.scenes` graph** (`worldcrafter-okm8`) — deferred; shares only `worldStateAt`.
- **Removing `authority` (`inferred`/`asserted`)** — already tracked in `worldcrafter-zay9`.
- **Visual node/flow graph canvas** and **pinnable hover Encyclopedia tooltips** — deferred beyond this mission.

Details live in [decisions.md](decisions.md), [design.md](design.md), and [architecture.md](architecture.md).

## Authority

Sumeet decided on 2026-12-25:
- Keep the rich structured world graph (95% Iceberg Thesis); do not flatten the schema into plain prose.
- Keep `Etudes` as a first-class grouping for both world situations and narrative arcs.
- Adopt the **Obsidian & Bone** crisp palette, zero-sidebar **Scroll-Driven Temporal Dossier** with sticky Horizon Bar, inline fractal zoom, **verb-first predicates** (`obtained`, `joined`, etc.), and fractal World Timeline validated across comps v1–v5.
- Rename UI/docs `Versions` → `Worldlines` (`Prime` default), preserving `Named Moments` and internal storage/code IDs.
- Build it via mission and dedicated implementation thread.

**Irreversible steps that wait for Sumeet:**
- Running D1 migrations or modifying live Cloudflare production data (`app/migrations/`).
- Spending significant paid API budget beyond the existing configured model keys for the eval harness.
- Renaming persisted IndexedDB/localStorage/lock keys or breaking compatibility with existing synced worlds.
- Committing any real private story text or lore into this public repository (`spadaval/demiurge` — **strictly forbidden**).

**Off-limits shortcuts:**
- No dev servers or watch commands (`vite`, `bun --watch`).
- No mocked passes in the real-model evals (`worldcrafter-4c92`, `worldcrafter-kv1y`, `worldcrafter-jpmc`); real model responses must be measured and reported honestly, and failures documented rather than hidden.
- No destructive bulk migration of existing `Fact` or `notes` records.
- No `any` types or silent type-error suppressions (`AGENTS.md`).
- Push `master` after `atelier merge` (`git push origin master`) only when checks pass and the build leaves the live app usable.

## Result

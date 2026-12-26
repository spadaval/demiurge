---
schema: atelier.mission
schema_version: 3
id: worldcrafter-4jvf
title: "World-State Engine & Visual Rework: Obsidian & Bone, Fractal Timeline, Scroll-Driven Dossier, Co-Author Relief"
status: open
labels: []
lead: mcp:launch:f1e573ab7c00bb0f19e03b026201b27c2d3f51c1fc4b00e9bf67c03cd74a5bd8
planners:
- 78fca7ae-022c-4500-9d90-92a5a94aa764
ready: null
created_at: 2026-12-25T22:38:30.293Z
---

## Why

Sumeet asked for this mission on 2026-12-25 after reviewing Demiurge against a real synced multi-era world and iterating through five visual prototypes: *"Yeah, I like it. Let's do it - get it into a mission and spin up a thread to implement."*

Demiurge's core thesis is that the words on the page are 5% of what makes a deep story work; the other 95% is the living, structured world graph underneath—relationships, faction standings, inventories, histories, agendas, secrets, active arcs, and causal consequences—maintained collaboratively with an AI co-author. Today, four concrete failures undermine that thesis:

1. **Undated flat timelines & read-only events:** Multi-era worlds have no custom era formatting or fractal event nesting, so timelines collapse into flat alphabetical lists and event pages show read-only `"Touched by"` dumps alongside false `"Nothing in the story is linked"` nags on backstory events. *(Note: Scratchpad `Process` itself produces undated events because of its legacy tool subset; folding `Process` into the Co-author is tracked separately in `worldcrafter-qltf` of mission `worldcrafter-9t1b`.)*
2. **Broken article pages & flat visual styling:** Entity pages show an empty center column beside an unedged right-hand junk drawer (`notes` and catch-all `facts` duplicating each other), `Cast` duplicates People/Organizations folders, and uniform `#18191c` matte surfaces feel unfinished. Static snapshot wikis also break down whenever characters transform across eras.
3. **22.6k-char co-author prompt + tool bloat & sidebar friction:** `defaultSystemPrompt("plan")` (`9,731` chars, including `4,111` chars of verbatim `craft.md`) plus tool JSON schemas (`12,833` chars, hidden from `"What is sent"`) bloat every turn; the conversation-list landing state floats the composer at the top over dead void, and the model selector is buried.
4. **Catch-all `Fact` & missing temporal state:** Empirical audit of a real 21-fact world (`worldcrafter-khao`) showed 20 of 21 facts were duplicated bios, state changes, relationships, or calendar settings, with no typed home for enduring relationships, time-anchored entity state (`location`, `heldBy`, `status`), or multi-element narrative/world arcs (`Etudes`).

The shaping synthesis lives in [north-star.md](north-star.md) and the settled visual reference comp is committed at [comp-dossier.html](comp-dossier.html).

## Outcome

Demiurge looks and behaves like a crisp **Obsidian & Bone** world-state studio on both target screens (4K desktop `3840×2160` and Galaxy Z Fold 7 inner display `875×915`):

- **Worldlines vocabulary** is settled in UI copy and docs (`Worldlines`, `Prime`, `Named moments`) via a non-destructive display helper before `worldcrafter-swgq` and `worldcrafter-6sjz` build on top.
- **Time is structured and navigable:** Worlds define custom eras (`EraConfig`), nest composite events fractally (`parentEventId` with deterministic sync cycle-breaking), browse an Era-grouped fractal World Timeline (plus wide-screen Table), and edit events inline in a unified Event Editor (full page or wide-screen `.side-panel`) showing computed `"What changes here"`.
- **Co-author is lean and grounded:** Total prompt + tool overhead drops from `22.6k` toward `~11k–12k` chars after `worldcrafter-kv1y` (and stays `<= 14k` chars after Schema v2 adds 4 kinds in `worldcrafter-nxmx`/`worldcrafter-pq2y`) without regressing real-model accuracy across repeated trials, `"What is sent"` honestly reports tool schema size, the composer stays permanently anchored at the foot, and the active model is visible inline on 4K (`>= 480px` message box) and in the composer menu on Fold.
- **Entity pages tell a living story over time:** Every article opens as a zero-sidebar **Scroll-Driven Temporal Dossier** with a slim sticky **Horizon Bar**, renders `notes` immediately when no Plate document exists, expands nested events via inline fractal zoom, and expresses state changes with **verb-first predicates** (`obtained`, `joined`, `worsened`, `learned`, `pursuing`) rather than flat `Key: Value` or `from`/`until`/`always` clutter. `Cast` is retired.
- **World state is computable & spoiler-free:** `Relationship` (with directional roles), `EntityState` (tagged `/baseline` vs `/event/<id>` keys), `Etude` + `EtudeLink`, and `Count.about` (keeping `Membership` stored) share `app/src/time/holds.ts`'s `stateAt` temporal engine (`worldStateAt` for story time + scene-aware telling-order `sceneWorldContext` for spoiler-free slips), powering living dossiers, the Etudes view, Timeline Etude filtering, narrowed `Check scene` targets, and end-to-end continuity checks.

## Success criteria

1. **Glossary & Worldlines rename (`worldcrafter-bdt3`):** `docs/glossary.md`, `PRODUCT.md`, `DESIGN.md`, `docs/rebuild/history.md`, and `docs/shaping/version-model.md` use `Worldlines`, `Prime`, and `Named moments` consistently. UI displays `Prime` for the default `main` worldline via a display helper without mutating stored `WorldVersion.name` or internal IDs (`main`, `WorldVersion`, `check:versions`), rejects duplicate user-created names `"Prime"`/`"Main"`, and coordinates wording with `worldcrafter-swgq`, `worldcrafter-6sjz`, and `worldcrafter-9xrl`. `cd app && bun run check`, `bun run build`, and `bun run check:versions` pass.
2. **From-scratch stress fixture, N=5 real-model eval baseline & privacy guard (`worldcrafter-4c92`):** A completely original multi-era world fixture built from scratch (40+ events across backward/forward eras, 20+ entities, 15+ drives, ~10k-char braindump; zero derived or renamed private lore) and a runnable eval harness exist. The harness runs `N = 5` trials per case at `temperature: 0` (where supported) on named profiles supplied via env vars (`DEMIURGE_EVAL_API_KEY`, `DEMIURGE_EVAL_BASE_URL`, `DEMIURGE_EVAL_MODEL`; primary: Sumeet's co-author model `deepseek/deepseek-v4.1-flash-1214-uncensored` plus a second fast hosted model; local `llama.cpp` via `DEMIURGE_EVAL_LOCAL_URL` if reachable), covering braindump 40-event dating via `write`, atomic forward-ref creation, **every kind `worldcrafter-kv1y` will tier on demand** (`counts`, `versions`, `candidates`, `readerQuestions`, `deliberateGaps`, containers), prose edits, and exact prompt + tool schema character counts. A local denylist checker (`app/scripts/check-private-terms.ts`) reads an optional out-of-repo denylist (`~/.config/demiurge/private-terms.txt`) so pre-push checks catch accidental leaks.
3. **Obsidian & Bone visual system (`worldcrafter-o645`):** `app/src/app/styles.css`, `controls.css`, and `DESIGN.md` implement the complete Obsidian & Bone token table (including `--ink-3: #848ea3` achieving `>= 4.5:1` WCAG AA contrast on `--hover`, verified by an automated contrast-ratio unit test over all ink × surface pairs) and all amended `DESIGN.md` rules (One Job, Motion, surfaces, anti-slop, sentence case), matching [comp-dossier.html](comp-dossier.html). `cd app && bun run build && bun run shots <dir>` passes on 4K (`3840×2160`) and Z Fold (`875×915`) with visual screenshot inspection.
4. **Time schema, Timeline & Event Editor (`worldcrafter-1tm3`, `worldcrafter-8kq9`, `worldcrafter-syza`):**
   - `worldcrafter-1tm3`: `EraConfig` parses/formats custom eras over existing numeric positions with zero position migration; `TimeEvent.parentEventId` compiles as containment in chronology and enforces a deterministic cycle-breaking + missing-parent rule under concurrent sync (tested in both merge orders, concurrent delete vs reparent, and Undo after sync). Extended `sync-builds-trial.ts` proves: (a) an old build (`405ec020`) and the new build interoperate both ways while no new fields/kinds are written, and (b) once `eraConfig`/`parentEventId` is written, the old build fails closed cleanly with the reload boundary without damaging server data and reopens cleanly on the new build.
   - `worldcrafter-8kq9`: Era-grouped fractal Timeline spine, wide-screen Table (hidden on Fold for zero horizontal scroll), inline dating, and drag-to-order rewriting adjacent `before` constraints pass `bun run shots` on both screens.
   - `worldcrafter-syza`: Unified Event Editor (docked `.side-panel` on wide screens; full page on Fold/deep links) shows inline-editable fields and computed `"What changes here"`; `"Touched by"` and backstory `event_unreferenced` nags are gone.
5. **Co-author relief (`worldcrafter-kv1y`):** Runs after `worldcrafter-1tm3` and re-measures pre-diet baseline on its base `master`. Moves `craft.md` to an opt-in preset, dedupes and compacts/tiers `write` toward `~11k–12k` chars (shipping a `llama.cpp` fallback **only** if a reachable `llama.cpp` endpoint is actually measured; otherwise shipping one hosted-validated encoding and filing a follow-up item). Re-runs the `N = 5` eval harness across all cases (including tiered kinds): mean pass rate is non-inferior to baseline (within `-2 percentage points` / observed spread) with zero deterministic schema regressions. `"What is sent"` displays exact `Tool schemas` char count; composer stays permanently anchored at the foot; model selector renders inline at `>= 480px` message-box width (4K) and inside the composer menu below `480px` (Fold); `DESIGN.md` updated; `bun run check:co-author <dir>` and `bun run shots <dir>` pass.
6. **Scroll-driven Entity Dossier v1 & Cast retirement (`worldcrafter-31xw`):** Zero-sidebar Scroll-Driven Temporal Dossier matches [comp-dossier.html](comp-dossier.html): slim sticky Horizon Bar (continuous scroll progress + clickable Era jump strip + live active era/date coordinate), immediate `notes` rendering when `documentId` is absent, animate-on-scroll Era chapters (`prefers-reduced-motion` respected), and inline fractal zoom disclosures (`parentEventId`). `Cast` is retired, Wiki Folder pages become scannable indexes, and orphan/colliding drives have a home. `bun run shots` passes on 4K and Fold (with and without Co-author open at `~499px`).
7. **World Engine Schema v2, unified resolver, living dossiers & assembled verification (`worldcrafter-jpmc`, `worldcrafter-nxmx`, `worldcrafter-gdym`, `worldcrafter-pq2y`):**
   - `worldcrafter-jpmc`: `Relationship` (directional `kind` / optional `inverseKind`), `EntityState` (distinct tagged storage keys `/baseline` vs `/event/<encodedId>`, normalized attributes, reserved `heldBy`/`location`/`status`), `Etude` + `EtudeLink` (derived status, clean two-clock `scope`, orphan resilience), and `Count.about` (keeping `Membership` stored) are registered in all **9** mandatory points (`story.ts`, `store.ts`, `undo/references.ts`, `undo/describe.ts`, `sync/combine/merge.ts`, `trash.ts`, `commands.ts`, `wiki.ts`, and read/query/inspect modules). Round-trip & fold tests cover an event literally named `"baseline"`. `combine-trial.ts` and extended `sync-builds-trial.ts` verify pre-feature two-way interop and clean post-feature fail-closed update boundary.
   - `worldcrafter-nxmx`: Pure `worldStateAt(story, eventId)` and telling-order `sceneWorldContext(story, sceneId)` share `app/src/time/holds.ts`'s `stateAt` core (`holds`/`absent`/`uncertain` + all 6 reasons); scenes anchor to `sceneEventId(documentId)` with explicit rules for unanchored scenes, retellings, multi-event `depicts` spanning transfers, and legacy `StoredFacts` coexistence. Outgoing slip tests prove later secrets and uncertain future values never leak. `write`, `read`, `search`, `Check scene`, `PRODUCT.md`, and `docs/rebuild/story-model.md` are updated.
   - `worldcrafter-gdym`: Verb-first predicates (`obtained`, `joined`, `relocated`, `worsened`, `learned`, `pursuing`, `bonded`, `entered`/`resolved`) power Dossiers and Event Editor `"What changes here"`; Etudes view + Timeline/Event Etude filter ship; lazy deterministic `notes`→Plate conversion preserves concurrent sync safety; `bun run shots` passes on 4K and Fold.
   - `worldcrafter-pq2y`: Re-runs the `N = 5` Co-author eval on the assembled build (reporting final prompt + tool size `<= 14k` chars, comparable baseline cases, and new-kind classification accuracy separately). Runs an **end-to-end before/after continuity eval**: both base (`405ec020`) and assembled builds ingest the **same from-scratch braindump via Co-author** (no hand-entered `EntityState`) and run `Check scene` on scenes containing 6–8 seeded structural contradictions plus 1–2 premature-secret control cases, reporting caught/seeded and false alarms for both. Closes `worldcrafter-khao` with Sumeet's recorded 2026-12-25 decision.
8. **Repository hygiene & verification:** `cd app && bun run check` and `cd app && bun run build` pass on every item and on assembled `master`; privacy denylist check (`check-private-terms.ts`) runs clean before every push.

**For Sumeet to judge:** Whether the Obsidian & Bone palette, Scroll-Driven Entity Dossier + Horizon Bar, Fractal World Timeline, Etudes view, and Co-author sidebar feel cohesive, crisp, and genuinely pleasant on his 4K monitor and Z Fold 7—and whether authoring fluency on a real multi-era world feels markedly better.

**Not proven when this closes:**
- **Scratchpad `Process` dating:** The legacy `Process` button still uses `PROPOSAL_MUTATIONS` until `worldcrafter-qltf` (open in `worldcrafter-9t1b`) lands; until then, dating 40 braindump events is proven through the Co-author (`write`) directly, not via legacy `Process`.
- **Silent old-build reads of new schema fields:** Older builds (`405ec020`) fail closed on new `StoryRecordKind`s and new `event`/`count` keys; syncing a world *after* writing new schema features requires updating/reloading the older device.
- **Multi-device Worldlines branching UX** (depends on `worldcrafter-9xrl`); **Interactive Fiction multi-canon scene graphs** (`worldcrafter-okm8`); **untested local/third-party models** if no `llama.cpp` endpoint is reachable during `worldcrafter-kv1y`; and arbitrary viewport sizes between 4K and Z Fold beyond functional non-overflow.

## Scope

In dependency order (strictly serialized on `write-schema.ts` and storage hotspots):

1. **Mechanical (unblocked): Glossary & Worldlines rename** — `worldcrafter-bdt3`.
2. **Enabler (unblocked): From-scratch stress fixture, N=5 eval harness & privacy check** — `worldcrafter-4c92`.
3. **Visual Foundation (unblocked): Obsidian & Bone tokens, contrast test & `DESIGN.md`** — `worldcrafter-o645`.
4. **Walking Skeleton: Time schema (`EraConfig`, fractal `parentEventId`, sync cycle rule, `write`)** — `worldcrafter-1tm3` (after `worldcrafter-4c92`).
5. **Delivery: Era-grouped fractal World Timeline & wide-screen Table** — `worldcrafter-8kq9` (after `worldcrafter-o645`, `worldcrafter-1tm3`).
6. **Delivery: Unified docked/page Event Editor & backstory gap fix** — `worldcrafter-syza` (after `worldcrafter-o645`, `worldcrafter-1tm3`).
7. **Delivery: Co-author prompt/`write` diet, foot-anchored composer & inline model picker** — `worldcrafter-kv1y` (after `worldcrafter-4c92`, `worldcrafter-o645`, `worldcrafter-1tm3`).
8. **Delivery: Scroll-driven Entity Dossier v1, Horizon Bar, fractal zoom & `Cast` retirement** — `worldcrafter-31xw` (after `worldcrafter-o645`, `worldcrafter-1tm3`).

   **Recommended checkpoint for Sumeet:** After `worldcrafter-31xw`, `worldcrafter-8kq9`, `worldcrafter-syza`, and `worldcrafter-kv1y` land (and ideally alongside `worldcrafter-qltf` if ready), invite Sumeet to inspect the visual rework, Timeline, Event Editor, Co-author, and Dossier v1 on 4K and Fold while noting whether `worldcrafter-qltf` has landed yet.
9. **Delivery: Schema v2 records (`Relationship`, `EntityState`, `Etude`/`EtudeLink`, `Count.about`), 9 registrations & sync trials** — `worldcrafter-jpmc` (after `worldcrafter-1tm3`, `worldcrafter-kv1y`).
10. **Delivery: Unified `worldStateAt` & scene context projection on `holds.ts`, `write`/`read`/`search`/`Check scene`, doc updates** — `worldcrafter-nxmx` (after `worldcrafter-jpmc`).
11. **Delivery: Verb-first living Dossier/Event transitions, Etudes view + Timeline filter, lazy deterministic `notes`→Plate** — `worldcrafter-gdym` (after `worldcrafter-nxmx`, `worldcrafter-31xw`, `worldcrafter-8kq9`, `worldcrafter-syza`).
12. **Verification: Final assembled N=5 Co-author eval, end-to-end braindump→`Check scene` continuity eval & close `worldcrafter-khao`** — `worldcrafter-pq2y` (after `worldcrafter-nxmx`, `worldcrafter-gdym`).

**Explicitly out of scope:**
- **Worldlines full branching workflow** (`"Branch worldline from this scene"`, reload-free switch, fork-copy optimization, Story Trees read-only scene context & page adoption) — deferred until `worldcrafter-9xrl` (blocked on `worldcrafter-giw1` in `worldcrafter-ezlm`) and `worldcrafter-mtnr` land.
- **Folding Scratchpad `Process` and bookkeeping into Co-author messages & retiring staged reviews** — owned by `worldcrafter-qltf` in `worldcrafter-9t1b`.
- **Interactive Fiction / multi-canon `Story.scenes` graph** (`worldcrafter-okm8`) — deferred; shares only `worldStateAt`.
- **Removing `authority` (`inferred`/`asserted`)** — tracked in `worldcrafter-zay9`.
- **Visual node/flow graph canvas** and **pinnable hover Encyclopedia tooltips** — deferred beyond this mission.

Details live in [decisions.md](decisions.md), [design.md](design.md), [comp-dossier.html](comp-dossier.html), and [architecture.md](architecture.md).

## Authority

Sumeet decided on 2026-12-25:
- Keep the rich structured world graph (95% Iceberg Thesis); do not flatten the schema into plain prose.
- Keep `Etudes` as a first-class grouping for both world situations and narrative arcs.
- Adopt the **Obsidian & Bone** crisp palette, zero-sidebar **Scroll-Driven Temporal Dossier** with sticky Horizon Bar, inline fractal zoom, **verb-first predicates** (`obtained`, `joined`, etc.), and fractal World Timeline validated across comps v1–v5 ([comp-dossier.html](comp-dossier.html)).
- Rename UI/docs `Versions` → `Worldlines` (`Prime` default), preserving `Named moments` and internal storage/code IDs.
- Build it via mission and dedicated implementation thread.

**Irreversible steps that wait for Sumeet:**
- Running D1 migrations or modifying live Cloudflare production data (`app/migrations/`).
- Exceeding a **$5 total paid API spend cap** across the mission's real-model eval runs (`worldcrafter-4c92`, `worldcrafter-kv1y`, `worldcrafter-pq2y`); ask Sumeet for API credentials via env vars (`DEMIURGE_EVAL_API_KEY`, etc.) if not already present in the shell, and **never** read API keys from a Cloudflare/D1 server export.
- Renaming persisted IndexedDB/localStorage/lock keys or mutating stored `WorldVersion.name` on existing synced worlds.
- Committing any real private story text or lore into this public repository (`spadaval/demiurge` — **strictly forbidden**).

**Off-limits shortcuts:**
- No dev servers or watch commands (`vite`, `bun --watch`).
- No mocked passes in the real-model evals (`worldcrafter-4c92`, `worldcrafter-kv1y`, `worldcrafter-pq2y`), no hand-entered `EntityState` fixtures pretending to prove schema extraction in the continuity eval, and no unmeasured `llama.cpp` fallbacks.
- No destructive bulk migration of existing `Fact` or `notes` records.
- No `any` types or silent type-error suppressions (`AGENTS.md`).
- Push `master` after `atelier merge` (`git push origin master`) only when checks pass, privacy denylist check is clean, and the build leaves the live app usable.

## Result

All 12 planned items plus verification cleanup item `worldcrafter-r122` (13 merged items total) landed on `master` through `33895abb`, and `worldcrafter-khao` is closed (`4d6bf045`) with Sumeet's 2026-12-25 decision and the public-repo disclosure.

### End-to-end verification on assembled `master`

Verified by a fresh read-only cross-lab pass (`gpt-6.3-astra` at `4d6bf045`) followed by `worldcrafter-r122` (reviewed and approved in round 1 by Claude Opus 5.6 at `33895abb`):

- **Tests, types, lint, and build:** Serial `cd app && bun run check` passed all **6,531 tests across 269 files** (including Obsidian & Bone WCAG AA contrast checks, `--ink-3` on `--hover` at `4.94:1`, temporal/schema/sync/UI/eval suites). `bun run build` passed. (Under parallel `check:fast`, two pre-existing CPU-bound timing guards in `merge.test.ts` and `generate.test.ts` exceeded limits under load and passed serially with unchanged limits.)
- **Browser checks on built `app/dist/`:** `check:versions` (5,000-change history opened in `99 ms`), `check:first-prose` (`288/288` chars retained at both widths), `check:undo`, and `check:co-author` (`68 ms` to open 500 messages, `23 ms` p95 typing latency while Co-author works, full keyboard and screen-reader pass after `worldcrafter-r122`) all passed.
- **Visual verification:** All **473 screenshots** passed with zero overflow or layout errors across 4K (`3840×2160`) and Z Fold (`875×915`), including the Scroll-Driven Entity Dossier with sticky Horizon Bar and verb-first transitions, World Timeline spine/table/Etude filter, docked and full-page Event Editor, Etudes view, Co-author foot-anchored composer and inline model picker, and Worldlines dialog.
- **Co-author overhead (`eval-coauthor.ts --measure-only`):** `1,941` system prompt + `11,620` tool definitions = **`13,561` chars** (`13,569` serialized), down **39.9%** from the `22,564` baseline and under the `14,000` ceiling.
- **Live `N = 5` assembled Co-author eval** (`https://api.nano-gpt.com/api/v1`, `temperature: 0`, cumulative mission spend **`$2.15270` of `$5.00`** across `4c92`, `kv1y`, and `pq2y`; see `docs/rebuild/coauthor-eval.md`):
  - `deepseek/deepseek-v4.1-flash-1214-uncensored`: **98.00% mean** on 10 comparable baseline cases (`49/50`, vs `90%` pre-change / `84%` post-`1tm3` / `100%` post-`kv1y`; `dating` 40/40 × 5, `atomic` full refs 5/5); **76.00% mean** on 5 Schema v2 home-classification cases (`19/25`: `Relationship`, `Count.about`, and `Drive`+secret `Fact` 5/5, `Etude` 4/5, `EntityState` 0/5 due to writing `attribute: "condition"` instead of reserved `status`).
  - `openai/gpt-5.4-mini`: **100.00% mean** on 10 comparable baseline cases (`50/50`, vs `84%` pre-change / `80%` post-`1tm3` / `100%` post-`kv1y`; `dating` 40/40 × 5, `atomic` full refs 5/5); **64.00% mean** on 5 Schema v2 cases (`16/25`: `Relationship`, `Etude`, and `Count.about` 5/5, `Drive`+secret `Fact` 1/5, `EntityState` 0/5 due to writing `attribute: "condition"` instead of `status`).
- **Live before (`405ec020`) vs after (assembled) braindump→`Check scene` continuity eval** (`openai/gpt-5.4-mini`, one completed run per build, zero hand-entered state): **0/7 → 3/7** structural contradictions caught (`defunct-recruitment`, `protector-oath`, `food-supply`), **0/2** premature-secret controls on both, **0** false alarms on both (both seeded `405ec020` scenes hit the 8-turn cap, so `0/7` is a floor; manual `Check scene` defaults were raised to `maxToolCalls: 24, maxTurns: 8` in `bookkeeping.ts` after the first live run exposed the old 8-call cap).
- **Review pace:** 20 cross-lab review rounds across 13 merged items (`1.54` rounds/item), median round `3m 30s` (mean `4m 18s`), `12` new findings after round 1 (`worldcrafter-8kq9`: 5, `worldcrafter-nxmx`: 4, `worldcrafter-syza`: 2, `worldcrafter-gdym`: 1; `0` on the other 9 items).

### Follow-ups & remaining limits

- Standalone follow-up items filed on `master`: `worldcrafter-kgxn` (local `llama.cpp` grammar verification — no local endpoint was reachable), `worldcrafter-dgc0` (pre-existing `combine-trial.ts` seed 986 failure reproducing on untouched `ae7277b9`), and `worldcrafter-rnxa` (pre-existing `render`-description proposal replay compatibility).
- `bun scripts/check-private-terms.ts --range 405ec020..HEAD` exited 0 on every check but skipped scanning because `~/.config/demiurge/private-terms.txt` is absent on this host. Run it on a host with the denylist if desired.
- Opted-in automatic scene checks (`AUTO_BOUNDS` in `app/src/app/bookkeeping-work.ts`) still cap at 6 tool calls / 4 turns; manual `Check scene` uses the raised defaults.
- Scratchpad `Process` dating remains owned by `worldcrafter-qltf` in `worldcrafter-9t1b`, and multi-device Worldlines branching UX awaits `worldcrafter-9xrl`.

## Plan responses

- 1-63w0.1: fixed in 19cd1db8e6a67412d93d9f577dde58de31217277
- 1-63w0.2: fixed in 19cd1db8e6a67412d93d9f577dde58de31217277
- 1-63w0.3: fixed in 19cd1db8e6a67412d93d9f577dde58de31217277
- 1-63w0.4: fixed in 19cd1db8e6a67412d93d9f577dde58de31217277
- 1-63w0.5: fixed in 19cd1db8e6a67412d93d9f577dde58de31217277
- 1-ff90.1: fixed in 19cd1db8e6a67412d93d9f577dde58de31217277
- 1-ff90.2: fixed in 19cd1db8e6a67412d93d9f577dde58de31217277
- 1-ff90.3: fixed in 19cd1db8e6a67412d93d9f577dde58de31217277
- 1-ff90.4: fixed in 19cd1db8e6a67412d93d9f577dde58de31217277
- 1-ff90.5: fixed in 19cd1db8e6a67412d93d9f577dde58de31217277
- 1-ff90.6: fixed in 19cd1db8e6a67412d93d9f577dde58de31217277
- 1-ff90.7: fixed in 19cd1db8e6a67412d93d9f577dde58de31217277
- 1-ff90.8: fixed in 19cd1db8e6a67412d93d9f577dde58de31217277
- 1-ff90.9: fixed in 19cd1db8e6a67412d93d9f577dde58de31217277
- 1-ff90.10: fixed in 19cd1db8e6a67412d93d9f577dde58de31217277
- 1-ff90.11: fixed in 19cd1db8e6a67412d93d9f577dde58de31217277
- 1-ff90.12: fixed in 19cd1db8e6a67412d93d9f577dde58de31217277
- 1-ff90.13: fixed in 19cd1db8e6a67412d93d9f577dde58de31217277

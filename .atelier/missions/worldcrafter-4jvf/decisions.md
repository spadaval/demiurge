# Decisions — Mission `worldcrafter-4jvf`

Each product and architectural fork explored across the 2026-12-25 audit, real synced world check, v1–v5 visual comps ([comp-dossier.html](comp-dossier.html)), two rounds of shaping review, and blind two-lab plan review (`1-63w0` and `1-ff90`), with the settled choice and rationale.

---

## Fork 1: Strip the schema vs. deepen it with disciplined single-home records

- **Options:**
  - *A (Strip down):* Collapse records into markdown prose documents + minimal links to simplify the prompt and UI.
  - *B (Typed per-kind templates):* Bring back per-entity-kind structured fields (`app/src/world/facts.ts` style, World Anvil templates).
  - *C (Disciplined minimal primitives — **Chosen**):* Keep existing strengths (`Actor`, `WorldEntity`, `StoryObject`, `Membership`, `Drive`, `Event`, `Cause`, `Knowledge`, `Version`, `Count`, `OpenQuestion`, `Candidate`, `Scene`), narrow `Fact` additively to plot-tracked secrets/truths, and add 3 sync-safe record kinds (`Relationship` with directional `kind` / optional `inverseKind`, `EntityState`, `Etude`+`EtudeLink`) plus `EraConfig`, `TimeEvent.parentEventId`, and `Count.about`.
- **Rationale:** Sumeet reaffirmed the 95% Iceberg Thesis—flattening into prose loses computability and continuity checking, while per-kind templates cause form fatigue (`worldcrafter-2y4g`). Empirical audit of a real 21-fact world (`worldcrafter-khao`) proved 20/21 facts were misplaced bios, state transitions, ties, or eras. Strict single-home rules (`location`/`heldBy`/`status` ONLY in `EntityState`, numeric ranks/reputations ONLY in `Count.about`, enduring bonds ONLY in `Relationship`, one-off occurrences ONLY in `Event`) prevent creating a new junk drawer.

## Fork 2: Migrate `Membership` into `Relationship` vs. keep `Membership` stored

- **Options:**
  - *A (Fold `Membership` into `Relationship` in storage):* One stored type, requires migrating ~23 consuming modules (`app/src/story/learning.ts:485`) and historical worlds.
  - *B (Keep `Membership` stored, unify in UI & `write` — **Chosen**):* Leave `Membership` intact in storage and existing modules; present Memberships and Relationships together in Dossiers, Events, and `write`.
- **Rationale:** Honors the additive/no-bulk-migration rule and avoids risky churn across 23 modules while giving the writer and model one clean conceptual surface.

## Fork 3: Time-varying entity state, tagged keys, and fractal sync cycle-breaking

- **Options:**
  - *A (Delta-based state events + `event ?? "baseline"` key):* Deltas break under partial order and re-dating; untagged `"baseline"` collides with an event literally named `"baseline"`.
  - *B (Value-based `EntityState` with distinct tagged keys + explicit `parentEventId` with deterministic sync cycle-breaking — **Chosen**):* Store one sync-safe record per entry keyed as `entityState/<subjectKind>/<subjectId>/<normalizedAttribute>/baseline` vs `.../event/<encodedEventId>` (eliminating any collision with an event named `"baseline"`), storing resulting values (not deltas) with normalized attributes (`heldBy`, `location`, `status` reserved). Add optional `parentEventId?: EventId` on `TimeEvent` compiled as containment in chronology, with a deterministic cycle-breaking rule (break cycles at the lexicographically largest `EventId` in the cycle, surfacing a non-blocking problem; treat missing parents as roots) so concurrent `A→B` / `B→A` sync edits never make a world unreadable.
- **Rationale:** Values survive event re-dating and partial orders; tagged keys prevent collisions; deterministic cycle-breaking guarantees concurrent offline edits always open a traversable tree.

## Fork 4: Reuse `app/src/time/holds.ts` vs. build a second temporal resolver

- **Options:**
  - *A (Build a separate two-valued `worldStateAt` keyed by `scene.depicts[0]`):* Duplicates `holds.ts`, drops `absent` and `during`/6-reason uncertainty, and fails when `scene.depicts` is empty, spans a transfer, or retells an event across a revelation.
  - *B (Unify on `holds.ts`'s `stateAt` core + separate story-time `worldStateAt` and telling-order `sceneWorldContext` — **Chosen**):* Share one `stateAt` evaluation engine (`holds`, `absent`, `uncertain` + all 6 uncertainty reasons) for both legacy `StoredFacts` and new Schema v2 records. Keep `worldStateAt(story, eventId)` strictly pure for story time, and add scene-aware `sceneWorldContext(story, sceneId)` anchored at `sceneEventId(documentId)` for telling-order Story Etudes, reader knowledge, and spoiler-free scene slips.
- **Rationale:** Eliminates dual-resolver drift, handles retellings and multi-event scenes honestly, and guarantees later secrets and uncertain future values never leak into outgoing scene slips.

## Fork 5: Cross-build compatibility boundary for new kinds & fields

- **Options:**
  - *A (Pretend older builds `405ec020` silently read new `StoryRecordKind`s and new `event`/`count` keys):* False — `storyFromRecords` (`app/src/story/store.ts:296`), `checkEventKeys` (`story.ts:1512`), and `checkCount` (`story.ts:1093`) all fail closed on unknown kinds/keys.
  - *B (Explicit pre-feature two-way interop + clean post-feature update boundary — **Chosen**):* New builds never write new kinds/fields until the writer explicitly uses them (preserving full two-way sync with `405ec020` on untouched worlds); once new schema features are written, an older build fails closed cleanly with the reload/update prompt without corrupting server data, verified by extended `sync-builds-trial.ts`.
- **Rationale:** Honest with the existing codebase's fail-closed parser and protects synced worlds from silent partial drops.

## Fork 6: Entity Dossier layout & Obsidian & Bone visual system (v1 → v5 comps)

- **Options:**
  - *A (2-column dossier with fixed right-hand status sidebar or 4-col KPI strip — Rejected in v1/v2/v3):* Cramped on Fold (`~499px` with Co-author open), felt like SaaS/LLM slop, and repeated events already visible on screen. Warm olive/brown wash (v3) felt muddy.
  - *B (Fixed left fractal tree + living article — v4):* Better, but still added an internal sidebar.
  - *C (Crisp **Obsidian & Bone** + Scroll-Driven Temporal Dossier with sticky Horizon Bar & inline fractal zoom — **Chosen in v5**, committed at [comp-dossier.html](comp-dossier.html)):* Zero internal sidebar on Entity pages; slim sticky Horizon Bar; animate-on-scroll Era chapters (`prefers-reduced-motion` respected); **verb-first predicates** (`obtained`, `joined`, `worsened`, `learned`, `pursuing`); inline fractal zoom disclosures; and `--ink-3: #848ea3` guaranteeing `>= 4.5:1` WCAG AA contrast on `--hover`. Macro World Timeline uses the complementary Era-grouped fractal spine + wide-screen Table + docked `.side-panel` Event Editor.
- **Rationale:** Preserves 100% width on 4K and Fold, solves multi-era character transformations cleanly, meets WCAG AA on every surface, and matches Sumeet's explicit v5 sign-off.

## Fork 7: One `write` tool, honest prompt budget & N=5 real-model evals

- **Options:**
  - *A (Split `write` into domain tools, or build an unmeasured `llama.cpp` fallback):* Splitting loses atomic forward-ref `kind:id` validation; an unmeasured fallback is dead code.
  - *B (Keep one `write`, serialize schema edits, measure `N=5` trials before & after, and validate fallback only if `llama.cpp` is reachable — **Chosen**):* Serialize `4c92` baseline → `1tm3` → `kv1y` (`~11k–12k` target) → `jpmc`/`nxmx` → `pq2y` (`<= 14k` assembled target + end-to-end braindump→`Check scene` continuity eval). Build local fallback only if a real `llama.cpp` endpoint is reachable and measured; otherwise ship one hosted-validated encoding and file a follow-up item.
- **Rationale:** Prevents noisy single-run eval passes, covers tiered kinds (`counts`, `versions`, `candidates`, `readerQuestions`, `deliberateGaps`, containers), and proves the Schema v2 continuity thesis end-to-end rather than on hand-entered fixtures.

## Fork 8: Multiverse vocabulary (`Worldlines` / `Prime` / `Named moments`) without mutating stored names

- **Options:**
  - *A (Rewrite stored `WorldVersion.name = "Main"` across existing worlds):* Mutates synced storage without a human gate and collides with `worldcrafter-6sjz`.
  - *B (UI/docs rename using a non-destructive `displayWorldlineName` helper keyed on `MAIN` until `worldcrafter-6sjz` moves the role — **Chosen**):* Displays `"Prime"` for `version.id === MAIN && version.name === "Main"`, replaces `name !== "Main"` checks with `id !== MAIN`, blocks creating duplicate `"Prime"`/`"Main"` names, leaves storage and internal IDs (`main`, `WorldVersion`, `check:versions`) untouched, and coordinates docs/items with `worldcrafter-swgq`, `worldcrafter-6sjz`, and `worldcrafter-9xrl`.
- **Rationale:** Cleanly separates read-only **Named moments**, PR-style **Worldlines**, story-model **Versions** (conflicting accounts), and deferred IF (`worldcrafter-okm8`) with zero storage risk.

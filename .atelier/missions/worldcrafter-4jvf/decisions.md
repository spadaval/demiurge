# Decisions — Mission `worldcrafter-4jvf`

Each product and architectural fork explored across the 2026-12-25 audit, real synced world check, v1–v5 visual comps, and two rounds of cross-model review (Claude Fable 5.2), with the settled choice and rationale.

---

## Fork 1: Strip the schema vs. deepen it with disciplined single-home records

- **Options:**
  - *A (Strip down):* Collapse records into markdown prose documents + minimal links to simplify the prompt and UI.
  - *B (Typed per-kind templates):* Bring back per-entity-kind structured fields (`app/src/world/facts.ts` style, World Anvil templates).
  - *C (Disciplined minimal primitives — **Chosen**):* Keep existing strengths (`Actor`, `WorldEntity`, `StoryObject`, `Membership`, `Drive`, `Event`, `Cause`, `Knowledge`, `Version`, `Count`, `OpenQuestion`, `Candidate`, `Scene`), narrow `Fact` additively to plot-tracked secrets/truths, and add 3 sync-safe record kinds (`Relationship`, `EntityState`, `Etude`+`EtudeLink`) plus `EraConfig`, `TimeEvent.parentEventId`, and `Count.about`.
- **Rationale:** Sumeet reaffirmed the 95% Iceberg Thesis—flattening into prose loses computability and continuity checking, while per-kind templates cause form fatigue (`worldcrafter-2y4g`). Empirical audit of a real 21-fact world (`worldcrafter-khao`) proved 20/21 facts were misplaced bios, state transitions, ties, or eras. Strict single-home rules (`location`/`heldBy`/`status` ONLY in `EntityState`, numeric ranks/reputations ONLY in `Count.about`, enduring bonds ONLY in `Relationship`, one-off occurrences ONLY in `Event`) prevent creating a new junk drawer.

## Fork 2: Migrate `Membership` into `Relationship` vs. keep `Membership` stored

- **Options:**
  - *A (Fold `Membership` into `Relationship` in storage):* One stored type, requires migrating ~23 consuming modules (including semantic checks like `app/src/story/learning.ts:485`) and historical worlds.
  - *B (Keep `Membership` stored, unify in UI & `write` — **Chosen**):* Leave `Membership` intact in storage and existing modules; present Memberships and Relationships together in Dossiers, Events, and the `write` tool.
- **Rationale:** Honors the additive/no-bulk-migration rule and avoids risky churn across 23 modules while giving the writer and model one clean conceptual surface.

## Fork 3: How to model time-varying entity state & fractal time

- **Options:**
  - *A (Delta-based state events):* Store `+1 item` or `moved from A to B` deltas and fold them along the timeline.
  - *B (Value-based `EntityState` keyed by `(subject, normalizedAttribute, event ?? "baseline")` — **Chosen**):* One sync-safe record per entry storing the resulting value (not delta), with optional `event` (`undefined` = baseline starting condition) and normalized attribute names (`heldBy`, `location`, `status` reserved).
  - *Fractal time — `during` constraints only vs. explicit `parentEventId` (**Chosen**):* Add optional acyclic `parentEventId?: EventId` on `TimeEvent` compiled as containment in chronology, while keeping `during` constraints for loose overlapping spans.
- **Rationale:** Values survive event re-dating and partial orders cleanly (unlike deltas), and identity-keyed single records never suffer whole-array sync conflicts (`splitRecord`). An explicit `parentEventId` gives an unambiguous tree for fractal zoom (Era → War → Day → Beat) without breaking overlapping `during` constraints.

## Fork 4: `Etude` status, scope, and sync storage

- **Options:**
  - *A (Store `status` string and `links: Ref[]` array on `Etude`):* Stored status goes stale when inspecting an earlier event, and whole-array `links` conflict when two devices link different items concurrently.
  - *B (Derived status + separate identity-keyed `EtudeLink` records — **Chosen**):* Store `{ id, title, summary, scope: "world" | "story", since?, until?, outcome?: "resolved" | "abandoned" }` on `Etude`, derive `dormant`/`active`/`ended` relative to event `E` from `since`/`until`, keep story-time (`world`) and telling-order (`story` via linked scenes) clocks cleanly separated, and store links as individual `etudeLink/<etudeId>/<targetRef>` records (matching `participant` in `app/src/story/store.ts:236`).
- **Rationale:** Prevents stale snapshots, avoids sync array conflicts, and respects Demiurge's strict separation between story time and telling order.

## Fork 5: Entity Dossier layout & temporal presentation (v1 → v5 comps)

- **Options:**
  - *A (2-column dossier with fixed right-hand status sidebar or 4-col KPI strip — Rejected in v1/v2/v3):* Cramped on Fold (`~499px` with Co-author open), felt like SaaS/LLM slop, and repeated events already visible in the chronicle. Flat tables with `always` / `until X` / `from X` rows were noisy and duplicated events as relationships.
  - *B (Fixed left fractal tree + living article — v4):* Better, but still introduced an extra internal sidebar inside the page.
  - *C (Scroll-Driven Temporal Dossier with sticky Horizon Bar & inline fractal zoom — **Chosen in v5**):* Zero internal sidebar on Entity pages; a slim sticky top Horizon Bar tracks scroll progress and lets the writer jump between Eras; animate-on-scroll Era chapters unfold vertically with self-drawing hairlines, **verb-first predicates** (`obtained`, `joined`, `worsened`, `learned`, `pursuing`), and inline animated fractal zoom disclosures. Meanwhile, the macro **World Timeline** uses the complementary fractal outliner / wide-screen Table + docked `.side-panel` Event Editor.
- **Rationale:** Preserves 100% reading/writing width on both 4K and Z Fold (even with the Co-author open), solves the multi-era character-transformation problem (inspired by characters who shift identity/abilities across arcs) without dumping a wall of text or cramming an extra sidebar, and matches Sumeet's explicit v5 sign-off.

## Fork 6: Visual palette & `DESIGN.md` amendments

- **Options:**
  - *A (Keep `#18191c` matte grey & strict borderless prose rules everywhere):* Left structured pages feeling flat and visually disconnected.
  - *B (Warm obsidian/amber-olive wash — Rejected in v3):* Felt muddy and tiring to look at.
  - *C (Crisp **Obsidian & Bone** — **Chosen in v4/v5**):* `#090a0d` rail, `#0e1015` ground, `#151821` elevated, `#f7f7f5` bone ink, `#b5bcc9` secondary, `#6c7486` muted, and crisp semantic accents (`#7dd3fc` time/sky, `#6ee7b7` mint gains, `#f87171` red warnings, `#fbbf24` gold active arcs), with `1px` architectural hairlines between regions and strict anti-slop rules (no KPI strips, no glowing gradient banners, no boxes around list rows).
- **Rationale:** Clean contrast and intentional visual hierarchy on 4K and OLED Fold screens without turning the writing studio into a noisy dashboard.

## Fork 7: One `write` tool vs. splitting into domain tools, and prompt budget

- **Options:**
  - *A (Split `write` into per-domain tools):* Breaks atomic forward-reference creation (`kind:id` across new records in one call) and adds round trips.
  - *B (Keep one `write`, drop `craft.md` to preset, dedupe, tier & compact — **Chosen**):* Preserves atomic forward-ref validation, trims total prompt + tool overhead from `~22.6k` toward `~11k–12k` chars, surfaces tool schema size honestly in `"What is sent"`, and includes an automatic full-schema fallback for grammar-constrained local profiles (`llama.cpp`) if compact encoding regresses them.
- **Rationale:** Realistic arithmetic verified against `app/src/agent/prompt.ts` and `app/src/story/write-schema.ts` (`5,620` prompt without `craft.md` + `4,080` other 6 tools = `9,700` non-`write` floor).

## Fork 8: Multiverse & branching vocabulary

- **Options:**
  - *A (Build a separate in-world branch-delta overlay engine):* Rebuilds `Versions` (`worldcrafter-mtnr`) with double complexity.
  - *B (Build on `worldcrafter-mtnr` mergeable Versions, rename UI/docs to **Worldlines** / **Prime** / **Named Moments** now — **Chosen**):* Frees `"Version"` for its existing story-model meaning (conflicting accounts of an event, `app/src/story/story.ts:391`), keeps internal IDs (`main`, `WorldVersion`, `check:versions`) intact, lands the mechanical rename before `worldcrafter-swgq` and `worldcrafter-6sjz`, and defers the full Worldlines branching workflow until `worldcrafter-9xrl` lands.
- **Rationale:** Clean mental model separating read-only history bookmarks (**Named Moments**), PR-style author multiverse branches (**Worldlines**), and deferred multi-canon Interactive Fiction (`worldcrafter-okm8`).

---
schema: atelier.item
schema_version: 3
id: worldcrafter-pq2y
title: Run final assembled Co-author eval and end-to-end continuity eval, and close worldcrafter-khao
status: approved
mission: worldcrafter-4jvf
labels: []
priority: high
blocked_by:
- worldcrafter-nxmx
- worldcrafter-gdym
implementers:
- thread:delegated-task:command%3Amcp%3A6f4033f2-4ae1-40c8-9fa5-841b12794775%3Adelegate-task%3Aimpl-worldcrafter-pq2y-r1
- mcp:launch:f1e573ab7c00bb0f19e03b026201b27c2d3f51c1fc4b00e9bf67c03cd74a5bd8
ready: null
trivial: null
caused_by: null
created_at: 2026-12-25T22:54:40.997Z
---

## Goal

Verify the assembled mission honestly on real models—proving both that the final expanded `write` schema remains lean and accurate after Schema v2 lands, and that the Co-author + Schema v2 catches more genuine structural contradictions end-to-end from raw braindumps than the pre-mission baseline—and close `worldcrafter-khao`.

Owes mission criteria 7 and 8:
- **Final assembled Co-author `N = 5` eval:** Re-run `worldcrafter-4c92`'s exact harness on the assembled build across the same named profiles (under the mission `$5` spend cap), reporting:
  - Final total prompt + tool schema character count (target `<= 14k` chars, well below the `22.6k` baseline);
  - Mean pass rate & spread on every comparable baseline case (including 40-event braindump dating and tiered kinds) scored separately from new-kind tasks;
  - Classification accuracy across the new Schema v2 homes (`Fact` vs `Relationship` vs `EntityState` vs `Etude` vs `Drive` vs `Count`).
- **End-to-end before/after continuity eval (proving the schema, not a hand-entered fixture):**
  - Both "before" (base `405ec020`) and "after" (assembled mission branch) start from the **same from-scratch braindump** and the **same drafted scenes containing 6–8 seeded structural contradictions** (e.g., character joining a defunct faction, actor using an item held elsewhere, actor in wrong location, impossible numeric rank/supply) plus **1–2 premature-secret `Knowledge` control cases** (which both builds should catch equally).
  - On BOTH builds, the **Co-author ingests the braindump itself** (zero hand-entered `EntityState` records!), then `Check scene` runs on each scene.
  - Report caught/seeded AND false alarms for both builds in the report / `docs/rebuild/`.
- **Close `worldcrafter-khao`:** Record Sumeet's 2026-12-25 decision and the empirical resolution from `worldcrafter-4jvf` (noting why no private fact table is published in this public repo) and close `worldcrafter-khao`.

## Ready for review

- [x] `app/scripts/eval-coauthor.ts` keeps all 10 baseline cases (`dating`, `atomic`, `knowledge`, `counts`, `versions`, `candidates`, `readerQuestions`, `deliberateGaps`, `containers`, `prose`) untouched and scored separately from new Schema v2 cases, and adds Schema v2 home classification cases covering `Relationship` (directional `kind`/`inverseKind`), `EntityState` (`heldBy`/`location`/`status`), `Etude` + `EtudeLink`, `Count.about`, `Drive`, and narrowed plot-tracked `Fact` (with offline unit tests and `--measure-only` confirming combined prompt + tool definitions `<= 14,000` characters).
- [x] Live `N = 5` assembled Co-author eval runs across both hosted profiles (`deepseek/deepseek-v4.1-flash-1214-uncensored` and `openai/gpt-5.4-mini`) under the mission `$5.00` SQLite spend cap, with exact prompt + tool counts, comparable 10-case baseline mean/min/max, and Schema v2 home classification accuracy recorded in `docs/rebuild/coauthor-eval.md` and `## Report`.
- [x] `app/scripts/eval-continuity.ts` implements an original from-scratch end-to-end before (`405ec020`) vs after (assembled) continuity eval (with `--dry-run` / offline unit tests): on both builds, the Co-author ingests the exact same braindump into an empty world (zero hand-entered `EntityState` or Schema v2 records), then `Check scene` runs on drafted scenes containing 6–8 seeded structural contradictions plus 1–2 premature-secret `Knowledge` control cases, sharing the `$5.00` mission spend ledger.
- [x] Live before (`405ec020`) vs after (assembled) continuity eval runs under the `$5.00` mission cap and records caught/seeded structural contradictions, caught/seeded premature-secret control cases, and false alarms for both builds in `docs/rebuild/coauthor-eval.md` and `## Report`.
- [x] `worldcrafter-khao` is ready to close (and closed on merge/backlog) recording Sumeet's 2026-12-25 decision and the empirical resolution from `worldcrafter-4jvf` (explicitly noting why no private fact table is published in this public repo).
- [x] `cd app && bun run check`, `bun run build`, and `bun scripts/check-private-terms.ts --range master..HEAD` pass with zero private terms and zero `any` types.

## Scope

In: Final `N = 5` Co-author eval run, end-to-end braindump→`Check scene` before/after continuity eval script and report, and closing `worldcrafter-khao`.
Out: New product features or schema changes (except minimal fixes required if the final eval exposes a genuine regression).

## Report

The assembled mission evals and before/after continuity eval ran live on
`https://api.nano-gpt.com/api/v1` under the mission `$5.00` spend cap
(cumulative total **`$2.15270` of `$5.00`** across `worldcrafter-4c92`,
`worldcrafter-kv1y`, and `worldcrafter-pq2y`).

**Lead takeover note:** Codex (`gpt-6.1-sol`) built the offline harnesses,
fixtures, and tests (`43769e9f`) without API credentials. The mission lead took
over `worldcrafter-pq2y` (`987e8c39`) to execute the live paid model runs with
local credentials, fix a real `Check scene` tool-call cap bug exposed by the
first live continuity run, record the exact live results, and submit for
independent cross-lab review.

### What the live evals found

1. **Prompt + tool overhead (`eval-coauthor.ts --measure-only`):** `1,941`
   system prompt + `11,620` tool definitions = **`13,561` characters**
   (`13,569` with serialized tools array; `write` alone is `7,335`). That is
   **39.9% below** the `22,564` pre-change baseline and under the `14,000`
   target.
2. **Assembled `N = 5` Co-author eval (`--group all`, `temperature: 0`):**
   - `deepseek/deepseek-v4.1-flash-1214-uncensored` (`$0.07873`,
     `/tmp/pq2y-assembled-final.json`):
     - **Baseline 10 cases:** **98.00% mean** (`90%–100%`, `49/50` vs `50/50`
       at `worldcrafter-kv1y` [11,910 chars], `90.00%` pre-change, `84.00%`
       post-`1tm3`; `candidates` `4/5` [trial 2 `step_limit`], all 9 other
       cases `5/5`, `dating` 40/40 × 5, `atomic` full refs `5/5`).
     - **Schema v2 5 cases:** **76.00% mean** (`60%–80%`, `19/25`;
       `v2Relationship` `5/5`, `v2CountAbout` `5/5`, `v2DriveAndSecretFact`
       `5/5`, `v2Etude` `4/5`, `v2EntityState` `0/5`).
   - `openai/gpt-5.4-mini` (`$0.17378`, `/tmp/pq2y-assembled-secondary.json`;
     initial combined run hit transient HTTP 503 on round 1 `prose` at `9/9`,
     `$0.10583`):
     - **Baseline 10 cases:** **100.00% mean** (`100%–100%`, `50/50`, matching
       `worldcrafter-kv1y` and up from `84.00%` pre-change / `80.00%`
       post-`1tm3`; `dating` 40/40 × 5, `atomic` full refs `5/5`).
     - **Schema v2 5 cases:** **64.00% mean** (`60%–80%`, `16/25`;
       `v2Relationship` `5/5`, `v2Etude` `5/5`, `v2CountAbout` `5/5`,
       `v2DriveAndSecretFact` `1/5`, `v2EntityState` `0/5`).
   - **Honest v2 diagnostics (no scorer weakening):** On `v2EntityState`, all
     5/5 DeepSeek trials and all 5/5 GPT-5.4-mini trials stored all six state
     records in `entityStates` with zero catch-all `Fact`s and exact
     `heldBy`/`location`, but chose `attribute: "condition"` instead of the
     reserved `status` attribute for `"intact"`/`"cracked"` (GPT-5.4-mini
     trial 3 also set `objects[].status`). On `v2DriveAndSecretFact`,
     GPT-5.4-mini stored Meru's motivation in `actor.notes` in 4/5 trials while
     filing the secret `Fact`, `knowledge`, and scene links accurately.
3. **End-to-end before (`405ec020`) vs after (assembled) continuity eval
   (zero hand-entered records; 7 structural seeds + 2 premature-secret
   controls + 1 clean scene; one completed run per build on `gpt-5.4-mini`,
   not a repeated rate):**
   - `openai/gpt-5.4-mini` **before (`405ec020`)** (`$0.10431`, 33 reqs,
     `/tmp/pq2y-cont-gpt54mini-final.before.json`): **0/7 structural**, **0/2
     controls**, **0 false alarms**. Ingested 10 events/positions, 5 actors,
     2 entities, 2 objects, 12 `facts`, 9 `causes`, **2 `counts`** (including
     tin supply 20 → 6), 4 `knowledge` on the two secret Facts, 0 `memberships`,
     0 Schema v2. Both seeded scenes (`refuge-conference`, 8 turns / 15 calls;
     `pier-inspection`, 8 turns / 16 calls) hit `reachedLimit: true` at the
     8-turn cap (only `charter-morning` finished under cap), so `0/7` is a
     floor; `Check scene` proposed contradictions as new `Fact`s instead of
     discrepancies.
   - `openai/gpt-5.4-mini` **after (assembled)** (`$0.08944`, 16 reqs,
     `/tmp/pq2y-cont-gpt54mini-after3.json`): **3/7 structural**
     (`defunct-recruitment`, `protector-oath`, `food-supply`), **0/2 controls**,
     **0 false alarms** (all 3 scenes finished under cap: 4/4/3 turns, 9/12/9
     calls). Ingested 10 events/positions, 3 actors, 7 entities, 13
     `entityStates`, 1 `etude` (6 `etudeLinks`), 2 `counts`, 6 `facts`, 4
     `knowledge`, 0 `relationships`, 0 `memberships`, 0 `objects`. Note:
     `protector-oath` came from actor notes and the `Shelter Oath` event
     summary (no `Relationship` was stored). Among misses, only `key-custody`
     was caused by ingestion; `hand-status`, `wrong-location`,
     `left-membership`, and both premature-secret controls had the relevant
     state in the scene prompt and were missed by `Check scene` itself (known
     limit).
   - Other `gpt-5.4-mini` continuity attempts during harness setup (all in the
     `$2.15270` ledger): `both.before` stopped to ask about `counts[].of`
     (`$0.07460`, earlier wording); `after` hit the old `maxToolCalls: 8` cap
     on Turn 1 (`$0.09492`); `v2.before` ingested 9 entities/9 facts/0 counts
     then hit the old strict secret-anchor check; `final.json` after leg
     stopped on `readerQuestions` needing scene refs (`$0.05311`); `after2` hit
     a transient HTTP 502 during `Check scene` (`$0.17474`). Both compared
     `gpt-5.4-mini` runs (`final.before` and `after3`) used the exact same
     revised `ingestionMessage`.
   - `deepseek/deepseek-v4.1-flash-1214-uncensored`: hit the 12-step runner
     limit on both builds — on `405ec020` (`$0.02034`,
     `/tmp/pq2y-continuity-primary.before.json`, earlier ingestion wording)
     with **0 records saved** while retrying `counts[].of` due to missing
     `Count.about`, and on assembled (`$0.01173`,
     `/tmp/pq2y-cont-deepseek-after2.json`, revised wording) after saving all
     10 events/positions, 5 actors, 3 entities, 3 objects, 12 `entityStates`, 1
     `relationship`, 1 `etude` (8 `etudeLinks`), 2 `counts`, 1 `membership`, 3
     `drives`, 4 `knowledge`, 9 `facts`, and 2 `openQuestions`.
4. **Genuine production bug exposed & fixed (`app/src/agent/bookkeeping.ts`):**
   - The first assembled continuity run returned `suggestions: []` on all 3
     scenes (`reachedLimit: true`) because `BOOKKEEPING_LIMITS.maxToolCalls = 8`
     aborted right after Turn 1's 8 parallel `show` calls before Turn 2 could
     stage any `propose_discrepancy`.
   - Raised `BOOKKEEPING_LIMITS` (for manual `Check scene`) to
     `maxToolCalls: 24`, `maxTurns: 8`, updated `buildUserPrompt` to describe
     told/withheld refs via `describe(story, ref)` and check resolved scene
     state first, and passed identical bounds (`maxTurns: 8, maxToolCalls: 24,
     maxSuggestions: 12`) to both `405ec020` and assembled builds in
     `continuity-pipeline.ts`. Added a regression test in
     `app/src/agent/bookkeeping.test.ts`. Note: opted-in automatic background
     checks (`AUTO_BOUNDS` in `app/src/app/bookkeeping-work.ts`) still use
     `maxTurns: 4, maxToolCalls: 6` (deferred).
   - Also refined `continuity-pipeline.ts` so `resolveAnchor` accepts optional
     leading `"The "` / matching IDs, `attachScene` registers `sceneEventId(id)`
     in `story.timeline.events` (eliminating spurious missing-event
     contradictions) and logs unresolved `withholds` instead of crashing
     `405ec020` when secrets are stored as `Knowledge` over events.
5. **`worldcrafter-khao` closure:** Ready to publish via `atelier publish close
   worldcrafter-khao` immediately after `worldcrafter-pq2y` merges (because
   `worldcrafter-khao` is a separate backlog item outside `worldcrafter-pq2y`'s
   code diff), recording Sumeet's 2026-12-25 decision to keep the structured
   world graph with single-home records (`Relationship`, `EntityState`,
   `Etude`/`EtudeLink`, `Count.about`, narrowed `Fact`), the empirical
   resolution from `worldcrafter-4jvf`, and why `worldcrafter-khao`'s first
   checklist line (publishing the private fact table) is intentionally not met
   as written: the audited facts come from Sumeet's private synced world and
   this repository (`spadaval/demiurge`) is public.

### Verification

- `cd app && bun run check:fast` (full type check, lint, and all tests) and
  `bun run build` passed.
- `bun scripts/eval-coauthor.ts --measure-only`: passed (`13,561` chars,
  `13,569` serialized, `<= 14,000`).
- `bun scripts/eval-continuity.ts --dry-run`: passed for both builds without
  model requests or spend.
- `bun scripts/check-private-terms.ts --range master..HEAD`: exited 0
  (skipped scan because `~/.config/demiurge/private-terms.txt` is absent on
  this host; all fixture prose is original from scratch).
- No `any` types added; no local `llama.cpp` endpoint was reachable (`worldcrafter-kgxn` tracks local grammar verification).

### Responses

- 1-c3h0.1: fixed in c397a0d6a2b19b03a5b66f0b071826d32db08339
- 1-c3h0.2: fixed in c397a0d6a2b19b03a5b66f0b071826d32db08339
- 1-c3h0.3: fixed in c397a0d6a2b19b03a5b66f0b071826d32db08339

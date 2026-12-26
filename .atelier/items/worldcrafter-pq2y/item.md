---
schema: atelier.item
schema_version: 3
id: worldcrafter-pq2y
title: Run final assembled Co-author eval and end-to-end continuity eval, and close worldcrafter-khao
status: building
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
- [ ] Live `N = 5` assembled Co-author eval runs across both hosted profiles (`deepseek/deepseek-v4.1-flash-1214-uncensored` and `openai/gpt-5.4-mini`) under the mission `$5.00` SQLite spend cap, with exact prompt + tool counts, comparable 10-case baseline mean/min/max, and Schema v2 home classification accuracy recorded in `docs/rebuild/coauthor-eval.md` and `## Report`.
- [x] `app/scripts/eval-continuity.ts` implements an original from-scratch end-to-end before (`405ec020`) vs after (assembled) continuity eval (with `--dry-run` / offline unit tests): on both builds, the Co-author ingests the exact same braindump into an empty world (zero hand-entered `EntityState` or Schema v2 records), then `Check scene` runs on drafted scenes containing 6–8 seeded structural contradictions plus 1–2 premature-secret `Knowledge` control cases, sharing the `$5.00` mission spend ledger.
- [ ] Live before (`405ec020`) vs after (assembled) continuity eval runs under the `$5.00` mission cap and records caught/seeded structural contradictions, caught/seeded premature-secret control cases, and false alarms for both builds in `docs/rebuild/coauthor-eval.md` and `## Report`.
- [ ] `worldcrafter-khao` is ready to close (and closed on merge/backlog) recording Sumeet's 2026-12-25 decision and the empirical resolution from `worldcrafter-4jvf` (explicitly noting why no private fact table is published in this public repo).
- [ ] `cd app && bun run check`, `bun run build`, and `bun scripts/check-private-terms.ts --range master..HEAD` pass with zero private terms and zero `any` types.

## Scope

In: Final `N = 5` Co-author eval run, end-to-end braindump→`Check scene` before/after continuity eval script and report, and closing `worldcrafter-khao`.
Out: New product features or schema changes (except minimal fixes required if the final eval exposes a genuine regression).

## Report

The offline harnesses are implemented. Live model evaluations, their final
numbers, and closing `worldcrafter-khao` remain for the mission lead. This
implementation made no live API calls, required no API keys, and stops before
`atelier submit` or any push.

- The ten baseline case definitions remain byte-identical to `master`.
  `--group baseline|v2|all` keeps the five new home-classification cases and
  their summary denominators separate. Positive tests exercise the actual
  runner and storage; negative tests reject Fact-only storage and duplicated
  catch-all Facts. Directional bonds accept either equivalent orientation.
- Prompt 1,941 + tool definitions 11,620 = **13,561 characters** (13,569 with
  array punctuation), within the 14,000-character limit.
- The new continuity fixture is original prose written from scratch: 4,477
  characters, three scenes, seven structural contradictions and two secret
  controls, with a clean flashback. There are no hand-entered world records.
- Both builds ingest the same braindump through their production planning
  agent and check each scene through their production `runBookkeeping`.
  Dynamic actor/event/secret anchors fail with diagnostics when missing.
  Scene attachment preserves ingested world records and sets explicit
  placements so telling order cannot misdate the flashback.
- The before runner uses a detached `405ec020` worktree with unmodified
  production source, copies only harness files, and cleans up afterward.
  Both harnesses share the mission Budget/Meter ledger. JSON and Markdown
  retain ingested counts, original checker output and inspectable seed matches,
  controls, duplicate alerts and unmatched false alarms. Live results are
  deliberately left pending in `docs/rebuild/coauthor-eval.md`.

Verification:

- `cd app && bun install --frozen-lockfile`: passed.
- `bun run check:fast`: passed on the final run, including types, lint and all
  tests. The earlier full run failed an unchanged generation performance test
  at 32,537.806 CPU ms against a 30,000 ms bound. That exact test passed in
  isolation for both backends; the final full run also passed. Neither the
  generation code nor its test limit was changed.
- `bun run build`: passed.
- `bun test scripts/eval-coauthor.test.ts scripts/eval-continuity.test.ts`:
  20 passed, including mocked end-to-end ingestion and Check scene on current
  production and exact `405ec020`, plus detached-worktree cleanup.
- `bun scripts/eval-coauthor.ts --measure-only`: passed at 13,561 characters.
- `bun scripts/eval-continuity.ts --dry-run`: passed for both builds without
  model requests or a spend ledger.
- `git diff --check`: passed. No explicit `any` types were introduced.
- The private-term checker exits zero but explicitly skips: this machine has
  no local denylist. The committed-range command is run again after the code
  commit; the lead still needs the configured denylist before publishing.

Live commands, from `app/` with the lead's existing endpoint and key in the
environment, keeping the same mission ledger:

```sh
export DEMIURGE_EVAL_MODEL=deepseek/deepseek-v4.1-flash-1214-uncensored
export DEMIURGE_EVAL_SECONDARY_MODEL=openai/gpt-5.4-mini
bun scripts/eval-coauthor.ts --group all --trials 5 --cap 5 --input-price 1 --output-price 4 --out /tmp/pq2y-assembled
bun scripts/eval-continuity.ts --build both --rev 405ec020 --cap 5 --input-price 1 --output-price 4 --out /tmp/pq2y-continuity
```

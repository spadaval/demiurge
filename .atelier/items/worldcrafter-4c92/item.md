---
schema: atelier.item
schema_version: 3
id: worldcrafter-4c92
title: Add anonymized multi-era stress fixture and real-model co-author eval harness
status: open
mission: worldcrafter-4jvf
labels: []
priority: high
blocked_by: []
implementers: []
ready: null
trivial: null
caused_by: null
created_at: 2026-12-25T22:38:57.959Z
---

## Goal

Establish a realistic, public-safe multi-era stress-test fixture and a counted pass/fail Co-author eval harness *before* editing prompts, tool schemas, or story record kinds. This gives `worldcrafter-kv1y` and `worldcrafter-jpmc` an honest, non-mocked baseline on real models—explicitly including dating 40 events from a multi-era braindump via `write`—plus timed authoring-fluency baseline measurements on both target screens.

## Ready for review

- [ ] An anonymized multi-era world fixture lives in `app/src/test/` (or `app/scripts/fixtures/`) with 40+ events spanning backward and forward custom eras (e.g. `BF`/`AF`), 20+ actors/entities, memberships, drives, objects, and a ~10k-char braindump source text—containing **zero** names, places, or lore from any private world.
- [ ] A runnable eval script (e.g. `app/scripts/eval-coauthor.ts`) exercises the real Co-author `write` / `read` / `search` / `editProse` tools against configured real models (no mocked passes) and prints a counted pass/fail report covering: (a) dating 40 braindump events via `write` scored against the years in the text, (b) atomic multi-record creation with forward `kind:id` refs, (c) record-home classification accuracy, (d) prose edits, and (e) exact total prompt + tool schema character counts.
- [ ] Baseline eval results (on at least one fast hosted model and, if available locally, a local `llama.cpp` profile) and timed/step-counted authoring-fluency walkthrough baselines on 4K (`3840×2160`) and Z Fold (`875×915`) are recorded in the item report or `docs/rebuild/`.
- [ ] `cd app && bun run check` passes without requiring live API credentials during unit tests.

## Scope

In: Anonymized stress fixture, runnable real-model eval harness, baseline measurements, and fluency walkthrough rubric.
Out: Modifying the co-author's system prompt or `write` schema (`worldcrafter-kv1y`), changing story schema (`worldcrafter-1tm3`, `worldcrafter-jpmc`), or committing any private user world data.

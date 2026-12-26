---
schema: atelier.item
schema_version: 3
id: worldcrafter-4c92
title: Add anonymized multi-era stress fixture and real-model co-author eval harness
status: approved
mission: worldcrafter-4jvf
labels: []
priority: high
blocked_by: []
implementers:
- thread:delegated-task:command%3Amcp%3A8892f929-2bcd-48c9-831f-f222283badbb%3Adelegate-task%3Aimpl-worldcrafter-4c92-r1
- mcp:launch:f1e573ab7c00bb0f19e03b026201b27c2d3f51c1fc4b00e9bf67c03cd74a5bd8
ready: null
trivial: null
caused_by: null
created_at: 2026-12-25T22:38:57.959Z
---

## Goal

Build a **from-scratch** multi-era stress-test fixture (original setting, original characters, original plot—matching only the scale of a real multi-era world, NEVER derived from or renaming any private world), a repeatable `N = 5` real-model Co-author eval harness covering all record kinds including those `worldcrafter-kv1y` will tier on demand, and an out-of-repo privacy denylist check script before any prompt or schema edits land.

## Ready for review

- [x] A completely original, scratch-built multi-era world fixture lives in `app/src/test/` (or `app/scripts/fixtures/`) with 40+ events across backward and forward custom eras (e.g. `Before Tide` / `After Tide`), 20+ actors/entities, 15+ drives, memberships, objects, and a ~10k-char braindump source text—containing **zero** names, places, eras, or plot elements from any private world.
- [x] A runnable privacy-check script (`app/scripts/check-private-terms.ts`) reads an optional local denylist outside the repo (`~/.config/demiurge/private-terms.txt`, skipping cleanly when absent) and fails if staged/committed diffs match any listed term.
- [x] A runnable eval script (`app/scripts/eval-coauthor.ts`) exercises the real Co-author tools (`write`, `read`, `search`, `editProse`) with **no mocked passes**, reading credentials strictly from env vars (`DEMIURGE_EVAL_API_KEY`, `DEMIURGE_EVAL_BASE_URL`, `DEMIURGE_EVAL_MODEL`; optional `DEMIURGE_EVAL_LOCAL_URL` for `llama.cpp`; **never** reading from a D1/server export) under a `$5` mission spend cap.
- [x] The harness runs `N = 5` trials per case at `temperature: 0` (where supported) on named profiles (primary: Sumeet's co-author model `deepseek/deepseek-v4.1-flash-1214-uncensored`, plus a second fast hosted model; local `llama.cpp` if reachable), reporting mean pass rate, min/max spread, and exact prompt + tool schema character counts for: (a) dating 40 braindump events via `write` scored against the years in the text, (b) atomic multi-record creation with forward `kind:id` refs, (c) **every kind `worldcrafter-kv1y` will tier on demand** (`counts`, `versions`, `candidates`, `readerQuestions`, `deliberateGaps`, containers), and (d) prose edits.
- [x] Baseline `N = 5` numbers are recorded in the item report (or `docs/rebuild/`), and `cd app && bun run check` passes without requiring live API keys during unit tests.

## Scope

In: From-scratch multi-era fixture, `app/scripts/check-private-terms.ts`, runnable `N = 5` real-model eval harness, and recorded pre-change baseline numbers.
Out: Modifying prompts or `write-schema.ts` (`worldcrafter-kv1y`), changing story schema (`worldcrafter-1tm3`, `worldcrafter-jpmc`), headless Chrome timed walkthrough scripts (dropped per plan review), or deriving anything from a private world.

## Report

The pre-change planning prompt measures 9,731 characters. Seven serialized
tool definitions add 12,833, for 22,564 by the mission's measure. The array
brackets and commas bring the combined size to 22,572. The individual
definitions measure 558 for search, 483 for read, 8,753 for write, 1,390
for editProse, 430 for remove, 269 for check and 950 for run.

The original kiln district fixture has 9,980 characters of notes, 40 events
from 34 Before Molt through 20 After Molt, 18 actors, four entities, 16
drives, 16 memberships and five objects. Only the dating case starts empty.
Offline controls exercise the real runner and storage for all ten cases.
The CLI declines model-written JavaScript because it lacks the browser
sandbox. Scoring requires successful direct calls.

The local denylist was absent. Temporary lists exercised both clean and
matching paths, including a leak removed in a later commit. A budget below
the first reservation stopped the CLI with zero requests and zero spend.

### Live N = 5 Pre-Change Baseline (2026-12-25)

*Lead takeover note:* Mission lead took over `worldcrafter-4c92` solely to run the live `N = 5` baseline via environment variables (keeping credentials out of delegated child prompts, using the synced NanoGPT provider explicitly authorized by Sumeet on 2026-12-25), record the baseline results, and submit.

Command run from `app/` at commit `7269fc90` (`DEMIURGE_EVAL_BASE_URL=https://api.nano-gpt.com/api/v1`, `temperature: 0`, no local `llama.cpp` server configured):

`bun scripts/eval-coauthor.ts --trials 5 --cap 5 --input-price 1.5 --output-price 5 --out /tmp/coauthor-baseline-4c92`

Total mission spend: **`$0.30534` of `$5.00`** (`$0.28945` full 10-case N=5 run + `$0.01589` `atomic` N=5 rerun after `1-bps0.1` scorer fix).

- **Primary (`deepseek/deepseek-v4.1-flash-1214-uncensored`):** Mean **90.00%** (Min 90.00%, Max 90.00%).
  - `dating`: 5/5 (40/40 dates on all 5 trials)
  - `atomic`: 0/5 (rerun 0/5 with bare-ID-tolerant scorer; full refs 0/5) — **exact cause recorded from `writes`:** in all 5/5 trials, DeepSeek issued a single valid atomic `write` creating `actor:tosk`, `event:tally` (`who: actor:tosk`), and `drive:count` (`actor: actor:tosk`, `origins: [event:tally]`), and set `memberOf: [{ group: "actor:bench" }]`, omitting only `since: "event:tally"` on `memberOf`. Note for `worldcrafter-kv1y`: because `atomic` starts at 0/5 on this model, `knowledge` (5/5 on both models, also creating 4 interdependent records in one `write`) provides the live non-regression floor for atomic forward-ref writes, while `atomic` tracks whether schema compaction improves `memberOf.since` adoption.
  - `knowledge`: 5/5, `counts`: 5/5, `versions`: 5/5, `candidates`: 5/5, `readerQuestions`: 5/5, `deliberateGaps`: 5/5, `containers`: 5/5, `prose`: 5/5
- **Secondary (`openai/gpt-5.4-mini`):** Mean **84.00%** (Min 80.00%, Max 90.00%, using the post-`1-bps0.1` `atomic` rerun; `86.00%` on the initial run where trial 1 passed `atomic`).
  - `dating`: 5/5 (40/40 dates on all 5 trials)
  - `atomic`: 0/5 on rerun (1/5 on initial run; full refs 0/5) — **exact cause recorded from `writes`:** in all 5/5 rerun trials, `gpt-5.4-mini` issued a single valid atomic `write` for `actor:tosk`, `event:tally`, and `drive:count`, but omitted `memberOf` and placed `actor:bench` in `event.who` as a participant instead.
  - `knowledge`: 5/5, `counts`: 4/5, `versions`: 5/5, `candidates`: 5/5, `readerQuestions`: 3/5, `deliberateGaps`: 5/5, `containers`: 5/5, `prose`: 5/5

Full baseline table is also recorded in `docs/rebuild/coauthor-eval.md`.

### Responses

- 1-bps0.1: fixed in 4fc60ba7ed2f1c67570ef09acd7601fe39112d86

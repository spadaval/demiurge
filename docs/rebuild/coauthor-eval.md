# Measuring Co-author changes

Run these commands from `app/` after `bun install --frozen-lockfile`.
The first command checks the fixture and case setup offline. The second
sends the public fixture to the configured models and costs money.

```sh
bun scripts/eval-coauthor.ts --measure-only
bun scripts/eval-coauthor.ts --trials 5 --cap 5 --out /tmp/coauthor-baseline
```

`--dry-run` is another spelling of `--measure-only`. Either mode writes
`<path>.json` and `<path>.md` with `--out <path>`. A dry run has no scores.
For comparisons, keep the same profiles, trials and prices and use a fresh
output path for each revision.

## Separate baseline and Schema v2 suites

`--group baseline|v2|all` defaults to `all`. The ten baseline inputs,
scaffolds and scoring rules are unchanged from `worldcrafter-4c92` and
`worldcrafter-kv1y`. Every live profile has separate `summary.baseline` and
`summary.v2` sections in JSON and separate Markdown sections. An unselected
suite has no measurements, rather than a zero pass rate. `--cases` further
filters the selected group by comma-separated case names.

```sh
bun scripts/eval-coauthor.ts --group baseline --trials 5 --cap 5 --out /tmp/coauthor-comparable
bun scripts/eval-coauthor.ts --group v2 --trials 5 --cap 5 --out /tmp/coauthor-homes
```

The five new cases ask for natural story inputs to be filed as directional
`Relationship`, baseline and event-anchored `EntityState` (`heldBy`,
`location`, `status`), world-scope `Etude` with linked targets, three numeric
`Count` tracks with `about`, and `Drive` alongside a genuine secret `Fact`
with timed `Knowledge` and withheld/revealed scene links. Misfiling or
copying those inputs into catch-all Facts fails the classification check.
The secret case requires exactly its one proper Fact. These cases use their
own small scaffold and never enter the comparable baseline denominator.

## Live profiles

- Set `DEMIURGE_EVAL_API_KEY` in the environment for hosted runs.
  `DEMIURGE_EVAL_BASE_URL` defaults to `https://openrouter.ai/api/v1`.
  Supply the API root including its version, without `/chat/completions`.
  The hosted key goes to this address.
- `DEMIURGE_EVAL_MODEL` defaults to
  `deepseek/deepseek-v4.1-flash-1214-uncensored`. Set
  `DEMIURGE_EVAL_SECONDARY_MODEL` to the second fast model's ID for
  the two-model mission baseline. Omitting it runs only the primary hosted
  model. Both use the same endpoint.
- Set `DEMIURGE_EVAL_LOCAL_URL` to a llama.cpp API root such as
  `http://localhost:8080/v1` to include its loaded model. This profile
  uses no API key and assumes a free server. It can run alone.
- Each profile starts at temperature zero. An HTTP 400 or 422 naming
  temperature causes one request without it, and the profile keeps that
  setting for the rest of the run. The JSON records the setting per trial
  and the model names returned by the provider.

## Mission spend

The default and maximum `--cap` is $5 across runs under the same home
directory. Every worktree shares the dollar amounts in
`~/.local/state/demiurge/worldcrafter-4jvf.sqlite`. Keep the runs on one
machine. The ledger cannot see charges from other machines or other tools.

`--input-price 1 --output-price 4` sets the default ceilings in dollars per
million tokens. The harness sends these ceilings to OpenRouter. For a
different hosted endpoint, set both flags to upper bounds for its rates.
The guard is an estimate and relies on the provider honoring the rates
and output limit.

Before each hosted request, including follow-up calls, the harness reserves
one input token per UTF-8 byte of the request plus 1,024 for framing and
limits the reply to 8,192 tokens. It replaces the reservation with
`usage.cost` when supplied, otherwise with token usage at the selected
prices. Missing usage, lost responses and interruptions leave the full
reservation in place. A refused temperature setting releases its reservation.
If the next request cannot fit, the run stops. Provider failures and budget
stops leave incomplete results and a nonzero exit code. Only complete
profiles get summary statistics.

## What counts as a pass

Each trial starts a fresh in-memory planning session through the app's
agent runner. It uses the default system prompt and all seven production
tool definitions. The CLI has no browser sandbox, so it refuses to execute
JavaScript through `run` and tells the model to call the tools directly.
A pass requires a completed turn, successful direct calls and the expected
state in storage. The JSON lists failed calls even when the model recovers.

The dating trial starts empty. Each bracketed key in the kiln notes must
have a matching event ID and a whole-year position on the world clock.
Before Molt counts backward, the Molt is zero, and After Molt counts
forward. All 40 dates must match with no extra events. The report also
gives partial scores and the keys missed. Other trials start with the
populated world and one scene. They check an atomic write with mutual
references, a fact and who knows it, counts, attributed versions, candidate
answers, reader questions, deliberate gaps, book and chapter placement,
wiki filing and a paragraph edit that preserves its neighbors.

Each round runs every case once. Mean, minimum and maximum are over the
round pass rates for one profile. The mission's size metric adds the system
prompt length to the sum of the serialized tool definitions. The second
total includes the array brackets and commas. Both use JavaScript string
lengths and exclude the writer's message and world context.

## Check for private terms before publishing

Keep one literal term per line in `~/.config/demiurge/private-terms.txt`
outside the checkout. Blank lines are ignored. A missing file produces an
explicit skip. Use `--denylist <path>` to select another file.

```sh
bun scripts/check-private-terms.ts
bun scripts/check-private-terms.ts --staged
bun scripts/check-private-terms.ts --range origin/master..HEAD
```

The default checks staged and unstaged additions and untracked files
that Git does not ignore. The range checks each commit, including text
removed by a later commit. Matching is case insensitive. It reports file
and line numbers without printing the lines. A match exits nonzero.

## Recorded pre-change baseline (`worldcrafter-4c92`, 2026-12-25)

Measured on `https://api.nano-gpt.com/api/v1` (`N = 5`, `temperature: 0`, cumulative mission spend `$0.30534` of `$5.00` including the `$0.01589` `atomic` rerun after `1-bps0.1`; no local `llama.cpp` endpoint reachable):

- **Prompt + tool overhead:** `9,731` system prompt + `12,833` tool definitions = **`22,564` chars** (`22,572` including JSON array punctuation; `write` alone is `8,753`).
- **`deepseek/deepseek-v4.1-flash-1214-uncensored` (primary):** Mean **90.00%** (Min `90.00%`, Max `90.00%`, `$0.05723` full + `$0.00470` `atomic` rerun). Passes: `dating` 5/5 (40/40 dates × 5), `atomic` 0/5 (5/5 single-`write` payloads omitted `memberOf[].since`, setting only `memberOf: [{ group: "actor:bench" }]`), `knowledge` 5/5, `counts` 5/5, `versions` 5/5, `candidates` 5/5, `readerQuestions` 5/5, `deliberateGaps` 5/5, `containers` 5/5, `prose` 5/5.
- **`openai/gpt-5.4-mini` (secondary):** Mean **84.00%** with rerun (`86.00%` initial; Min `80.00%`, Max `90.00%`, `$0.23222` full + `$0.01119` `atomic` rerun). Passes: `dating` 5/5 (40/40 dates × 5), `atomic` 0/5 on rerun / 1/5 initial (5/5 rerun single-`write` payloads omitted `memberOf` and put `actor:bench` into `event.who`), `knowledge` 5/5, `counts` 4/5, `versions` 5/5, `candidates` 5/5, `readerQuestions` 3/5, `deliberateGaps` 5/5, `containers` 5/5, `prose` 5/5.
- **Note for `worldcrafter-kv1y`:** Because `atomic` is at `0/5` on the primary baseline due to omitted `memberOf.since`, use `knowledge` (`5/5` on both models, also creating 4 forward-referenced records in one `write`) alongside `atomic` to guard against atomic-write regressions while tracking whether schema compaction improves `memberOf.since`.

## Compact planning request (`worldcrafter-kv1y`, 2026-12-25)

The planning request costs **11,129 fewer characters per call (48.3%)**.
The comparison starts at `8d82b715` (after `worldcrafter-1tm3` added eras and parent events) on `https://api.nano-gpt.com/api/v1` (`N = 5`, `temperature: 0`, cumulative mission spend `$1.09465` of `$5.00`; no local `llama.cpp` endpoint reachable, follow-up filed as `worldcrafter-kgxn`).

| Characters | Pre-diet (`8d82b715`) | Post-diet (`worldcrafter-kv1y`) |
| --- | ---: | ---: |
| Default system prompt | 9,731 | 1,941 |
| Seven tool definitions | 13,308 | 9,969 |
| Of which `write` | 9,228 | 5,889 |
| Prompt plus definitions | 23,039 | **11,910** (-48.3%) |
| Serialized tool array shown in What is sent | 13,316 | 9,977 |
| Prompt plus serialized array | 23,047 | 11,918 |

| Hosted profile (`N = 5`, `temperature: 0`) | Pre-diet (`8d82b715`, 23,039 chars) | Post-diet (`worldcrafter-kv1y`, 11,910 chars) |
| --- | --- | --- |
| `deepseek/deepseek-v4.1-flash-1214-uncensored` | Mean **84.00%** (80%–90%; `atomic` 0/5, `readerQuestions` 2/5, others 5/5) | Mean **100.00%** (100%–100%; 5/5 on all 10 cases, 40/40 dates × 5, `atomic` full refs 5/5) |
| `openai/gpt-5.4-mini` | Mean **80.00%** (80%–80%; `atomic` 4/5, `knowledge` 0/5, `candidates` 1/5, others 5/5) | Mean **100.00%** (100%–100%; 5/5 on all 10 cases, 40/40 dates × 5, `atomic` full refs 5/5) |

The default omits the craft essay. Choose Story Sketch / Brainstorm in
Settings to include it. The single atomic `write` still accepts every kind.
Its compact field descriptions come from the same schemas as the parser.
Explicit hints on `memberOf` (`since`/`until`) and `openQuestions[].leftOpen`
(`reason only if never answered; omit while open` — added after the first
post-diet run caught `candidates` dropping to 0/5 without it) lifted both
models to 50/50 passes. Local `llama.cpp` grammar verification is tracked in
`worldcrafter-kgxn`.

## End-to-end continuity harness

```sh
bun scripts/eval-continuity.ts --dry-run --out /tmp/continuity-offline
bun scripts/eval-continuity.ts --build both --rev 405ec020 --cap 5 --input-price 1 --output-price 4 --out /tmp/continuity-live
```

`--build before|after|both` defaults to `both`; `--rev` defaults to
`405ec020`. Both harnesses use the same profile environment variables,
price ceilings, `Budget`/`Meter` and mission SQLite ledger. Live continuity
runs require `--out` so their audit is saved. A dry run requires no key,
makes no model requests, validates the fixture, and checks that the old
production imports load when `before` is selected.

The original 4,477-character braindump in
`app/scripts/fixtures/continuity-world.ts` spans two eras. Three scenes in
nonchronological telling order contain seven structural contradictions and
two premature-secret controls. A clean flashback and ordinary consistent
details let the reviewer inspect false alarms.

For each build and profile, `runContinuity` starts a fresh in-memory world
with zero story records and sends the exact same braindump and ingestion
instruction to that build's production planning agent. It offers the real
tools and refuses `run` script execution for Bun safety. No fixture function
inserts world-state records. The resulting world, counts by record kind,
completed ingestion trace and every HTTP request body and response are saved
without credentials or authorization headers.

The harness resolves created actor names and event labels rather than
assuming generated IDs. It resolves the two secret Facts by their distinctive
phrases. Missing, ambiguous or undated anchors stop the run with diagnostics;
the harness never fills in missing world records. It then attaches only
authored scene prose, actors, viewpoint, depicts and withheld links, using
each ingested event's world interval for the scene's position and an explicit
simultaneous placement so flashbacks do not inherit manuscript-order dates.
It attaches all three scenes in the same telling order before checking any scene.

`Check scene` uses the actual `runBookkeeping` flow with its production
bounds, prompts, query tools and discrepancy proposals. At `405ec020` it
inspects the bible through query tools; assembled code also supplies resolved
temporal scene evidence and explicit structural targets. No production
checker code is patched. The CLI uses nonstreaming transport so `Meter`
can settle provider usage on every response.

For the before build, the command creates a temporary detached Git worktree
at the resolved revision, copies only the harness helpers, and runs against
that worktree's original `app/src`. Matching lockfiles allow sharing the
installed `node_modules`; otherwise it installs that revision's frozen
lockfile with scripts disabled. The worktree and temporary reports are
removed in `finally`, including on ordinary failures. The durable parent
report includes before and after runs; `<path>.before.json` and
`<path>.before.md` also retain the before runner's output.

The `<path>.json` and `<path>.md` reports contain verbatim `Check scene`
results, exact anchors, and per-scene match decisions. The deterministic
rubric is published with the fixture: each seed requires all its keyword
groups in a staged discrepancy's description. Matches count unique seeded
issues, so duplicate alerts do not inflate recall. Only discrepancy
proposals count; summary suggestions, inferred facts, evidence quotations
and the final note do not. Unmatched discrepancy proposals are reported as
false alarms, with their text retained for inspection. This lexical score
can miss paraphrases or flag an unseeded real problem; inspect the audit and
report any manual interpretation separately, without changing the rubric
between builds. The JSON records both incomplete runs and missing checks;
an ingestion or checking failure exits nonzero.

Offline tests run the complete mocked-LLM pipeline on current production
code and the exact `405ec020` code, verify initially empty storage, exercise
script refusal and dynamic anchors, and check detections, controls,
duplicates, misses and false alarms. They do not measure real-model recall.

## Assembled Schema v2 results (`worldcrafter-pq2y`)

Offline measurement: 1,941 prompt characters + 11,620 tool-definition
characters = **13,561**; serialized array total **13,569**. This meets the
14,000-character target.

Live `N = 5` results remain for the mission lead to record. Use both
`deepseek/deepseek-v4.1-flash-1214-uncensored` and `openai/gpt-5.4-mini` and
run `--group all`. Record mean/min/max and per-case passes for the ten
comparable baseline cases separately from the five Schema v2 cases, along
with actual model IDs, sampler, artifact paths and cumulative mission spend.

## Before/after continuity results (`worldcrafter-pq2y`)

Live results remain for the mission lead to record. For each profile and
build, record structural caught/7, premature-secret controls caught/2,
unmatched false alarms, ingestion counts, completeness, artifact paths and
mission spend. Inspect unmatched proposals against the original world and
clean details. Do not present mocked test detections as empirical results.

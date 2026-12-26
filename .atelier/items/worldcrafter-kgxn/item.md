---
schema: atelier.item
schema_version: 3
id: worldcrafter-kgxn
title: Verify compact write schema against local llama.cpp grammar
status: open
mission: null
labels: []
priority: low
blocked_by: []
implementers: []
ready: null
trivial: null
caused_by: null
created_at: 2026-12-26T02:19:56.622Z
---

## Goal

Follow-up filed by `worldcrafter-kv1y` (mission `worldcrafter-4jvf`): no local `llama.cpp` server (`DEMIURGE_EVAL_LOCAL_URL`) was reachable during `worldcrafter-kv1y`, so per `mission.md` Authority only the hosted-validated compact `write` schema shipped. Measure the compact `write` schema against a reachable `llama.cpp` endpoint and add an automatic grammar fallback only if local trials prove it is needed.

## Ready for review

- [ ] Run `app/scripts/eval-coauthor.ts --trials 5` against a reachable `DEMIURGE_EVAL_LOCAL_URL` (`llama.cpp`) endpoint and record the measured results in `docs/rebuild/coauthor-eval.md`.
- [ ] If local `llama.cpp` grammar constraints fail or regress on the compact `write` schema, add a targeted fallback for `llamacpp` profiles and re-verify `N = 5` local pass rates; otherwise document that the hosted compact encoding passes natively.
- [ ] `cd app && bun run check` and `cd app && bun run build` pass.

## Scope

In: Local `llama.cpp` `eval-coauthor.ts` measurement, conditional `llamacpp` schema fallback if measured to be needed, tests, and `docs/rebuild/coauthor-eval.md` update.
Out: Hosted prompt/tool schema changes or unmeasured fallback code.

---
schema: atelier.item
schema_version: 3
id: worldcrafter-w572
title: Give each sampler its own field in Settings
status: in_review
mission: worldcrafter-3z9j
labels: []
priority: medium
blocked_by: []
implementers:
- dfb4ff46-665c-48b4-90b6-a58dcbe4805c
ready: null
trivial: null
caused_by: null
created_at: 2026-12-23T05:50:39.696Z
---

## Goal

A writer can tune how a model picks words without knowing the server's parameter names or writing JSON. Until now only temperature had a field. The mission promised direct control of samplers, and no item covered it.

## Ready for review

- [x] Every role has fields for Top P, Top K, Min P and Repetition penalty beside Temperature. A llama.cpp provider adds XTC (probability, threshold) and DRY (multiplier, base, allowed length, range).
- [x] The repetition penalty is sent as `repeat_penalty` to llama.cpp and `repetition_penalty` to the others.
- [x] An empty field sends nothing. A value outside the range isn't saved and the message names the field and range.
- [x] The JSON box still takes everything else. It refuses a key that has a field for that kind of server, and names the field.
- [x] A value saved earlier through the JSON box shows up in its field. One outside the field's range is kept as it was and does not stop other fields from saving.
- [x] The saved sampler is still one flat object, so the next-turn slip, Talk and old settings read it unchanged. Limits such as `max_tokens` are still refused.
- [x] Fields fit two to a row at 320, 390 and 1500 pixels. `DESIGN.md` and `README.md` describe them. Type check, lint, tests and build pass.

## Scope

In: the role form in Settings. Out: the request editor's sampler JSON, the order samplers run in, and saved presets. Built on `worldcrafter-a9ro`, whose save-as-you-type it follows; reverting this one leaves that one whole.

## Report

- **Names and ranges** come from the llama.cpp server README, OpenRouter's parameter page and NanoGPT's API page, read on 2026-12-23. llama.cpp also reads `repetition_penalty` as an alias, so a saved one moves into the field and is stored as `repeat_penalty` at the next change.
- **Other servers** get no XTC or DRY fields, because most refuse or ignore them. The JSON box still sends them.
- **One bad sampler holds up no other field**, as Settings does for the rest of a role: each sampler has its own draft key, with a test.
- **DRY sequence breakers** stay in JSON, because they are a list and not a number.
- **Checked in Chrome** at 320, 390 and 1500 pixels with a llama.cpp provider. No model was called.
- **Checks:** 4,697 tests pass, run in four parts. The machine was busy: `offline-worker.test.ts` failed once because `/tmp` was out of quota (`EDQUOT`), and passes alone.

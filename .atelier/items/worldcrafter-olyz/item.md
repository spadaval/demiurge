---
schema: atelier.item
schema_version: 3
id: worldcrafter-olyz
title: "Stop cutting AI writing off: remove the output token limit"
status: approved
mission: null
labels: []
priority: medium
blocked_by: []
implementers:
- dfb4ff46-665c-48b4-90b6-a58dcbe4805c
ready: null
trivial: null
caused_by: null
created_at: 2026-12-23T03:34:11.581Z
---

## Goal

Every new profile sent `max_tokens: 400`, about 300 words, so scenes stopped mid-sentence until the writer found "Max output tokens" in Settings. Sumeet asked for the limit to go entirely. A model now writes until it ends its own text, its server stops it, or the writer presses Stop.

## Ready for review

- [x] No request that writes text for the app sends `max_tokens`: documents, story trees, Talk, the story agent and bookkeeping.
- [x] A limit saved earlier, in a profile, a Talk session or a passage's stored request, is dropped when it is read or sent again. Nobody has to edit settings.
- [x] Settings has no "Max output tokens" field, and typing `max_tokens` into Sampler JSON is refused with the reason.
- [x] Fitting the input to a model's context size still leaves room for a reply (`replyRoom`: a quarter of the window, at most 4,096 tokens), and that number is never sent.
- [x] Story trees still say when a reply was cut off, without pointing to a setting that is gone.
- [x] The type check, Biome and the whole test suite pass.

## Scope

In: the default, the setting, saved limits, the app's requests, and the local subscriptions helper's fallback of 1,024.

Left on purpose: Test connection sends `max_tokens: 16`, because it only asks for "OK" and throws the answer away. A raw request the writer edits by hand is not rewritten.

Out: any change to the story tree page.

## Report

The 400 was `DEFAULT_SAMPLER` in `app/src/generate/profile.ts`, with a second fallback in `app/src/llm/client.ts` whenever a context size was set. Both are gone, as are the agent's 2,000 and bookkeeping's 1,000 and 1,200.

What a limit used to hide: a model that never stops now runs until its server's own limit or Stop. Some servers apply their own default when a request names none; I found nothing saying what Featherless does.

I also fixed a test that broke others. `anchored-talk.app.test.tsx` assigned `window.innerWidth`, after which `setViewport` no longer worked, so "Discussions keeps mixed lists ... at 860px" failed on `master` too when both files ran in the same process in that order.

### Responses

- 1-ex9p.1: fixed in 0953d4cbbfbe7d5ba4de2328728dcd0b36d0ddbd

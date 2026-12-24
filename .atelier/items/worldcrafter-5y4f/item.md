---
schema: atelier.item
schema_version: 3
id: worldcrafter-5y4f
title: Let Process recover from a model's mistake and read the world before proposing
status: in_review
mission: null
labels: []
priority: high
blocked_by: []
implementers:
- thread:delegated-task:command%3Amcp%3Abdade9d8-51f7-480c-b541-a7186ea5fead%3Adelegate-task%3Aa8a3a769-bcd1-4914-bcce-04f63f390d31
ready: null
trivial: null
caused_by: null
created_at: 2026-12-24T04:19:50.261Z
---

## Goal

Scratchpad Process should end in story changes to look over nearly every time. Today one mistake in one tool call ends the run. Sumeet, 2026-12-23: "the scratchpad processing just doesn't work", after a run died on `addFact` with `about: ["actor-helios", ...]`, where a ref is written `actor:helios`. The staging loop (`app/src/agent/proposals.ts`, `stage`) stops at the first call whose arguments don't parse and never tells the model, so the model can't correct what the error message already explains. Process also can't see the world: it is offered only creation tools (`PROCESS_TOOLS` in `app/src/app/scratchpad-process.ts`), so on a world that has records it makes a second Helios, or fails on an ID that is taken, and it can't link an idea to a record that exists.

## Ready for review

- [x] A tool call the story tools refuse comes back to the model as that call's result, with the reason, and the run goes on. This covers arguments that don't parse, a ref to a record that neither exists nor is created earlier in the run, and an ID that is taken. The model hears it at that call, not at the end of the run.
- [x] A refused call is no part of the proposal. A run that ends with every remaining call valid is a pending review, as now.
- [x] A saved run that held refused calls still loads and still equals its fresh simulation (`readProposal`). Proposals saved before this change still load.
- [x] A run fails only when the provider fails, it is stopped, or the step limit is reached. A model that keeps repeating a mistake reaches the limit and fails with a reason a writer can read.
- [x] Process can read the world: the model can find the people, places, things, facts and events that exist, and its changes can refer to them. The system prompt says to look before creating, to write refs as `kind:id` with an example, and to reuse what exists.
- [x] Process can also propose changes to existing records with the update tools the proposal contract already allows (`PROPOSAL_MUTATIONS`).
- [x] The Scratchpad itself still reaches a model only as the text the writer chose. What the confirmation shows as sent stays exact, including that world records can now be read.
- [x] Tests cover: the run from the report (a dash-written ref, then the corrected call) ending pending; a ref to a missing record; a taken ID; a run that never corrects itself; reload of a saved run with refused calls.
- [x] `bun run check` passes.

## Scope

- `app/src/agent/proposals.ts`, `app/src/agent/proposal-plan.ts`, `app/src/app/scratchpad-process.ts`, their tests, and `docs/rebuild/` where it describes staging.
- Not the review's layout or wording, and not where Process shows on the Scratchpad: a second item redesigns those. Leave `story-review.tsx` and `scratchpad-process-ui.tsx` alone except where a type forces a change.
- Not accepting part of a set.

## Report

A Process run no longer ends at the model's first mistake, and the model can look at the world before it proposes. In the test of the reported run, the model finds the Helios the world has, writes `actor-helios`, reads why that was refused, corrects it, and the run ends in a pending review.

How it works now:

- Each change is planned as the last of the set so far, at the call that makes it. A refused one gets `{ ok: false, tool, error }` as its result and never enters `calls`, so the queued calls always plan. The same goes for refused queries and for tools that aren't offered.
- Process offers `list`, `show`, `backlinks`, `wiki` and every command in `PROPOSAL_MUTATIONS`. None of the four sends scene or article text; a test with private text in the pad, an article and a scene checks that none of it is sent.
- Process has 20 steps instead of 12, because looking first and correcting take steps.

What a reviewer should know:

- **Links forward are refused in new runs.** The item says a ref must exist or be created earlier in the run, so a fact about a person created two calls later is refused and has to be sent again. The old rules allowed it.
- **New proposals are version 2.** Loading compares the saved request with the staging instructions, so changing those under version 1 would have made every waiting review unreadable. Version 1 records keep their own rules. `fixtures/proposals-v1.json` was written by the code before this change and holds a pending, an applied and a failed one, two of them with forward links. A device still on an older build shows a version 2 review as unsupported.
- **Only the first request is saved whole.** Every request repeats the conversation. With the world's lists in it, a 19-step run on 400 records passed the record limit and failed. It now saves 335 KB, and 638 KB on 1,000 records. The reader rebuilds the rest.
- **A saved refusal is not decided again on load**, only checked for its shape. It can put nothing in the set, and deciding it again would break saved reviews whenever a rule changes.
- **Two provider quirks would still have ended runs**, so staging now uses the live runner's `conversationCalls`. A provider that sends no call IDs repeats `call_0` in every response, which was a failure. Some servers refuse a conversation holding broken JSON, so it goes back as `{}`.
- **Two other limits still end a run:** 256 tool calls, and the record size limit. Both give a readable reason.
- **`scratchpad-process-ui.tsx` changed in two sentences**, though Scope says to leave it unless a type forces it. "This text alone goes to" would have been false once the model can read the world.

Planning at every call costs about 12 to 19 ms on a world of 1,000 records, after `effects` stopped sorting the keys of unchanged records.

Not checked: a run against a real model. All runs in the tests are simulated.

Checks: `bun run check:fast`, which runs the three parts of `bun run check` side by side, passes. Two earlier runs failed while other threads loaded the machine (load average about 25). The second failed on one CPU-time limit in `generate.test.ts`, which this change doesn't touch and which passes alone in 4.5 s; `worldcrafter-1fvh` tracks that. The first run's failure was lost from the output I kept.

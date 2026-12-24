---
schema: atelier.item
schema_version: 3
id: worldcrafter-p3ud
title: Carry on a discussion on a device that didn't start it
status: changes_requested
mission: worldcrafter-ezlm
labels: []
priority: medium
blocked_by: []
implementers:
- thread:delegated-task:command%3Amcp%3A31ef2ea2-690a-4e2c-840c-9612726d3da6%3Adelegate-task%3A47b51efa-36af-41da-81e3-624a60708802
ready: null
trivial: null
caused_by: null
created_at: 2026-12-24T17:44:51.457Z
---

## Goal

A discussion started on one synced device can be carried on from another. Today a reply there fails with `no_session`, because the agent session stays on the device that made it.

## Done when

- [x] A reply on a device that didn't start the discussion starts a new session there (decision 10), and the model is sent what was said before.
- [x] When both devices reply while apart, every message of both is on both after they sync.
- [x] A test over the sync code fails with `no_session` before the fix and passes after it.
- [x] `cd app && bun run check` passes.

## Scope

In: `app/src/talk/`. Out: sending sessions or requests to the server (worldcrafter-qzzq).

## Report

A discussion can now be carried on from any synced device. A reply where the agent session is missing starts a new one from the topic's own messages. That path existed, but only for a discussion both devices had replied in (`rejoin` in `app/src/talk/talk.ts`). A question left unanswered on one device can be answered on the other the same way.

The next-turn preview, and "What was said before" in a Scratchpad discussion, now show the messages such a reply sends. Both would have shown nothing.

Tests: four in `app/src/talk/combined.test.ts`, through the sync client and the Worker's code. All four fail without the fix, two of them on `no_session`. `check:sync` passes too, but has no discussion in it.

Known limits:

- The new session has what was said, not the older session's tool results (decision 10).
- A prompt, model or sampler edited for one discussion stays on the device it was edited on. The other device starts from its own profile's. A question waiting for its answer keeps its edits.
- Each time the discussion changes device, the next reply starts another session.
- If both devices answer the same waiting question, an answer that comes in after the other device's has synced is not added to the discussion. It stays in its session on that device.
- What the model was told for an older turn can still only be opened on the device that ran it (worldcrafter-qzzq).

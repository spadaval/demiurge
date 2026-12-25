---
schema: atelier.item
schema_version: 3
id: worldcrafter-zzoo
title: Let a discussion go on after one tool call fills most of the model's window
status: open
mission: null
labels: []
priority: medium
blocked_by: []
implementers: []
ready: null
trivial: null
caused_by: null
created_at: 2026-12-25T05:06:24.085Z
---

## Goal

A discussion never gets stuck. Today, if one tool call takes up most of the model's window, the turn stops with "This request needs about 53306 tokens", because the newest call is never summed up. Try again and every new message then fail the same way until the writer picks a model with a larger window. Seen in worldcrafter-2tw1 with a call of 72,000 characters in a window of 32,000 tokens. The larger the window, the rarer it is: at 200,000 tokens it takes a call of several hundred thousand characters.

## Ready for review

- [ ] After such a call, Try again and a new message both get an answer from the same model. The model is told that the call's text was cut, and can read it again from the world.
- [ ] What the discussion shows and stores of the call is still whole.
- [ ] A test does it with a call larger than the window, and one with several that are larger together.
- [ ] `cd app && bun run check` passes.

## Scope

In: what is sent to the model. Out: windows under about 20,000 tokens, where the prompt and the tools leave almost no room.

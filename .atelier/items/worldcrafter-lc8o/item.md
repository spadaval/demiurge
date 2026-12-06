---
schema: atelier.item
schema_version: 3
id: worldcrafter-lc8o
title: 'Demo: Kesh''s discovery note offers to add an article he already has'
status: open
mission: null
labels: []
priority: medium
blocked_by: []
implementers: []
ready: null
trivial: null
caused_by: null
created_at: 2026-12-06T20:00:22.876921979Z
---

## Goal

The `?demo` seed files Kesh's actor record under People, so he has a Wiki article. The demo's discovery note at `app/src/demo/ninefold.ts:324-337` still says he has none and offers "Add as a person", and the speaker fixture near line 237 keeps `entryId: null` for him. A writer trying the demo is offered an article that already exists. Review finding `1-0lnp.3` on `worldcrafter-q2z9` raised this and was deferred.

## Done when

- [ ] The demo's discovery note is about a person the seed gives no article, or it says what is true of Kesh (an article with no prose yet), and its action matches.
- [ ] Kesh's speaker fixture points at his record, so no surface labels him as absent from the world.
- [ ] `app/src/demo/ninefold.test.ts` checks that every "add an article" suggestion in the seed names someone with no article.
- [ ] `cd app && bun run check` passes.

## Scope

`app/src/demo/ninefold.ts` and its test. No change to how suggestions or speakers work in real worlds.

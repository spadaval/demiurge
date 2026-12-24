---
schema: atelier.item
schema_version: 3
id: worldcrafter-iy3j
title: Give everything that floated over the page a place of its own
status: in_review
mission: null
labels: []
priority: medium
blocked_by: []
implementers:
- 905adc02-8d96-421b-845f-771f42259f38
ready: null
trivial: null
caused_by: null
created_at: 2026-12-24T08:12:49.338Z
---

## Goal

Sumeet asked on 2026-12-24 for "no more random cards that barge directly into the page - everything should be in sidebars or modal or designed somehow". This is the second of three items of that redesign pass: whatever floated over a page gets one designed place.

## Ready for review

- [x] A request to a model opens in the side column in a scene, an article and a discussion alike, and moves nothing. A discussion no longer shifts sideways or gets a sideways scrollbar. Under 1060px it is a sheet at the bottom.
- [x] Closing a request gives focus back to the text, or to the button that opened it.
- [x] Adding or editing a provider is a page inside Settings, not a dialog over a dialog. Escape goes back one step. Neither Escape, the back arrow nor closing Settings drops what was typed: each says to save or cancel.
- [x] Every toast stands at the middle of the page's foot and none covers the sidebar beside the page: moves and removals, a removed beat, a story tree's deletion, an edit on a World page.
- [x] A failure on a story tree page is plain text under the page, not a filled card. "What was sent" is offered only where a model was asked.
- [x] In Versions, naming or restoring a moment is asked right under the moment's buttons, and opening the dialog doesn't put focus on Refresh.
- [x] Tests, all shots at 1440px and 390px, and the browser trials pass.

## Scope

Where these things appear. What a request holds, what a provider saves and what a version does are unchanged.

## Report

Requests, provider settings and messages each have one place now, and none of them is a card floating over the writing.

Limits: on a phone the Context sheet covers the composer it belongs to. Its edits are kept when it closes, and the button then says "Context · edited". The agent's mark on a paragraph still opens a small popover under that paragraph, because it is asked for by a click and closes with the next one.

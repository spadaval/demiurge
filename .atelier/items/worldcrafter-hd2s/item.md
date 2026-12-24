---
schema: atelier.item
schema_version: 3
id: worldcrafter-hd2s
title: Put every action on a text right under it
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
created_at: 2026-12-24T07:55:49.977Z
---

## Goal

Sumeet asked on 2026-12-24 for a redesign pass in which every action is where the writer expects it: "An edit icon shows up just below a passage, not above or to the right." What can be done with a text stands right under it, everywhere. This is the first of three items of that pass.

## Ready for review

- [x] At the caret, the row (Generate next, Write, Prompt) is under the paragraph at its left edge, or after the next speaker's cue where that shares the gap.
- [x] The selection's toolbar is under the selected words, from the start of their last line. It goes above only where the page ends.
- [x] AI text has its actions in a foot under the words, Accept first. Accepting leaves the words where they are. AI text beside a beat, which showed no actions, shows them in the gap under it at the caret or the pointer.
- [x] A story tree page's tools are under its text and stay in sight while it runs off the page. Moving between versions keeps the focus.
- [x] A discussion turn's Request and Stop are under its text.
- [x] The prose doesn't move (`still` shots), nothing scrolls sideways at 1440px or 390px, and the story tree, regenerate, undo, first prose and history trials pass.
- [x] `DESIGN.md` states the rule.

## Scope

Where actions stand. What the actions do is unchanged, but for one thing: an idea in a story tree no longer has an Edit button, because "Or type this page yourself…" is on the same page.

## Report

Every text's actions now stand right under it. Nothing about what they do changed.

Limits: the row at the caret is hidden while the caret is in a beat's AI text, because that text's own actions take the gap. Ctrl or ⌘+Enter still generates there.

`bun run shots` has a new shot, `scene-ai-caret`.

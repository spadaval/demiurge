---
schema: atelier.item
schema_version: 3
id: worldcrafter-7o4n
title: Decide which overlapping pages and buttons to fold together
status: done
mission: null
labels:
- decision
- needs-human
priority: medium
blocked_by: []
implementers: []
ready: null
trivial: null
caused_by: null
created_at: 2026-12-24T09:04:13.961Z
---

## Goal

The redesign pass of 2026-12-24 left four things that stay confusing however they are styled, because two places do one job. Sumeet asked for such features to be marked. Each needs a yes or no before anyone builds it.

1. **Scene details.** A scene has its writing page and a second page, Scene details, reached from "⋯". It shows much of what the scene's Links panel shows. Proposed: move what only it has (summary, story time, viewpoint, gaps) into the side column of the writing page, and remove the page.
2. **An article's Links panel** covers the article's facts and repeats its "In the manuscript" list. Proposed: show in the article's own column what only Links has (names mentioned in the text, citations), and drop the panel from articles.
3. **Redraft and Regenerate.** A beat's Redraft and the Regenerate under the text it drafted do nearly the same thing, side by side. Proposed: keep Regenerate under the text, and offer Draft on a beat only while it has no text.
4. **"Storage isn't guaranteed"** stays at the foot of every page for as long as the browser hasn't granted lasting storage, and can't be put away. Proposed: let it be put away, and say it again in Settings under World file.

## Ready for review

- [ ] Each of the four has an answer, written in this item's Report, and an item for each yes.

## Scope

The decisions alone. Building them is work of its own.

## Report

Sumeet said yes to all four, and all four are merged: a scene's details are in its side column and the Scene details page is gone (worldcrafter-8wlv); an article shows its mentions and citations on its page and has no Links panel (worldcrafter-akol); a beat offers Draft only while it has no text, and Regenerate after that (worldcrafter-jgew); the storage notice can be dismissed and is repeated in Settings (worldcrafter-ciw4).

---
schema: atelier.item
schema_version: 3
id: worldcrafter-rmce
title: Wire Wikipedia-style per-page Talk backstage and quiet World Talk / attention queue
status: building
mission: worldcrafter-ejbb
labels:
- ui
- talk
priority: high
blocked_by:
- worldcrafter-oo8z
- worldcrafter-of0g
- worldcrafter-v21q
implementers:
- thread:delegated-task:command%3Amcp%3Aeae8fa7f-1645-4a6b-9aee-0a7f334d7bc8%3Adelegate-task%3Add2eca7a-7d0c-4e9e-810f-97d33cc2b4eb
ready: null
trivial: null
caused_by: null
created_at: 2026-12-06T06:47:21.698663956Z
---

## Goal

Restore the Wikipedia Talk-page "backstage" mental model: give every Scene and Wiki Article a prominent **`Talk`** header action (showing open topic count) that opens or splits its Talk page right beside the page, offer **`Talk about selection`** when prose is selected, remove the ambient `"Nothing in the world inbox"` line from the sidebar footer (showing an attention indicator only when count > 0), and keep World Talk (*Village Pump*) and the cross-story open-topics index quietly accessible.

Owed to the Outcome: Talk feels like the backstage of any page rather than a peer folder, and zero-count inbox noise disappears. Detailed checklist to be refined by the mission lead once `worldcrafter-of0g` lands.

## Done when

- [ ] Every Scene and Wiki Article header displays a clear `Talk` backstage action (with open topic count) that opens or split-opens its scoped Talk page beside the page; text selection offers `Talk about selection`.
- [ ] World Talk, the open-topics index and the World inbox open as sheets in any pane, as `DESIGN.md` (Talk) specifies, and an empty one says so inside the sheet in one sentence.
- [ ] `cd app && bun run check` passes.

## Lead notes

- The sidebar foot moved to `worldcrafter-vv7s` on 2026-12-06: the "World Talk" and "Open topics" rows, the attention count, and removing "Nothing in the world inbox". Do not change `app/src/app/rail.tsx` here; the two items run side by side.
- Do not push to origin and do not deploy. After `atelier merge`, leave `master` unpushed: skip the `git push origin master` that `AGENTS.md` describes. The mission's Authority withholds pushes until Sumeet gives a go-ahead.
- `worldcrafter-of0g` landed split panes with "Split right" but no "Open to the side". Build that as one command in `app/src/workspace/tabs.ts`, by the rule in `DESIGN.md` (Sheets, "Following references"): the pane to the right; from the rightmost pane, the pane to the left; with one pane, split first if two fit; otherwise the same pane. The `Talk` action uses it, and so do `⌘`/`Ctrl`-click and the "Open to the side" context-menu entry on a reference.
- The same document open in two panes is editable in one and read-only in the other (`worldcrafter-of0g`'s Report). A Talk page beside its scene is a different sheet, so this does not limit it.

## Scope

In: `app/src/app/anchored-talk.tsx`, `app/src/app/topics.tsx`, `app/src/app/pages.tsx`, `app/src/workspace/tabs.ts`, `app/src/app/styles.css`, and tests. Out: agent tool to raise a topic (`worldcrafter-8jrq`) and "Record as fact" proposals (`worldcrafter-gobh`).

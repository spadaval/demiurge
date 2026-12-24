---
schema: atelier.item
schema_version: 3
id: worldcrafter-xbn5
title: Make each page say plainly what it holds and what can be done there
status: approved
mission: null
labels: []
priority: medium
blocked_by: []
implementers:
- 905adc02-8d96-421b-845f-771f42259f38
ready: null
trivial: null
caused_by: null
created_at: 2026-12-24T08:27:02.137Z
---

## Goal

Sumeet asked on 2026-12-24 for "a general redesign pass over this app": as intuitive and simple as possible, actions where one expects them, and attention to type and colour. This is the last of three items of that pass. It goes page by page: what a page holds is readable at a glance, and what can be done there is named where it happens.

## Ready for review

- [x] The interface's text is one pixel larger at every size below titles (13, 14, 15 and 17px), and the writing's own size is unchanged. Nothing is cut off or covered at 1440, 860 or 390px, and 320px is no worse than `master` (see the Report).
- [x] Discussions is a named row with the other planning pages, in both halves of the sidebar, instead of an unlabelled icon at the foot.
- [x] History is one labelled button in a document and in the Scratchpad. It asks which: the whole text, or the paragraph at the caret, which can't be chosen with no caret.
- [x] A document's History opens on its newest change where the list and the text are side by side. On a narrow page the list still comes first.
- [x] The last row of a book, chapter or folder names what it adds. In a chapter, where only a scene can be added, one press adds it.
- [x] Counts carry their unit ("28 words"), and an open question no longer says "open" on a page of open questions.
- [x] Escape closes a discussion's request right after it opens (the deferred finding of `worldcrafter-iy3j`).
- [x] `check:story-trees` looks at the tools under a page's text on wide pages too (the deferred finding of `worldcrafter-hd2s`).
- [x] Tests, all shots at 1440px and 390px, and the browser trials pass.

## Scope

Labels, sizes, places and defaults on existing pages. No feature is added or removed, and nothing stored changes.

## Report

Each page now names what can be done on it. Discussions, History and "New scene" used to be an icon, two icons and a bare "+", and are now words where the writer is looking.

Three smaller changes show as well. Timeline, Cast, Open questions and Contradictions are a narrower column (640px, was 960px), a beat's text is a step brighter, and the arrow that opens a role in Settings is on the left of its row.

Three things stay confusing, because putting them right would change what the feature is, not how it looks. None of them is touched here:

- A scene has a page of its own, Scene details, that shows much of what its Links panel shows.
- An article's Links panel covers its facts and repeats its "In the manuscript" list.
- A beat's Redraft and the Regenerate under the text it drafted do nearly the same thing.

Checked at 320px as well, which the project doesn't ask for. 20 of the 148 shots fail there, and all 20 fail on `master` too, which fails 22. In 18 of them the prose moves as a panel or the Scratchpad's notices open. The likely cause is the shot script, which scrolls to a button before it presses it, but that isn't confirmed. The other two look for a story tree's Delete button, which is in the "⋯" menu at that width.

### Responses

- 1-oirf.1: fixed in 646729a2f7191e0be73279d9dad5d9cd0c03de80
- 1-oirf.2: fixed in 646729a2f7191e0be73279d9dad5d9cd0c03de80

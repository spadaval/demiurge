---
schema: atelier.item
schema_version: 3
id: worldcrafter-2gyr
title: "Redesign the app: one page at a time, beats in the margin, quieter controls"
status: changes_requested
mission: null
labels: []
priority: medium
blocked_by: []
implementers:
- 665bfe62-a191-48a8-8882-ac5db44dfd96
ready: null
trivial: null
caused_by: null
created_at: 2026-12-23T18:48:47.946Z
---

## Goal

Sumeet found the app amateur: muddy greens, heavy buttons and boxes, tools in an odd strip beside the title, beats and alternatives hidden in a panel, and a sidebar that mixed everything together. After two rounds of audits and a mockup Sumeet approved, asked for that layout in the app and for the branch to be merged.

## Ready for review

- [x] A scene's beats stand in the left margin level with their text, and focusing one does not move the prose at 1440x900 (`bun run shots`, the `still` shots).
- [x] A beat can be written, drafted, redrafted, stepped between drafts, moved with its text and removed, with Undo, and a failed or stopped draft leaves the text as it was.
- [x] What earlier builds stored as beats and alternatives still opens, and every alternative can be read and put back under Earlier versions. No storage format changed.
- [x] The app shows one page at a time, and a layout saved with split panes keeps all its tabs in one strip.
- [x] The sidebar shows Manuscript or World, and opening a page shows the half it is in.
- [x] Whether the text is saved, its length, Check scene, Links and History are in a bar along the bottom. A failed save is said in words.
- [x] Below 1080px of page width each beat is above its text, and nothing scrolls sideways at 390x844 (`bun run shots <folder> --size 390x844`).
- [x] `cd app && bun run check` passes, and so do the seven Chrome checks (`check:story-trees`, `check:first-prose`, `check:settings`, `check:regenerate`, `check:undo`, `check:history`, `check:versions`), run one at a time.

## Scope

In: how `app/` looks and is laid out, `DESIGN.md`, `PRODUCT.md`, `README.md` and `docs/rebuild/`.
Out: a calendar for a scene's date, and a list of what the AI invented in a draft. Both were in the mockup or the discussion and need features the app doesn't have.
Out: storage formats and sync.

## Report

The writing page is one page at a time: a scene's beats in the left margin beside the text written for them, the prose in the middle, and Links, an article or a check on the right. The sidebar shows the manuscript or the world, not both. Everything about the whole document is in one bar along the bottom. `DESIGN.md` has the rules (Layout, Beats, The bar and the right column, Sidebar).

The branch holds everything since `master`: the first overhaul (colours, type, controls, menus, collection and record pages), and then the approved layout. The layout is where a review pays most:

- `app/src/app/beats.tsx` measures the text and places each beat; `beat-drafting.ts` puts a draft in the text through Write's own state (`writing-work.ts`); `beat-suggestions.ts` reads a scene into beats.
- `earlier-versions.tsx` replaces Alternatives. Nothing is made as an alternative by hand any more. Saved ones stay readable and can be put back.
- `app/src/workspace/tabs.ts` reads a layout saved with split panes into one strip. The key is unchanged.
- `rail.tsx`, `rail-place.ts` and `sidebar.ts` are the two halves of the sidebar.
- `document-tools.tsx` is the bar and the right column. Bookkeeping is called Check scene on screen; the code and stored keys keep the old name.

Decisions worth knowing:

- Below 1080px of page width a beat stands above its text, and there it opens only when pressed. Opened by the caret, it would move the line just tapped.
- The sidebar stays beside the page down to 1181px. On a 1280px laptop the margin appears when the sidebar is hidden.
- Leaving a page saves a half-typed title, because its field closes.

Not done: a calendar for a scene's date, and a list of what the AI invented in a draft. Whether text drafted beat by beat reads better than text from one plain request is untested; the blind comparisons in `docs/strategies/structure-first.md` favoured plain notes.

Review was by Claude Opus 5.6 only, as Sumeet asked for this work, so no reviewer from another lab has read it.

Round 1's five findings are fixed. A draft kept out of the page now stays on its beat, with Use it, whatever is drafted next. "Draft N unwritten beats" looks at each beat again when its turn comes. Typing around an unwritten beat no longer keeps its draft out. Earlier versions is in the bar wherever the beats' arrows aren't.

### Responses

- 1-zmi7.1: fixed in 7fb089d169557580009b8e88cb9d0866b8aa8e5e
- 1-zmi7.2: fixed in 7fb089d169557580009b8e88cb9d0866b8aa8e5e
- 1-zmi7.3: fixed in 7fb089d169557580009b8e88cb9d0866b8aa8e5e

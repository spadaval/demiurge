---
schema: atelier.item
schema_version: 3
id: worldcrafter-2gyr
title: "Redesign the app: one page at a time, beats in the margin, quieter controls"
status: building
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

- [ ] A scene's beats stand in the left margin level with their text, and focusing one does not move the prose at 1440x900 (`bun run shots`, the `still` shots).
- [ ] A beat can be written, drafted, redrafted, stepped between drafts, moved with its text and removed, with Undo, and a failed or stopped draft leaves the text as it was.
- [ ] What earlier builds stored as beats and alternatives still opens, and every alternative can be read and put back under Earlier versions. No storage format changed.
- [ ] The app shows one page at a time, and a layout saved with split panes keeps all its tabs in one strip.
- [ ] The sidebar shows Manuscript or World, and opening a page shows the half it is in.
- [ ] Whether the text is saved, its length, Check scene, Links and History are in a bar along the bottom. A failed save is said in words.
- [ ] Below 1080px of page width each beat is above its text, and nothing scrolls sideways at 390x844 (`bun run shots <folder> --size 390x844`).
- [ ] `cd app && bun run check` passes, and so do the seven Chrome checks (`check:story-trees`, `check:first-prose`, `check:settings`, `check:regenerate`, `check:undo`, `check:history`, `check:versions`), run one at a time.

## Scope

In: how `app/` looks and is laid out, `DESIGN.md`, `PRODUCT.md`, `README.md` and `docs/rebuild/`.
Out: a calendar for a scene's date, and a list of what the AI invented in a draft. Both were in the mockup or the discussion and need features the app doesn't have.
Out: storage formats and sync.

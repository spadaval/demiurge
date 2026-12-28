---
schema: atelier.item
schema_version: 3
id: worldcrafter-vrfy
title: Build Notion-style inline typed beat headers, drag-and-drop reordering, and collapsible Beats view in Plate
status: open
mission: worldcrafter-whvh
labels: []
priority: high
blocked_by:
- worldcrafter-zdud
implementers: []
ready: null
trivial: null
caused_by: null
created_at: 2026-12-28T06:56:50.829Z
---

## Goal

Rework the scene beat editor into a Notion-style structural editing surface inside the single flat Plate editor, reinforcing typed beat structure when desired while keeping pure prose mode uninterrupted and preserving single-stack Undo and continuous editing.

See [decisions.md](../../missions/worldcrafter-whvh/decisions.md) Fork 2, [architecture.md](../../missions/worldcrafter-whvh/architecture.md) §5, and [design.md](../../missions/worldcrafter-whvh/design.md) §1.

Owes mission criterion 4:
- Keep `app/src/content/schema.ts` flat and unchanged (one Plate editor per scene; `anchors` sidecar preserved).
- Render inline `contentEditable={false}` **Beat Headers** above each beat's first anchored block (plus inline slots for unwritten beats) in **Both** mode:
  - Inline-editable beat title, subtle drag handle, collapse/expand chevron, compact typed-link pills (`depicts`, `reveals`, `implies`, `withholds`, `plants`, `paysOff`, `pressures`, `reliesOn`) using `DESIGN.md` semantic tokens, `+` searchable ref picker popover, and Draft / Regenerate / outdated / menu controls.
  - Plain-text beats with no typed links show no empty pill row.
- Support smooth **drag-and-drop reordering** (pointer drag with `--accent` drop indicator, plus touch/keyboard Up/Down and `Alt+Up`/`Alt+Down`) calling `reorderBeats` to move the beat and all its anchored paragraphs in one Undo step.
- Support **per-beat collapse** (hiding anchored prose blocks in place via CSS without mutating Slate nodes) and **Beats mode** ("zoom up a level": all prose collapsed into a clean draggable card deck of typed beats with quick inline expand to peek/edit prose).
- Keep **Text mode** free of beat chrome so the manuscript reads as a clean Obsidian & Bone book page, and update `DESIGN.md` to document the inline beat header / collapsible card deck pattern.

## Ready for review

- [ ] Inline `contentEditable={false}` beat headers render inside the single Plate editor in **Both** mode with inline title editing, typed spec pills + searchable ref picker, collapse toggle, and Draft/Regenerate/outdated controls; `content/schema.ts` and stored document trees remain unchanged.
- [ ] Drag-and-drop (and keyboard/menu reorder) moves a beat and its anchored prose paragraphs together in one Undo step; **Beats** view renders a draggable card deck of collapsed typed beats; **Text** view hides all beat chrome.
- [ ] Caret navigation, cross-beat selection, Home/End + arrow keys, Backspace, AI segment regeneration, and undo work cleanly around `contentEditable={false}` headers: `bun run check:arrows`, `bun run check:undo`, `bun run check:regenerate`, and `bun run check:first-prose` all pass.
- [ ] `DESIGN.md` documents the inline beat header and collapsible Beats view; `bun run build && bun run shots <dir>` passes with zero overflow or covered controls on 4K (`3840x2160`) and Z Fold (`875x915`), visually inspected.
- [ ] `cd app && bun run check` passes.

## Scope

In: Plate beat-band plugin, `beats.tsx` / `beats.css`, `gloss.tsx`, inline typed-link picker, drag-and-drop/collapse UX, `DESIGN.md`, unit/component/browser tests, and screenshots.
Out: `StoryRule` (`worldcrafter-dgiq`), pacing/counterfactuals (`worldcrafter-meyc`), and D&D simulation UI (`worldcrafter-0tvf`).

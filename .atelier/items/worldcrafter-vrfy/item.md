---
schema: atelier.item
schema_version: 3
id: worldcrafter-vrfy
title: Build Notion-style inline typed beat headers, drag-and-drop reordering, and collapsible Beats view in Plate
status: building
mission: worldcrafter-whvh
labels: []
priority: high
blocked_by:
- worldcrafter-zdud
implementers:
- thread:delegated-task:command%3Amcp%3Ac9efb7f3-dd61-4006-8736-971c80c1bd63%3Adelegate-task%3A26ce748d-f182-43ed-bd16-985cbcdaa458
ready: null
trivial: null
caused_by: null
created_at: 2026-12-28T06:56:50.829Z
---

## Goal

Rework the scene beat editor into a Notion-style structural editing surface inside the single flat Plate editor, replacing the left margin beat track at both widths with inline `contentEditable={false}` Beat Headers while preserving every existing beat capability from `DESIGN.md:466-481`, continuous prose editing, and scene-wide Undo.

See [decisions.md](../../missions/worldcrafter-whvh/decisions.md) Fork 2, [architecture.md](../../missions/worldcrafter-whvh/architecture.md) §5, and [design.md](../../missions/worldcrafter-whvh/design.md) §1.

Owes mission criterion 5:
- Keep `app/src/content/schema.ts` flat and unchanged (one Plate editor per scene; `anchors` sidecar preserved).
- Render inline `contentEditable={false}` **Beat Headers** above each beat's first anchored block (plus inline slots for unwritten beats) in **Both** mode, replacing the left margin beat track at both 4K and Fold widths and explicitly preserving every control/state from `DESIGN.md:466-481`:
  - Beat sentence (`ink-3` at rest, amber when active), `"Not written yet. Type here, or draft it."` + Draft on unwritten beats, typed spec pills (`depicts`, `flashback`, `reveals`, `implies`, `withholds`, `plants`, `paysOff`, `pressures`, `reliesOn`) + `+` searchable ref picker, legacy `Keep hidden` (`holdsBack`), draft arrows (`‹ ›`), `"Ask for another draft…"`, sync notices (`"The text was changed to match"`, `"The text may not match this now"`, `"Updated"`, late-draft `"Use it"`), keyboard shortcuts (`Enter`, `Ctrl/⌘+Enter`, `Alt+↑/↓`, `Escape`, empty `Backspace`), `"+ Beat here"`, selection toolbar `Beat`, and `"Suggest beats"`.
- Support pointer drag-and-drop reordering (plus touch/keyboard reorder) calling `reorderBeats` in one Undo step, INCLUDING story-log Undo/Redo for order-only reorders of two unwritten beats (zero moved Slate blocks).
- Support per-beat collapse (hiding anchored prose via CSS without mutating Slate nodes or losing hidden text), **Beats** mode (collapsible draggable card deck), and chrome-free **Text** mode.
- Update `DESIGN.md` (explicitly noting the replacement of the margin track and amending `DESIGN.md:344` for Both mode).
- Extend browser checks (`check:arrows`, `check:undo`, plus a dedicated beat-editor browser trial) to run on a beat-seeded scene (written, collapsed, unwritten beats, AI text, unanchored prose) on BOTH `3840x2160` and `875x915` with touch, and add explicit `shots.ts` fixtures for the inline Beat Editor (`Both` and `Beats` modes).

## Ready for review

- [ ] Inline `contentEditable={false}` Beat Headers replace the margin track at both widths inside the single flat Plate editor (`content/schema.ts` unchanged), placing every existing beat state and shortcut from `DESIGN.md:466-481` alongside typed spec pills, `+` ref picker, drag grip, and collapse toggle.
- [ ] Pointer drag-and-drop and keyboard reorder move written beats + prose in one Undo batch AND cleanly Undo/Redo order-only reorders of unwritten beats; **Beats** mode renders a draggable card deck; **Text** mode hides all beat chrome.
- [ ] Extended headless Chrome checks (`check:arrows`, `check:undo`, plus beat-editor browser trial) pass on a beat-seeded scene with written, collapsed, and unwritten beats, AI text, and unanchored prose at both `3840x2160` and `875x915` (touch), verifying caret travel across headers, Home/End beside headers, Backspace at start of a beat's first paragraph, cross-beat selection, collapsing with caret inside without losing hidden prose, pointer/keyboard reorder (written and unwritten), Undo, Redo, and reload persistence.
- [ ] `DESIGN.md` is updated; `bun run build && bun run shots <dir>` passes with dedicated `Both`/`Beats` screenshots on 4K and Z Fold, visually inspected with zero overflow or covered controls.
- [ ] `cd app && bun run check` passes.

## Scope

In: Plate beat-band plugin, `beats.tsx`/`beats.css`, `gloss.tsx`, inline typed-link picker, drag-and-drop/collapse/order-only-undo UX, `DESIGN.md`, beat-seeded browser trials, and `shots.ts` fixtures.
Out: `StoryRule` (`worldcrafter-dgiq`, `worldcrafter-oblq`), pacing/counterfactuals (`worldcrafter-meyc`), and D&D simulation UI (`worldcrafter-0tvf`).

---
schema: atelier.item
schema_version: 3
id: worldcrafter-fhxl
title: Move Generate next (fire-first) + Prompt inline at the active block and collapse Layers behind a popover
status: in_review
mission: worldcrafter-ejbb
labels:
- ui
- editor
- layers
priority: high
blocked_by:
- worldcrafter-oo8z
- worldcrafter-of0g
- worldcrafter-xwae
implementers:
- thread:delegated-task:command%3Amcp%3Afa150a10-8903-4824-8651-709b9a05ab6b%3Adelegate-task%3Ac762a3aa-eae9-4b92-97b3-9114736633e4
ready: null
trivial: null
caused_by: null
created_at: 2026-12-06T06:47:21.749483098Z
---

## Goal

Declutter the document masthead and bring prose generation to the cursor: remove `Generate next`, legacy `Context · 0 cards`, and the 5-button layer toggle strip from the top-right masthead; render an out-of-flow inline action bar anchored to the active block in Plate (`position: absolute`, 0 px prose reflow) where `Generate next` (`⌘↵`) fires immediately and `Prompt` opens the editable Request slip; and collapse all apparatus layers behind a single labeled, keyboard-accessible `Layers ▾` popover.

Owed to the Outcome: writers generate and inspect prompts right beside their prose without masthead clutter, while preserving Paint-Only 0 px prose reflow. Detailed checklist to be refined by the mission lead once `worldcrafter-of0g` lands.

## Done when

- [x] `Generate next`, `Context · 0 cards`, and the 5 always-visible layer toggles are removed from the masthead.
- [x] An out-of-flow inline bar anchored to the active block/caret in Plate fires `Generate next` immediately (`⌘↵`, or opens Settings if no model is set) and provides a distinct `Prompt` button to inspect/edit the Request slip before sending.
- [x] A single labeled, keyboard-accessible `Layers ▾` popover controls `Speakers`, `Time`, `Subtext`, `World`, and `Notes` (preserving scene-specific Subtext and active count), and `app/scripts/measure-layers.ts` is updated to drive `Layers ▾` and confirm **0 px prose reflow** across layer toggles, inline `Generate next`/`Prompt` bar appearance/movement, and Request slip opening.
- [x] `cd app && bun run check` passes.

## Lead notes

- Do not push to origin and do not deploy. After `atelier merge`, leave `master` unpushed: skip the `git push origin master` that `AGENTS.md` describes. The mission's Authority withholds pushes until Sumeet gives a go-ahead.
- `DESIGN.md` (amended by `worldcrafter-oo8z`) makes the Speakers dot on the Layers button and the Speakers toggle underline neutral (`ink-2`), not the first speaker's colour (`say-0`), which the shipped app still uses. Change it here.
- `app/scripts/measure-layers.ts` now measures one pane and a two-pane split (`worldcrafter-of0g`), on a free port (`worldcrafter-xwae`). Keep both measurements when you change it to drive `Layers ▾`.

## Scope

In: `app/src/app/shell.tsx`, `app/src/app/gloss.tsx`, `app/src/app/generation.ts`, `app/src/app/generation-ui.tsx`, `app/src/app/styles.css`, and tests. Out: mid-sentence insertion semantics (continues after active block as today).

## Report

The masthead now holds only the tab strip, the stamp, `Layers ▾` and Split right. Generating starts at the caret: Generate next sends at once, and Prompt opens the request slip to edit before sending.

**What changed**
- `app/src/app/generation.ts`: new `generateNext(documentId)` assembles the request after the caret's block and sends it with no slip. It refuses a second fire while one is assembling or running. The assembly and the bible-section cleanup it shares with `openRequest` moved into `assemble` and `clearGoneSections`.
- `app/src/app/generation-ui.tsx`: `useGenerateActions` (fire, prompt, why not; with no model it opens `/model` and the notice says why) and `InlineGenerate`. The bar is a zero-height box in the prose's grid cell, so `position: absolute` actions hang right-aligned in the paragraph gap below the caret's block. It shows when the caret has rested 600 ms in the focused prose, and hides while typing, when text is selected, while generating, while the slip is open in this document, and in a read-only tab. Pressing it keeps the caret (mousedown is prevented). The key hint is hidden on coarse pointers.
- `app/src/app/shell.tsx`: `ContextButton`, `GenerateNext`, `useOpenRequest` and `LayerToggles` are gone. `LayersControl` is the button ("Layers", or "Layers · N" with one dot per layer that is on, Speakers in `ink-2`, `aria-haspopup`/`aria-expanded`) and its popover: a `fieldset` of `aria-pressed` rows in the order Speakers, Time, Subtext, World, Notes, with the scene's speakers named beside their swatches and "Turn all off". Arrow keys move, Escape or a click outside closes and returns focus, toggling never closes, and `L` opens it from the pane outside the prose and fields. Subtext still toggles per scene through `layers.toggle`. `Mod+Enter` in the prose now fires; with the slip open it still sends the slip.
- `app/src/app/styles.css`: the strip's styles are replaced by the button, popover and bar styles. The Speakers underline and dot are `ink-2`, not `say-0` (lead note).
- `app/src/demo/measure.ts` and `app/scripts/measure-layers.ts`: the run now opens `Layers ▾`, toggles every layer on and off in the popover, closes it, puts the caret in a paragraph until the bar shows, moves it two paragraphs down, and presses Prompt. Both layouts are kept. Boxes are measured in the page's scrolled content, because the slip's `scrollIntoView` scrolls the page (223 px before this change, all scroll, no reflow).
- `app/src/demo/generate.ts`: `?demo&generate` presses the inline Prompt.

**Evidence**
- `cd app && bun run check`: 1839 pass, 0 fail, tsc and Biome clean.
- `bun run build && bun scripts/measure-layers.ts`: 0 px prose movement on all 14 steps in one pane (1140 px pane, 380 px gloss) and two panes (1130 px, 332 px). The slowest toggle took 32 ms to paint, and the bar showed after the 600 ms rest.
- New tests: Generate next sends at once and places the segment after the caret's block with no slip; the bar shows only after focus and rest, hides on typing and while generating; Mod+Enter fires at once; the Layers popover covers count, dots, row order, speakers, arrow keys, Turn all off, Escape, `L`, a click outside, and `L` typed in the prose.
- I checked headless Chrome screenshots of the bar under a paragraph and of the open popover at 1440 px against DESIGN.md.

**Round 1 fixes**
- 1-uxr2.1: `stop` now cancels a `generateNext` still assembling, and a fire whose session is gone sends nothing. Two new tests hold the bible read during assembly, then Stop (or close the tab) before releasing it. They assert no request is sent and neither the editor, the notice nor the stored document changes. Both fail without the fix.
- 1-uxr2.2: below 960 px the popover hangs from the button's left edge. `measure-layers.ts` adds a third layout, a 900 px window with the notes after the prose, and fails when the open popover or a row label lies outside the pane. That check fails on the round-1 CSS and passes now, with 0 px prose movement in all three layouts.

**Not built, for the lead**
- "none in this scene" on rows with no data: the head row sees only `layerSource`, not the bible and talk layers the sheet merges, so it would be wrong for bible scenes. It needs those layers lifted out of `Sheet`.
- The rail's "Speaking in this scene" panel stays (`rail.tsx` is out of scope). The popover lists the speakers too.
- "Talk about selection" taking the bar's place belongs to `worldcrafter-rmce`. The bar hides on a selection.

### Responses

- 1-uxr2.1: fixed in 9a3c5a1086723b9b1a009e8c7ae6a8f3ae0cc16c
- 1-uxr2.2: fixed in 86af6a606fea5db3bbdab715af431cf6be3d6150

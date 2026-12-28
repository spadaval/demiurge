# Design — Mission `worldcrafter-whvh`

UX flows and visual rules for the Notion-style Beat Editor, World Rules view, Pacing/Continuity diagnostics, and D&D Simulation surface. All surfaces follow `DESIGN.md` (**Obsidian & Bone**, quiet apparatus, zero explanatory help lines or subtitles, full support on 4K `3840x2160` and Galaxy Z Fold 7 `875x915` with touch).

---

## 1. Notion-Style Beat Editor (`worldcrafter-vrfy`)

The scene page keeps its existing three-way mode switch in the bottom bar: **Text**, **Both**, and **Beats**.

- **Layout rule amendment (`DESIGN.md:344`):** Inline beat headers **replace the left margin beat track at both 4K and Fold widths** (bringing 4K in line with Fold's existing inline placement above text). `DESIGN.md:344`'s "never move the text" rule continues to hold for gloss notes and **Text** mode, and is explicitly amended for **Both** mode where inline beat headers and per-beat collapse sit in the vertical flow.
- **Text mode:** Zero beat chrome. The prose reads as an uninterrupted Obsidian & Bone manuscript page, with zero vertical shift.
- **Both mode (Notion-style inline beat headers):**
  - Directly above the first paragraph of each beat sits a slim, full-width `contentEditable={false}` **Beat Header** band (hairline `--rule` top rule, subtle 6-dot drag grip on the left, collapse chevron, inline-editable beat sentence in `--ink-3` at rest and `--accent` amber when active or when the caret is in its prose).
  - **Every existing beat control and state from `DESIGN.md:466-481` has an explicit home inside the Beat Header:**
    - **Unwritten beat:** renders inline in beat order with `"Not written yet. Type here, or draft it."` and a **Draft** action (offered only while the beat has no text).
    - **Typed spec pills & Keep hidden:** compact semantic pills beside/below the title (`--time` for `depicts` and `flashback`, `--subtext` for `reveals`/`implies`/`withholds`, `--arc` for `pressures`/`plants`/`paysOff`/`reliesOn`), plus a quiet `+` searchable ref picker. Legacy plain-text `holdsBack` ("Keep hidden") continues to show in the active header alongside typed `withholds` pills. Plain-text beats with no typed links show no empty pill row.
    - **Draft arrows & prompt line:** When active/focused, the header's compact control row shows the draft version switcher (`‹ ›`), `"Ask for another draft…"` input (for non-AI/accepted prose or custom direction), and overflow menu (`Move up`, `Move down`, `Delete`). **Regenerate** remains under the AI segment itself as today.
    - **Sync status notices:** `"The text was changed to match"` (with **Put it back** and **Keep**), `"The text may not match this now"` (with **Change it to match** and **It's fine**), `"Updated"` (after hand-editing prose, with **Put it back** and **Keep**), and late-arriving draft **Use it** all render in a compact status strip at the foot of the Beat Header.
    - **Keyboard & entry points preserved:** `Enter` adds the next beat, `Ctrl/⌘+Enter` drafts an unwritten beat, `Alt+↑` / `Alt+↓` reorders the beat and its prose, `Escape` reverts an unsaved beat title edit, `Backspace` in an empty beat removes it, `"+ Beat here"` on paragraph hover and **Beat** in the selection toolbar anchor a beat at the chosen block, and **Suggest beats** remains available on a beatless scene (unsaved until **Keep**).
  - **Per-beat collapse:** Clicking the chevron hides that beat's anchored paragraphs in place via CSS without touching Slate nodes, displaying a compact word count beside the header so the writer can fold finished beats while drafting the next one.
  - **Drag-and-drop:** Dragging the 6-dot grip reorders the beat and its anchored paragraphs in one Undo step (showing a `--accent` drop line), including order-only Undo when two unwritten beats swap.
- **Beats mode ("zoom up a level"):**
  - Collapses all prose blocks so the scene reads as a clean vertical draggable card deck of typed beats (title, summary, typed spec pills, prose word count, quick expand toggle to peek or edit prose inline, `+ Add beat`).
  - Reordering cards reorders beats and prose atomically.

## 2. World Rules & Continuity View (`worldcrafter-oblq`, `worldcrafter-meyc`)

- **Rules view** (under **World -> Rules**, linked from Continuity):
  - List of `StoryRule` records: enable/disable switch, name, live status dot from in-memory `WorldRulesService` (idle / running / passing / N findings / error), and last run time.
  - Clicking a rule opens its inline code editor (`--code` monospace font, `--field` surface, **Run** button showing live findings/errors immediately, and Delete/Undo).
  - **Add starter rule** menu creates real editable `StoryRule` records from starter templates (Co-location, Held-object, Canon-anchor prerequisite).
- **Continuity / Contradictions view:**
  - Combines synchronous built-in `storyContradictions` with async `WorldRulesService` findings and `RuleRunError` entries (clearly tagged with rule name, clickable refs jumping to event/scene/beat, plus a quiet Refresh / Re-run rules button).
  - Adds a compact **Pacing** fold listing zero-delta stretches, unpaid plants, aging reader questions, and thread gaps, each linking directly to the relevant scenes.

## 3. D&D-Style Simulation Surface (`worldcrafter-0tvf`)

- **Entry points:**
  - In **What happens next** at the foot of the last scene (beside **Suggest**), a **Simulate** button opens the compact actor + Director simulation strip.
  - On any planned or open scene sheet, **Simulate beats** opens the same strip for that scene's cast and placed opening event (prompting to place the scene in story time if unplaced).
- **Flow:**
  1. **Setup row:** Pre-selected actor chips (toggle actors in/out), **Room situation** input (actor-visible context), collapsible **Director notes** input (author-only guidance never sent to actors), and **Run** / **Stop** + request inspection links.
  2. **Player moves:** Expandable actor rows showing each actor's honest action, spoken/internal line, reasoning, and `wouldChangeMindIf` (with a blindfold/eye tooltip indicating strict epistemic isolation).
  3. **Narrative Director synthesis:** Summary, editable proposed typed beats (showing suggested typed pills), and any **Retcon options** when honest actor behavior diverges from a `canon` anchor.
  4. **Actions:** **Accept as scene / beats** (one Undoable write), **Regenerate Director** (re-runs only the GM pass over the same honest actor moves), or **Discard**.

## 4. Layout & Accessibility Invariants

- Zero horizontal overflow at `3840x2160` and `875x915` (with Co-author open or closed).
- Minimum `44px` touch targets on coarse pointers (`DESIGN.md` spacing tokens).
- Full keyboard reachability for beat reordering, collapsing, typed-link picking, rule toggling, and simulation controls.
- No explanatory prose, subtitles, or onboarding blurbs in the UI; tooltips only where a control needs clarification.
- Dedicated `shots.ts` fixtures cover inline Beat Editor (`Both` and `Beats` modes), World Rules page, Continuity + Pacing view, and Simulation strip on both target viewports.

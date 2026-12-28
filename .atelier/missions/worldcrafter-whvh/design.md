# Design — Mission `worldcrafter-whvh`

UX flows and visual rules for the Notion-style Beat Editor, World Rules view, Pacing/Counterfactual diagnostics, and D&D Simulation surface. All surfaces follow `DESIGN.md` (**Obsidian & Bone**, quiet apparatus, zero explanatory help lines or subtitles, full support on 4K `3840x2160` and Galaxy Z Fold 7 `875x915` with touch).

---

## 1. Notion-Style Beat Editor (`worldcrafter-vrfy`)

The scene page keeps its existing three-way mode switch in the bottom bar: **Text**, **Both**, and **Beats**.

- **Text mode:** Zero beat chrome. The prose reads as an uninterrupted Obsidian & Bone manuscript page, identical to today.
- **Both mode (Notion-style inline beats):**
  - Directly above the first paragraph of each beat sits a slim, full-width `contentEditable={false}` **Beat Header** band (hairline `--rule` top rule, `--ink-2` beat title editable inline, subtle 6-dot drag grip on the left, collapse chevron, and compact action icons on hover/focus: Draft, Regenerate/versions, Menu).
  - Directly beside or beneath the beat title (wrapping cleanly on Fold) sit compact **typed spec pills** using `DESIGN.md`'s semantic tokens (`--time` for `depicts`, `--subtext` for `reveals`/`implies`/`withholds`, `--arc` for `pressures`/`plants`/`paysOff`), plus a quiet `+` pill to attach/remove typed refs from a fast searchable popover. Plain-text beats with no typed links show no empty pill row.
  - Clicking the collapse chevron collapses that beat's prose paragraphs in place, showing a one-line word-count/snippet summary so a writer can fold finished beats out of the way while drafting the next one.
  - Dragging a beat header's grip (or using `Alt+Up`/`Alt+Down` / header Up/Down menu items on touch) reorders the beat and its prose paragraphs together in one Undo step, showing a crisp `--accent` drop line.
  - Unwritten beats (with zero prose blocks yet) render inline in order with a one-click **Draft** / **Write here** affordance.
- **Beats mode ("zoom up a level"):**
  - Collapses all prose blocks so the scene reads as a clean, vertical draggable card deck of typed beats (title, summary, typed spec pills, prose word count, quick expand toggle to peek or edit prose inline, `+ Add beat`).
  - Reordering cards reorders the scene's beats and prose atomically.

## 2. World Rules & Continuity View (`worldcrafter-dgiq`, `worldcrafter-meyc`)

- **Rules view** (reachable under **World -> Contradictions / Rules** or a dedicated **Rules** tab beside Contradictions):
  - Clean list of `StoryRule` records: enable/disable switch, name, status dot (passing / N findings / error), and last run time.
  - Clicking a rule opens its inline code editor (monospace `--code` font, Obsidian `--field` surface, Run / Test button showing live findings immediately, and Delete/Undo).
  - **Add starter rule** menu offers opt-in templates (Co-location, Held-object, Canon-anchor prerequisite) that create real editable `StoryRule` records.
- **Contradictions / Continuity view:**
  - Displays built-in contradictions and custom `StoryRule` findings together, clearly tagged with the rule name and clickable refs jumping straight to the offending event, scene, or beat.
  - Adds a compact **Pacing** fold/view listing zero-delta scene stretches, unpaid plants, aging reader questions, and thread gaps, each linking directly to the relevant scenes.
- **Counterfactual check (`OpenQuestion` candidate & rework check):**
  - Each `OpenQuestion` candidate gets a **Try impact** action (when linked or carrying a patch) showing a concise diff: newly broken/resolved contradictions, custom rule findings, affected `canon` events, and shifted disclosures.

## 3. D&D-Style Simulation Surface (`worldcrafter-0tvf`)

- **Entry points:**
  - In **What happens next** at the foot of the manuscript's last scene (beside existing **Suggest**), a **Simulate** control opens the compact actor + Director simulation strip.
  - On any planned or open scene sheet, **Simulate beats** runs the same pass for that scene's cast and situation.
- **Flow (zero clutter, quiet colleague):**
  1. **Setup row:** Pre-selects the scene's actors (chips to toggle actors in/out), optional one-line situation prompt, and **Run** (plus **Stop** while running, and Request inspection link).
  2. **Player moves (expandable actor rows):** As each blindfolded actor call finishes, its chip turns ready and expands to show that actor's honest action, spoken/internal line, and reasoning (with a small lock/eye icon tooltip confirming epistemic isolation).
  3. **Narrative Director synthesis:** Below the actor rows, shows the Director's synthesis:
     - Proposed typed beats (editable before accepting, showing suggested typed pills).
     - Any **Retcon options** (if an actor's honest choice diverged from a `canon` anchor, listing what upstream setup would change their choice).
  4. **Actions:** **Accept as scene / beats** (one Undoable write), **Regenerate Director**, or **Discard**.

## 4. Layout & Accessibility Invariants

- Zero horizontal overflow at `3840x2160` and `875x915` (with Co-author open or closed).
- Minimum `44px` touch targets on coarse pointers (`DESIGN.md` spacing tokens).
- Full keyboard reachability for beat reordering, collapsing, typed-link picking, rule toggling, and simulation controls.
- No explanatory prose, subtitles, or onboarding blurbs in the UI; tooltips only where a control needs clarification.

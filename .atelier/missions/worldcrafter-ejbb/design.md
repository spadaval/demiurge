# Design Contract: IDE-for-Fiction Workspace (`worldcrafter-ejbb`)

Summarizes the settled UX flows from `.atelier/missions/worldcrafter-ejbb/shaping-demiurge-ux.md` and `.atelier/missions/worldcrafter-ux8o/shaping-world-ontology.md` that `worldcrafter-oo8z` will codify into `DESIGN.md`:

## 1. Visual Craft Kept Intact
- Warm lamplight ground (`#14120f`), rail black (`#110f0d`), bone ink in 3 steps, 1px hairline rules (`rule`, `rule-strong`).
- **Two Voices:** Old Standard TT serif for manuscript/article prose; Source Sans 3 for all apparatus.
- **Vermilion Signature:** `#e34b2f` strictly for AI manuscript prose segments.
- **Paint-Only 0 px Reflow:** Toggling layers and showing the inline Generate/Prompt affordance never shifts prose geometry.

## 2. Workspace Frame & Generic IDE Split Panes
- **Left Sidebar (collapsible):** Vertically stacked, collapsible sections:
  1. **Story:** Manuscript (`Book › Chapter › Scene` in reading order + chronology spark, plus `Drafts` for unlinked docs) and Story Mechanics lenses (`Reader-Order`, `Open Questions`, `Contradictions`, `Timeline & Counts`).
  2. **World:** Arbitrary nested Wiki folder tree (seeded with starter folders `People`, `Organizations`, `Places`, `Cultures`, `Magic`, `Objects`, `History`), with `+ Folder` and `+ Article` actions.
  3. **Sidebar Footer:** Dedicated **Settings** link (and an attention badge *only* when open contradictions or model-raised topics > 0; never `"Nothing in the world inbox"`). Quiet link to **World Talk** (Village Pump) and open topics index.
- **Main Area — Generic Split Panes:**
  - Supports 1 to N side-by-side tab groups on desktop/widescreen (start with clean 2-pane or horizontal split groups, each with its own tab strip, active-pane indicator, `Split Right` action, and close-pane when empty).
  - Any sheet (Scene, Wiki Article, Story Lens, Talk Page, Settings) can open in any pane.
  - On Document/Article sheets, the gloss column is shown strictly by **pane width** (container-query / width threshold): wide panes keep the gloss column reserved so toggling layers or opening `Prompt` never moves prose (0 px reflow); narrow panes (such as a split pane below the wide threshold, or `≤860px` viewports) use the existing single-column layout where notes and the Request slip follow the prose.
  - At `≤860px`, panes collapse cleanly into a single tab group.

## 3. Wikipedia-Style `Talk` Backstage
- Every Scene header and Wiki Article header carries a clear **`Talk`** action (`Talk` or `Talk (N)` for open topics on that subject):
  - Default click opens its Talk page (or splits it open beside the current pane on desktop so you can see the page while discussing it).
  - Selecting text in a scene offers **`Talk about selection`** (opening/splitting a passage-scoped topic).
- World Talk (*Village Pump*) remains reachable for whole-world brainstorming before scenes exist, without posing as a 3-way peer tab.

## 4. Inline `Generate next` + `Prompt` & Collapsible `Layers ▾`
- **Masthead cleanup:** Remove `Generate next`, `Context · 0 cards`, and the 5-button layer strip from the masthead.
- **Collapsible `Layers ▾`:** One labeled, keyboard-accessible button in the document header (`Layers` or `Layers · N` with tiny layer-hue dots when active) opening a clean popover with `Speakers`, `Time`, `Subtext`, `World`, `Notes` and `Turn all off`.
- **Inline out-of-flow `Generate next` + `Prompt`:** Anchored via `position: absolute` beside/below the active block in Plate (0 px prose reflow):
  - `Generate next` (`⌘↵`): **fires immediately** after the active block (or opens Settings if no model is configured).
  - `Prompt`: opens the Request slip beside the block to inspect/edit bible context, system prompt, and samplers before sending.

## 5. Dedicated Settings & Actionable Cold Start
- `/settings` (replacing/wrapping `/model`) with clear sections: **Models & Samplers**, **Agent & Prompt Defaults**, **World File (Export / Import JSON)**, and **Sync & Storage**. Does not swallow the slip's per-session vs. profile-default prompt override.
- Cold-start `HomePage` shows the world name and concrete next actions for the current state (Configure a model if unset, New scene, New Wiki article, Start World Talk).

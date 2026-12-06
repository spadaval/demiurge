---
schema: atelier.mission
schema_version: 3
id: worldcrafter-ejbb
title: IDE-for-Fiction Workspace Overhaul
status: open
labels:
- ui
- night-edition
- workspace
lead: mcp:launch:63dce6f2ddc443f4b8a9990c45cc3465bc092a829b375e73ac37e42be158f814
planners:
- b09f3b90-2ab7-4616-b602-fea7c1ca6604
created_at: 2026-12-06T06:46:37.390064354Z
---

## Why

Started from Sumeet's direction on 2026-12-06 after testing the deployed app and completing a full cross-model `/shape` pass (`.atelier/missions/worldcrafter-ejbb/shaping-demiurge-ux.md`) and World ontology shaping pass (`.atelier/missions/worldcrafter-ux8o/shaping-world-ontology.md`).

Night Edition's minimalism overshot into opaque navigation and awkward ergonomics:
- `Manuscript`, `World`, and `Topics` were crammed into a mutually exclusive 3-way rail tab switch as if they were the same kind of thing.
- There was no dedicated Settings page (model setup was tucked into the rail footer).
- Persistent zero-state noise (`"Nothing in the world inbox"`, `"Context · 0 cards"`) cluttered every screen, and all 5 apparatus layer toggles stayed sprawled across the top bar.
- `Generate next` lived in the top-right corner ("seven zip codes away from the text") and duplicated `Context · 0 cards`.
- The One Page Rule prevented viewing a scene beside a character/wiki article, another scene, or an anchored agent Talk page on widescreen monitors.

**Sequencing:** This mission builds on the unified World Wiki + Story data model in Mission `worldcrafter-ux8o` (agreed on `master`). `worldcrafter-oo8z` (`DESIGN.md` amendment) and `worldcrafter-of0g` (generic split-pane shell) can start first, while downstream items carry explicit `blocked_by` dependencies on their `worldcrafter-ux8o` prerequisites (`vv7s` waits on `htym`, `9tvf`, `v21q`; `rmce` waits on `v21q`; `fhxl` waits on `xwae`).

## Outcome

An IDE-for-fiction Night Edition workspace that keeps the warm lamplight craft (Old Standard TT serif prose, Source Sans 3 apparatus, vermilion reserved for AI segments, Paint-Only 0 px reflow) while making every core workflow immediately legible and relational:
- **Generic IDE split panes** (retiring the One Page Rule) so any scene, Wiki article, Story lens, or Talk page can sit side-by-side on widescreen monitors and fall back cleanly to single-pane tabs on phones/narrow widths.
- **Vertically stacked sidebar** showing **Story** (Manuscript `Book › Chapter › Scene` + Story Mechanics lenses) and **World** (arbitrary nested Wiki folder tree with starter folders, folder/article CRUD) at the same time.
- **Wikipedia-style per-page `Talk` backstage** on every scene and Wiki article (with open count and one-click split-open beside the page), plus quiet World Talk (*Village Pump*) and zero-noise attention queue.
- **Inline out-of-flow `Generate next` (fire-first) + `Prompt`** anchored to the active block/caret in Plate (0 px prose reflow), collapsible **`Layers ▾`** popover, dedicated **Settings** page, and actionable cold-start Home.

## Success criteria

- **`DESIGN.md` amended (`worldcrafter-oo8z`):** Retires the One Page Rule in favor of generic IDE split panes and specifies the stacked Story/World sidebar, Talk backstage, inline out-of-flow Generate + Prompt, collapsible `Layers ▾`, Settings page, and zero-state rules while preserving Paint-Only 0 px reflow, Two Voices, and Vermilion Signature rules.
- **Generic IDE split panes (`worldcrafter-of0g`):** Any two sheets (scene + Wiki article, scene + Talk, scene + scene, lens + record) can be opened side-by-side in independent tab groups, focused, resized/closed, and restored; the gloss column is shown strictly by pane width (reserved on wide panes so toggling layers/slip moves prose 0 px, and using the single-column below-prose layout on narrow panes and `≤860px`). `cd app && bun run check` passes.
- **Stacked sidebar, Settings, cold start (`worldcrafter-vv7s`):** Story and World trees are visible simultaneously in collapsible vertical sections; Wiki folders and articles can be created, renamed, and moved in a real (non-demo) world; Settings has a dedicated named home (`/settings`) housing Models, Prompt defaults, and World JSON export/import; cold-start Home names concrete next steps.
- **Talk backstage & zero-noise inbox (`worldcrafter-rmce`):** Every scene and Wiki article shows a clear `Talk` backstage action (with open count) that opens or splits its Talk page beside the page; selecting text offers `Talk about selection`; `"Nothing in the world inbox"` is gone when count is 0.
- **Inline Generate + collapsible Layers (`worldcrafter-fhxl`):** `Generate next` and `Context · 0 cards` are removed from the masthead; an out-of-flow inline bar at the active block fires `Generate next` immediately (`⌘↵`) with `Prompt` beside it to inspect/edit the Request slip; `Layers ▾` replaces the permanent toggle strip; `app/scripts/measure-layers.ts` is updated to drive the new `Layers ▾` popover and verify **0 px prose reflow** across layer toggles, inline Generate/Prompt appearance/movement, and Request slip opening.
- **Real-browser walkthrough (`worldcrafter-c3b8`):** Verified in Chromium at widescreen (`≥1440px`), laptop (`1280px`), and narrow (`860px`) on a fresh real world (no `?demo`), with screenshots for Sumeet's subjective sign-off.
- **Not proven by this mission:** Automated entity mention highlighting across arbitrary prose (`worldcrafter-eh1z`), agent-raised topics (`worldcrafter-8jrq`), and snapshot thinning (`worldcrafter-ey04`).

## Scope

**Enablers:**
- `worldcrafter-oo8z`: Amend `DESIGN.md` for IDE-for-Fiction layout and retire the One Page Rule.
- `worldcrafter-of0g` (Walking Skeleton): Generic IDE split-pane workspace shell and tab-group model.

**Delivery:**
- `worldcrafter-vv7s`: Vertically stacked Story + World Wiki sidebar, dedicated Settings page, and actionable cold-start Home.
- `worldcrafter-rmce`: Wikipedia-style per-page `Talk` backstage and quiet World Talk / attention queue.
- `worldcrafter-fhxl`: Inline out-of-flow `Generate next` (fire-first) + `Prompt` at the active block and collapsible `Layers ▾` popover.
- `worldcrafter-c3b8`: End-to-end browser verification at widescreen and 860px.

**Out of scope:**
- World Wiki data model, starter folders, and `manuscript.ts`/`main.tsx` bible migration (Mission `worldcrafter-ux8o`).
- Global unanchored chat (explicit no-go in `.atelier/missions/worldcrafter-ejbb/shaping-demiurge-ux.md`).
- Snapshot thinning rules (`worldcrafter-ey04`, `needs-human`) and domain migration (`worldcrafter-v61k`, `needs-human`).

## Authority

Sumeet settled every fork in `.atelier/missions/worldcrafter-ejbb/shaping-demiurge-ux.md` on 2026-12-06. Implementers and the mission lead may choose CSS layout mechanics, split-pane state serialization, and popover/overlay implementation details within the amended `DESIGN.md`. Violating Paint-Only 0 px reflow, re-introducing global unanchored chat, pushing to remotes, or deploying waits for Sumeet.

## Plan responses

- 1-g2gh.1: fixed in 3060311eba40ee42591f12dd71ea0ff100d215a5
- 1-ldep.1: fixed in 3060311eba40ee42591f12dd71ea0ff100d215a5
- 1-ldep.2: fixed in 3060311eba40ee42591f12dd71ea0ff100d215a5
- 1-ldep.3: fixed in 3060311eba40ee42591f12dd71ea0ff100d215a5

## Result

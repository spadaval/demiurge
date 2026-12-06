---
schema: atelier.mission
schema_version: 3
id: worldcrafter-ejbb
title: IDE-for-Fiction Workspace Overhaul
status: done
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

Closed on 2026-12-06. A fresh GPT-6.1 Sol thread that wrote none of the changes verified `master` at `6c0f69e` against each criterion, in Chromium at 1440px, 1280px and 860px, on the production build served over HTTP, in fresh real worlds (never `?demo`), with a scripted local model endpoint. It found one defect, fixed since as `worldcrafter-tgoi`; the lead then ran that item's check and `measure:layers` on `master` at `27d5355`. What was seen, by criterion:

- **`DESIGN.md` amended: delivered.** The Split Pane Rule retires the One Page Rule, and the document specifies the stacked sidebar, scoped Talk, inline Generate and Prompt, Layers, Settings and the zero states, keeping Paint-Only, Two Voices and Vermilion Signature. In the running app, prose computes to Old Standard TT and apparatus to Source Sans 3.
- **Generic split panes: delivered.** Scene with article, scene with Talk, scene with scene, and a lens with a record each opened side by side with their own tabs. Focus moved the active pane, closing a pane's last tab removed it, and a resize (569.5/569.5 to 593.5/545.5) came back exactly after a reload. At 860px the panes merge into one tab strip and widening restores them. A pane of 570px or less puts notes below the prose; a pane of 980px or more keeps the side column.
- **Stacked sidebar, Settings, cold start: delivered, after `worldcrafter-tgoi`.** Story and World show together and fold separately, and a book and a chapter fold. Folders and articles were created, renamed and moved at all three widths. Home showed its three states and each action went where it said. `/settings` holds Models, prompt defaults and the World file: Test connection fails with a useful message on a wrong URL and passes on the local endpoint, edited prompt defaults reached the request, and an export imported through `?import` in a second fresh profile. The verifier found that typing into a new article's empty prose lost characters (70 of 128 kept at 1280px, 135 of 199 at 1440px). `worldcrafter-tgoi` removed the cause, the editor being replaced during the first save. At `27d5355`, `bun run check:first-prose` types 288 characters and a paragraph break into a new article at both widths and finds all 288 in the editor and in the stored document; on `6c0f69e` the same script lost 1 to 4.
- **Talk backstage and quiet inbox: delivered.** Scene and article heads open their own Talk page beside the source, or as a tab at 860px, and read "Talk (1)" after a topic is sent. A text selection offers "Talk about selection" and the topic quotes it. "Nothing in the world inbox" is gone.
- **Inline Generate and collapsible Layers: delivered.** The masthead has Talk, Layers and Split right, with no Generate next and no Context count. `Ctrl+Enter` and the inline bar stream an AI segment after the active block, Prompt opens the request slip, and with no model `Ctrl+Enter` opens Settings at Models. `bun run measure:layers` at `27d5355`: 0 px of prose movement in the wide, split and 900px layouts, slowest toggle 31.9 ms.
- **Real-browser walkthrough: delivered.** `worldcrafter-c3b8` walked every surface at the three widths and fixed four layout defects and one 15px prose movement that the measurement had hidden. Its 21 screenshots, retaken by the verifier at `6c0f69e`, are in `.atelier/items/worldcrafter-c3b8/screenshots/`. Whether it looks right is Sumeet's to say; nobody has signed that off.

`cd app && bun run check` passed in the merge of `worldcrafter-tgoi`, with 2,022 tests.

The verification did not cover a real model provider, real agent tool calls, dragging a divider with the pointer (it used the keyboard), every article kind, touch or IME input, or widths under 860px.

**Changes to the plan.** `worldcrafter-vv7s` was split: Settings became `worldcrafter-ah3e`, with the Test connection action Sumeet asked for, and the sidebar's foot moved from `worldcrafter-rmce` to `worldcrafter-vv7s`. `architecture.md` §4 (a world import runs alone, in the `?import` page) was written after three review rounds on import concurrency. `worldcrafter-tgoi` was added at the close. Editor width and token probabilities were left out of Settings on Sumeet's instruction.

**Not done, and why.**

- **Sumeet's sign-off on the look** is the one part of the last criterion no agent can give.
- **Import JSON replaces a world that already has content** without a decision on whether it may: `worldcrafter-58ir`, waiting on Sumeet.
- **Settings has no Sync & Storage section.** Sync is not wired into the app (`worldcrafter-zvj0`) and the storage panel waits on `worldcrafter-ey04`.
- **No context menus, and no moving a tab between panes** (`worldcrafter-5eu0`). `DESIGN.md` describes them; no criterion asked for them.
- **A writer cannot link a scene to an article by hand** (`worldcrafter-r5p9`). Only the story agent can, so a world made without a model shows no "In the Manuscript" backlinks.
- **Smaller defects filed from the walkthrough and reviews:** the Prompt slip says "Not a scene" for scenes made with New scene (`worldcrafter-t4nh`); an unsent New topic tab is dead after a reload (`worldcrafter-598n`); backlinks number scenes 1 and 2 where the sidebar says 1.1 and 2.1 (`worldcrafter-zqqn`); two books with one title fold together (`worldcrafter-4uym`); the sidebar trees have no arrow-key movement (`worldcrafter-xoxn`); New scene leaves focus on the page (`worldcrafter-dy7w`); the Layers popover has no "none in this scene" hint (`worldcrafter-z2a8`); and words typed into an article reopened in the instant before the bible re-reads its first save are stranded in a draft (`worldcrafter-m0mw`, older than this mission's fix and not made worse by it).
- **An actor's article has no Touches / Touched by list.** The Infobox and "In the Manuscript" replaced it in `worldcrafter-v21q`; the walkthrough's Report asks Sumeet to check nothing he relies on is missed.

**Departures recorded with `ATELIER_SKIP`.** A path-only correction to this file's cited brief, and the replacement of `worldcrafter-c3b8`'s stale screenshots after it was done. Early in the mission the `worldcrafter-oo8z` implementer pushed `b851618` (the `DESIGN.md` amendment and records, no app code) to `origin/master` against the Authority; nothing was deployed, every later task line forbade pushing, and nothing has been pushed since.

**Review pace.** 17 rounds for 8 items, 2.1 each. A reviewer took 3 minutes a round at the median and 7 at most; from one verdict to the next took 8 minutes at the median and 13 at most. Rounds after the first found 1 new finding, 0 to fix now. `worldcrafter-ah3e` took five rounds and was ruled on in `notes.md`.

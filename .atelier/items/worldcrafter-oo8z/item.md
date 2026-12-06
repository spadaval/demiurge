---
schema: atelier.item
schema_version: 3
id: worldcrafter-oo8z
title: 'Amend DESIGN.md for IDE-for-Fiction layout: split panes, stacked sidebar, Talk backstage, inline Generate, collapsible Layers, and Settings'
status: approved
mission: worldcrafter-ejbb
labels:
- design
- ui
priority: high
blocked_by: []
implementers:
- thread:delegated-task:command%3Amcp%3A411c46af-f76b-43f5-a7a7-a2527583970a%3Adelegate-task%3A842cba93-1975-4ca1-bba4-695bad6cdcbd
ready: null
trivial: null
caused_by: null
created_at: 2026-12-06T06:47:21.548891466Z
---

## Goal

Update `DESIGN.md` to establish the IDE-for-Fiction Night Edition contract settled in `.atelier/missions/worldcrafter-ejbb/shaping-demiurge-ux.md` and `.atelier/missions/worldcrafter-ejbb/design.md`, retiring the One Page Rule while preserving Night Edition's core craft rules (Two Voices, Vermilion Signature, One Job, Paint-Only 0 px reflow, Hairlines, no global unanchored chat).

## Done when

- [x] `DESIGN.md` retires the One Page Rule and specifies generic IDE split panes (multiple tab groups side-by-side on desktop/widescreen, gloss column shown strictly by pane width to preserve 0 px prose reflow when toggling layers or opening slips, single-pane fallback at `≤860px`).
- [x] `DESIGN.md` specifies the vertically stacked collapsible `Story` + `World` sidebar (replacing the 3-way `Manuscript / World / Topics` view switch), dedicated `Settings` page, Wikipedia-style per-page `Talk` backstage, collapsible `Layers ▾` popover, inline out-of-flow `Generate next` + `Prompt`, and zero-noise rules (no `"Nothing in the world inbox"`, no `"Context · 0 cards"`).
- [x] `DESIGN.md` explicitly preserves Two Voices, Vermilion Signature, One Job, Paint-Only 0 px reflow, and scoped-only Talk pages (no global chat).
- [x] `cd app && bun run check` passes.

## Scope

In: `DESIGN.md`. Out: app code changes (`worldcrafter-of0g` onward).

## Report

`DESIGN.md` now describes the IDE-for-Fiction workspace and retires the One Page Rule. Only `DESIGN.md` and this item changed; no app code.

What it specifies:
- **Split panes** (Layout › Panes, the Split Pane Rule): 1 to N tab groups side by side, any sheet in any pane, a per-pane tab strip with "Split right" (`⌘\`), a neutral active-pane mark, hairline dividers that drag, a 420px minimum pane, and `⌘`-click / "Open to the side" for references. At `≤860px` every group merges into one strip and the split comes back when the window widens.
- **Gloss column by pane width only** (the Stable Measure Rule): a container query on the pane gives the full grid at ≥1140px, the narrowed grid at 960–1139px, and the one-column layout below 960px. The column stays reserved when empty, so layers, slips, the Layers popover and the inline actions never move prose. I dropped the shaping brief's "reclaim the gloss column when nothing is in it" and said why in the doc, because it would reflow prose on every toggle (the mission review's Finding 2). The old viewport breakpoints at 1380px for the sheet are replaced by these pane widths; the 1180px sidebar drawer and 860px single pane stay viewport-based.
- **Sidebar**: stacked collapsible Story (Manuscript tree, Drafts, four Story lenses) and World (Cast & Drives, then the nested folder tree with starter folders, "+ Folder", "+ Article"), with Settings, World Talk and Open topics in the foot. The 3-way view switch is retired; the strip form lives on as the Segmented Switch for the slip's scope choice and Settings.
- **Talk backstage**: "Talk" / "Talk (N)" in every document's head row and on record details, opening the subject's Talk page in the pane to the right; "Talk about selection" while text is selected; World Talk, the open-topics index and the World inbox reached from the sidebar foot.
- **Layers ▾** popover (labeled button with "· N" and hue dots, keyboard rules, "Turn all off", no layer defaulted on without data). The scene's speaker swatch list moved into it, so the Paired Tint Rule now points there.
- **Inline Generate next + Prompt**: text actions in the paragraph gap below the active block, `position: absolute`, fire-first, `⌘↵`, and open Settings at Models when no model is set.
- **Settings** at `/settings` (`/model` redirects) with the four sections, keeping the slip's per-session prompt edit; **Home** with one concrete next step.
- **Zero-Noise Rule**: no "Nothing in the world inbox", no "Context · 0 cards", no zero badges.
- A "What the split layout keeps" paragraph names Two Voices, Vermilion Signature, One Job, Paint-Only, Hairlines and scoped Talk as unchanged.

Choices a reviewer may want to question:
- The component token `view-switch-selected` keeps its name because `.impeccable/design.json` refers to it; a YAML comment says so. The sidecar still describes the shipped view switch, which is right until `worldcrafter-of0g` ships the new shell.
- Cast & Drives is not in the settled design's list of Story lenses, so I put it at the head of the World section rather than drop it.
- Pixel numbers I chose that the brief left open: 420px minimum pane, 960px and 1140px pane thresholds, 600ms caret rest before the inline actions show, 220px popover.

`cd app && bun run check` passes: 1789 tests, 0 fail. `bun run measure:layers` still clicks the old masthead strip; that is `worldcrafter-fhxl`'s to update, not this item's.

Review round 1 (`1-h4jl`): fixed all three findings in `DESIGN.md`. The 420px minimum now applies only with two or more panes, and a single pane shrinks to a phone's width. Saved panes that no longer fit (resize, sidebar opening, reload on a smaller screen) merge into one group in the ≤860px order and come back when they fit again, and ≤860px is always one pane. "Open to the side" and Talk go to the left pane from the rightmost pane, and stay in the same pane when a split won't fit. The Speakers dot and toggle underline are now `ink-2` instead of `say-0`, so a speaker tint never appears without a name. The toggle underline was `say-0` in the shipped app, so `worldcrafter-fhxl` should follow the new rule.

### Responses

- 1-h4jl.1: fixed in b7753cdd66ba1bad8d32177a1a10b4e91515d4ab

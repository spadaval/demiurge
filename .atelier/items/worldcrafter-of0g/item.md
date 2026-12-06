---
schema: atelier.item
schema_version: 3
id: worldcrafter-of0g
title: Build generic IDE split-pane workspace shell and tab-group model
status: in_review
mission: worldcrafter-ejbb
labels:
- ui
- workspace
priority: high
blocked_by:
- worldcrafter-oo8z
implementers:
- thread:delegated-task:command%3Amcp%3Aa526ae4c-06dd-45e7-8599-33b09399465f%3Adelegate-task%3A882b867c-1c72-4224-8ec8-9b4e5777f1f8
ready: null
trivial: null
caused_by: null
created_at: 2026-12-06T06:47:21.598561331Z
---

## Goal

Walking skeleton for Mission `worldcrafter-ejbb`: replace the single-sheet tab model with a generic IDE split-pane workspace where any sheet (Scene, Wiki Article, Story Lens, Talk Page, Settings) can open side-by-side in independent tab groups, with per-pane tab strips, `Split Right` action, focus switching, reload persistence, a gloss column shown strictly by pane width, and single-pane fallback at `≤860px`. See `architecture.md` in `.atelier/missions/worldcrafter-ejbb/`.

## Done when

- [x] `app/src/workspace/tabs.ts` models pane groups (`panes` + `activePaneId`), migrates legacy single-group stored tab state cleanly, and persists across reloads.
- [x] `app/src/app/shell.tsx` and `app/src/app/router.tsx` render split panes side-by-side on desktop/widescreen with independent tab strips, active-pane focus, `Split Right`, and clean pane close; opening the same document in two panes shares its single `DocumentSession` safely.
- [x] Document/Article sheets show the gloss column strictly by pane width (wide panes reserve the gloss column so toggling layers/slips moves prose 0 px; narrow split panes and viewports `≤860px` use the single-column below-prose layout).
- [x] Dragging the divider between two panes resizes them, and the sizes are kept in the pane-group state and restored on reload (plan review `1-g2gh.2`; the mission's criterion promises resizing).
- [x] `cd app && bun run build && bun run measure:layers` reports 0 px prose movement in the single-pane layout and in a two-pane split whose document pane is wide enough to reserve the gloss column; the harness is extended to measure the split (plan review `1-g2gh.3`).
- [x] Unit and app tests cover split, focus, resize, close, reload persistence, and legacy tab migration; `cd app && bun run check` passes.

## Lead notes

- Do not push to origin and do not deploy. After `atelier merge`, leave `master` unpushed: skip the `git push origin master` that `AGENTS.md` describes. The mission's Authority withholds pushes until Sumeet gives a go-ahead.
- `DESIGN.md` (amended by `worldcrafter-oo8z`) is the contract for pane widths, the 420px pane minimum, merging saved panes that no longer fit, and where "Open to the side" opens. Build to it.

## Scope

In: `app/src/workspace/tabs.ts`, `app/src/app/tab-routes.ts`, `app/src/app/shell.tsx`, `app/src/app/router.tsx`, `app/src/app/styles.css`, and tests. Out: stacked sidebar (`worldcrafter-vv7s`), Talk backstage (`worldcrafter-rmce`), inline Generate & Layers (`worldcrafter-fhxl`).

## Report

Any sheet can now open in split panes side by side, each pane with its own tab strip, and the layout survives a reload. Commit `b101ed6`.

**Model (`app/src/workspace/tabs.ts`).** Tab state is `{ panes, activePaneId }`. Each pane is a tab group (`open`, `active`) with a `size` width weight. Pure functions cover opening (focused pane, or a named pane in the background), `selectTab`, `focusPane`, `splitRight`, `closeTabInPanes` (a pane closes with its last tab and its neighbour takes its width), `resizePanes`, `dragDivider` (stops at 420px), `panesFit` and `mergePanes`. `loadTabs` turns the old `{ open, active }` state into one pane and repairs broken pane state. `saveTabs` also writes the merged `open`/`active`, so a tab still running an older build reads its tabs. The World lens is now a tab, `sheet:world/<at>`, one per pane, replaced in place as references are followed. Model settings is a tab too (`sheet:settings` ↔ `/model`). That retires the separate `worldTab` service.

**Workspace.** The commands take an optional pane (`openDocument`, `openSheet`, `closeTab`). New commands: `showTab`, `selectTab`, `focusPane`, `splitRight` and `resizePanes`. Closing a document in one pane while another pane still has it open only removes that tab. Closing its last tab saves first, as before. A new `loaded` store reports sessions as they load. Views used to re-render on the tabs store to notice a session arriving, which no longer changes when a pane loads a document it already shows.

**Shell and router.** The routes render nothing themselves. `Shell` renders every pane from the state, and `useUrlSync` keeps the URL on the focused pane's active tab. A link, Back or a deep link opens its tab in the focused pane. Focusing another pane or closing a tab updates the URL with `replace`. Each pane head has its tab strip, the scene's stamp and controls, and "Split right" (`⌘\`/`Ctrl+\`). "Split right" is disabled when the main area can't hold one more pane at 420px. Panes are shown at widths that keep each at 420px or more, whatever their saved weights, and a split saves such widths. Clicking or focusing inside a pane focuses it. Notices show in the focused pane. Dividers drag, or move 24px per arrow key (`role="separator"`). At 860px or less, or when the saved panes can't each get 420px, the panes show merged as one strip. The saved arrangement is left alone and comes back when the panes fit again.

**One session per document.** A document open in two panes has one `DocumentSession` and one editor. Slate keeps one DOM per editor, so only one pane mounts it: the focused pane, else the leftmost pane showing the document. The other pane shows a read-only mirror of the text as of the last save or status change, and focusing that pane moves the editor there. DESIGN.md says "both edit the one document". Both can, but one at a time, and the mirror lags by up to a save delay. A live second editor would need its own Slate instance kept in sync with the first, which is out of this item's scope.

**Columns by pane width (`styles.css`).** `.pane` is a `container: pane / inline-size`. The viewport `@media (max-width: 1380px)` and `(max-width: 860px)` sheet rules became `@container pane (max-width: 1139px)` and `(max-width: 959px)`, matching DESIGN.md's `pane-full-min` and `pane-gloss-min`. One change for an unsplit window: between 1181px and 1259px wide, the main area is under 960px, so the sheet is now one column where it used to keep a narrow gloss column. DESIGN.md specifies this. Pane heads also wrap in a narrow pane.

**Measured (`cd app && bun run build && bun run measure:layers`).** The harness now runs two layouts. `&split` opens the World inbox in a second pane beside the demo scene, with the scene's pane focused. Both layouts show 0 px prose movement across all 9 toggles:
- One pane at 1440px: the scene's pane is 1140px with its gloss column, and the slowest click-to-paint is 32.6 ms.
- Two panes at 2560px: the scene's pane is 1130px with its gloss column, and the slowest click-to-paint is 32.8 ms.

The script also fails if the scene's pane is under 960px or has no gloss column beside the prose. I also checked screenshots of the demo split at 2560, 1600 and 860px wide. At 1600 the scene's pane is one column, and at 860 the panes are merged into one strip.

**Tests.** `app/src/workspace/panes.test.ts` covers split, focus, background open, select, closing a pane (width and focus go to the neighbour), lens-tab replacement, merging, resize and drag limits, fit, reload persistence, legacy migration and repair. `app/src/app/panes.app.test.tsx` renders the shell and covers:
- Split right with one live editor and a mirror; focus moving the editor.
- Each pane keeping its own tabs, focus driving the URL, and closing a pane's last tab.
- Resizing with the divider's arrow keys, then a reload restoring panes and sizes.
- Merging when the panes don't fit, and splitting back out.
- "Split right" disabled when there's no room.

`workspace.test.ts` checks that a document in two panes keeps one session until its last tab closes. `cd app && bun run check` passes: 1808 tests, 0 failures.

**Not done, by design or scope.** Dragging tabs between panes and the "Move to the right/left pane" menu (DESIGN.md, "Moving tabs") are not built: the Done-when lines don't ask for them, so they are left for a follow-up. `⌘`-click "Open to the side" is also not built. It belongs to the reference-following work that the Talk backstage item (`worldcrafter-rmce`) needs. The `⌘B` sidebar collapse is the stacked-sidebar item's (`worldcrafter-vv7s`). In a narrow split pane the wrapped head puts "Split right" on its own row; `worldcrafter-c3b8` should look at that in a browser.

### Responses

- 1-kxyp.1: fixed in 6c13ac3e8ccfc4c7022d74b6eaea2d06cc5619de
- 1-kxyp.2: fixed in 6c13ac3e8ccfc4c7022d74b6eaea2d06cc5619de
- 1-kxyp.3: fixed in 6c13ac3e8ccfc4c7022d74b6eaea2d06cc5619de
- 1-kxyp.4: fixed in 6c13ac3e8ccfc4c7022d74b6eaea2d06cc5619de
- 1-kxyp.5: fixed in 6c13ac3e8ccfc4c7022d74b6eaea2d06cc5619de

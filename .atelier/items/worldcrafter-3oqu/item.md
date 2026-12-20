---
schema: atelier.item
schema_version: 3
id: worldcrafter-3oqu
title: Open a Wiki folder as a collection without losing tree controls
status: changes_requested
mission: worldcrafter-ncx2
labels: []
priority: medium
blocked_by:
- worldcrafter-5cci
implementers:
- thread:delegated-task:command%3Amcp%3A38ab21ea-325e-404d-93cf-3df792442ee4%3Adelegate-task%3Abcfc73b9-be04-4636-a2a1-83d7eaee27ac
- mcp:8a68f758-f2c4-4115-a4b8-de1ef162f891
ready: null
trivial: null
caused_by: null
created_at: 2026-12-20T11:49:31.772Z
---

## Goal

Open a Wiki folder to read its description, browse its children and set the defaults for the next article.

## Done when

- [x] Give each folder a stable sheet and a title link separate from disclosure, drag and actions. Verify saved panes, old article links, empty folders, repeated names, nested moves, Back, renames, deletion and missing IDs. Link folders from World home.
- [x] Show direct child folders and active article summaries in tree order, including a useful empty state. Child links open the right page. Do not expose hidden entries or substitute notes for summaries.
- [x] Edit name, description and optional default kind. Test inherited suggestions, clearing a default, invalid moves, failed saves, readonly state, reload and changing tabs during an edit. Preserve Move, reveal and existing folder actions.
- [x] Create a child folder on its page with the correct parent and title focus. Replace the sidebar folder creation form. Keep article creation available with the folder selected pending worldcrafter-z98y.
- [x] Verify keyboard and phone use through 860px. Update PRODUCT.md and DESIGN.md and run `bun run check` in app.

## Scope

Own folder pages and Wiki disclosure. Keep existing folder deletion semantics. Article creation and its contextual shortcuts finish in worldcrafter-z98y.

## Report

Folders now open as collection sheets without overloading their disclosure controls. World home links to root folders; each sheet reads direct children in Wiki order and uses authored summaries without exposing removed articles or substituting notes. Stable folder tabs and encoded query IDs preserve repeated names and the complete legacy IDs `west/α %#?+` and `lost:maps`, including an outer world-selection query and Back. Missing and deleted folders keep a return path and a way to discard unfinished fields.

World home and folders share the existing guarded field model and editor. Name, description and optional default kind save independently, share typing across panes, retain failed saves and newer typing through held writes, and guard departure. A successful write whose refresh fails remains pending until it can be confirmed. Clearing a kind restores inherited suggestions. The sidebar keeps independent title links, disclosure, drag, Rename, Move and Delete; page actions reach Move, Delete and Reveal through the same controls. Folder creation saves one child at the requested parent and opens a kept page with the title selected in the initiating pane. Article creation still opens the existing form with that destination and its inherited kind, pending worldcrafter-z98y.

Evidence:

- `bun run check` in app passes typecheck, Biome and all 2,476 tests across 129 files, including the modifier-click regression (228,656 assertions). The final run used unchanged application and test files.
- `folder-page.app.test.tsx` covers direct contents and summaries, hidden articles, repeated names, complete legacy links, independent disclosure, Back, root home links, first input before preview promotion, shared panes, rename/tab labels, saved panes and reload, tab changes, failed-save retry and departure guards, newer typing during held saves, inherited and cleared defaults, creation destination and title focus, Move, Reveal, deletion with unfinished fields, reader controls, creation failure and duplicate suppression, initiating-pane ownership, invalid moves, missing deep links and failed refresh recovery. A modifier-click regression opens the complete legacy ID beside the original pane.
- `wiki-tree.app.test.tsx` continues to verify article creation, inherited starter defaults, drag, invalid descendants, Move, deletion moving children up, readonly behavior and focus. Route tests round-trip both complete legacy IDs while keeping world selection outside the hash.
- Happy DOM keyboard trials at 320px and 860px verify field focus, form submission, discard and readonly controls. CSS gives page controls and touch disclosures 44px targets and wrapping actions. `PRODUCT.md` and `DESIGN.md` describe the delivered behavior.

Limits: Chromium visual trials belong to the mission lead, as requested. Happy DOM does not prove layout geometry, physical phone behavior, live sync or deployed service-worker behavior. Unsaved fields stay in the current world session and warn on departure; reload restores saved values only. No server, watch command, build, deployment, delegation, merge or push was run. Independent review remains for the parent thread to start after submission.

### Review fixes and Chromium checks

An unfinished folder could be lost on version checkout or reload. If the folder disappeared after its tab closed, its draft could also block world departure indefinitely. Checkout, world departure and browser unload now consult the same pending fields. World home links back to unfinished edits. Local deletion waits for them, and a missing folder offers its text for copying before explicit discard.

A successful write followed by a failed refresh now settles on a matching read, including a trimmed name. Newer typing stays pending. Folder tabs have their own icon and World home omits an empty folder list. Modifier clicks now use the router's query decoder so the literal ID `true` opens the correct sheet beside the first pane. A deep folder label had only 26px of width on a 320px screen. Capping touch indentation left 68px for that control. Cancelling a page action in the drawer focuses the folder row.

- In disposable Chromium worlds at 320, 860 and 1,400px, checked first-character entry, creation, Back, inherited defaults, reveal, cancellation, eight distinct legacy links per kind across reload, long nested names and direct contents. Folder cards showed the authored summary and omitted hidden articles and private notes.
- Aborted both storage attempts. Cancelling reload kept the unsaved text, and retry followed by reload recovered it. Version checkout refused the unfinished field. Closed the tab, reopened it from home, saved, moved the folder and deleted it. Its children moved up and the missing page survived reload with a working return link.
- Separately removed the folder record from the disposable database after closing a dirty tab, then refreshed. The home link reopened the exact text read-only. Discard removed the link and cleared the warning. At desktop width a held save preserved newer edits from the other pane, and a second browser tab read the saved value without editing controls.
- `bun run check` passed TypeScript, Biome and 2,480 tests across 129 files. These trials use synthetic fixtures and simulated failures. They do not verify physical phones, deployed service workers or live cross-device sync. Browser unload warnings depend on browser support. Choosing to reload loses unsaved fields.

### Responses

- 1-m9zu.1: fixed in 0c02dd195722d263e0ac517b3fb6492068f4e4b8
- 1-m9zu.2: fixed in 0c02dd195722d263e0ac517b3fb6492068f4e4b8

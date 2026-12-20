---
schema: atelier.item
schema_version: 3
id: worldcrafter-z98y
title: Start a character or article on its sheet in the chosen folder
status: changes_requested
mission: worldcrafter-ncx2
labels: []
priority: medium
blocked_by:
- worldcrafter-m0mw
- worldcrafter-3oqu
implementers:
- thread:delegated-task:command%3Amcp%3A38ab21ea-325e-404d-93cf-3df792442ee4%3Adelegate-task%3A5f44300c-3e55-4692-8fd3-a5e209f212e7
- mcp:8a68f758-f2c4-4115-a4b8-de1ef162f891
ready: null
trivial: null
caused_by: null
created_at: 2026-12-20T11:50:39.775Z
---

## Goal

Let a writer start a character or Wiki article with one action and type immediately in its title.

## Done when

- [x] Replace the Cast character form and sidebar article form at all entry points, including World home and folder collections. Keep each existing kind reachable. Carry explicit kind, parent or root and inherited defaults. Verify repeated names and a moved or missing folder.
- [x] Open one kept article sheet with its title selected. Keep a usable untitled record if the writer moves away. Test Enter, immediate typing, drawer closing, no focus theft after navigating away and split panes. Ordinary navigation must not select the title.
- [x] Edit and clear the summary on the article sheet and verify its folder card. Preserve notes, authored aliases, tags, status, merge redirects and hidden links. Check a rejected save across tab changes.
- [x] Verify no duplicate identity or orphaned prose under double activation, storage failure, stale reads, retry and reload. Reuse the held-refresh checks from worldcrafter-m0mw. Respect reader restrictions.
- [x] Verify keyboard and phone use through 860px. Update PRODUCT.md and DESIGN.md and run `bun run check` in app.

## Scope

Use the Wiki commands, current article editor and title ownership. Keep unrelated event, question and contradiction forms. No automatic kind conversion or proposed AI edits.


## Report

New article on World home, folder collections, the Wiki toolbar and folder More now creates one real untitled record and opens a kept article sheet with its title selected once. Cast's Add character uses the same controller and explicitly creates a person. Choose article kind offers all ten existing kinds and distinguishes default filing, the current folder, another folder and explicit Wiki root. Folder identity survives moves, inherited suggestions are read from current storage, and a missing destination refuses the write instead of silently filing elsewhere. Prose remains lazy.

The creation controller locks duplicate activation across entry points. It retains the saved identity when the refresh fails or the writer leaves during a held write. Open saved article retries that identity; navigation during creation or reopening never takes focus back. Dismissing the notice keeps the record. Ordinary visits do not select the title. The existing title drafts and article prose ownership still share edits across panes.

Summary is an explicit Save and Discard field on the article sheet, shared per article across tabs and panes. Field commands preserve notes, authored aliases, tags, status, merge redirects, document ownership and canonical references hidden by Trash. Rejected writes retain input and newer typing outlasts an older held save. Summary drafts guard version checkout, world departure and unload. World home links back to unfinished summaries after tabs close; unavailable records offer copying and discarding, while storage commands refuse edits to records no longer active. A merge redirect still opens the heir and keeps the former article’s unfinished summary available for copying and discarding.

The temporary article form responsible for worldcrafter-3oqu/2-nh17.3 is gone. Optional kind choices cancel locally after destination changes, returning focus to their trigger inside the drawer. Page choices stay on their page. The remaining Wiki Move/Delete controls preserve their page-requested folder focus. The prior finding was not dropped or otherwise ruled on by this implementation.

Evidence:

- Updated existing Wiki, folder and Cast walkthroughs to create directly, name on Enter, move, rename and reload the same records. Tests cover inherited and explicit defaults, moved and missing folders, folder IDs that resemble choice values, repeated titles, all ten kinds and explicit root versus default destinations.
- Creation tests verify a kept untitled record after leaving, first typed title text, one-time selection, ordinary navigation, the initiating split pane, duplicate activation, failed writes and retry, failed refresh recovery, and no focus theft after departure during creation or reopening.
- Summary tests reject a real storage write, change tabs, share the refused draft in two panes, retry, inspect the stored folder card and clear the summary. Canonical author notes, aliases, tags, status, redirects, prose links, removal markers and hidden fact links are preserved. A stale-read test removes the article directly in storage before saving and verifies refusal plus recoverable input. A held-save test types newer text after switching tabs and verifies both saves in order. A merge-redirect regression follows the unfinished-summary link, verifies the heir and original draft together, and discards the draft without changing the redirect.
- Direct-created article tests reuse the deterministic first-link refresh barrier in held and failed modes, leave and reopen, type more prose, flush and reload. Each retains every word in exactly one article document. The existing first-keystroke and split-pane editor/mirror tests remain in the check suite. Reader controls and storage-level refusals are covered.
- Drawer tests at 320px and 860px verify creation closes the drawer with the title selected and both Escape and Cancel keep optional-choice focus inside the open drawer after editing placement. CSS gives creation, recovery, title and summary controls 44px touch targets through 860px and on coarse pointers. PRODUCT.md and DESIGN.md describe the delivered interactions.

Validation: the final app `bun run check` passed TypeScript, Biome (371 files) and all 2,496 tests across 129 files. The 36 article app tests pass. `git diff --check`, `atelier check`, `git diff --cached --check` and `atelier check --staged` passed. The 21 staged files are only this item, PRODUCT.md, DESIGN.md and the relevant app source and tests; there are no unstaged changes.

Limits: automated interaction tests use happy-dom, memory storage and editor transforms. Chromium geometry and native key dispatch are the lead's verification, as requested; physical phone behavior, IndexedDB scheduling, live sync and deployed service-worker behavior are not established here. No server, watch command, heavy build, deployment, merge, push or delegation was run. Independent review remains required before landing.

### Review fixes and keyboard trials

Add character reopened an earlier organization after the writer left during a delayed creation. The saved article offer now stays separate from new requests. Only a matching request after a failed read retries that identity. Ordinary visits and removal clear the offer. Leaving during recovery keeps the writer on the chosen page without reporting the saved record as missing.

The sidebar gave each of ten kinds as little as 17px in a single row and left New folder only 26px at 320px. Two columns now keep the kind labels separate, with New folder on its own row. Starting from the toolbar no longer returns focus to a closed menu. Disabling the focused button during a failed write left focus on the document body in Chromium. The triggers now retain focus and reject repeat activation during the write.

Seven regression checks failed on the first submission and passed after the fixes. They cover a different kind and destination after a failed refresh, removal before refresh or recovery, ordinary navigation, leaving during recovery, Cast after a delayed creation and the closed menu focus issue.

In disposable Chromium worlds at 320, 860 and 1,400 pixels:

- Started from World home, the Wiki toolbar, a nested folder and Cast. The selected title accepted the first character, Enter saved it, and reload reopened it without selecting the title. Double activation created one record. Leaving a held organization write preserved focus on World home. Add character then made a separate person in People.
- Created all ten kinds, alternating explicit root with a folder whose ID contains a slash, Unicode, spaces and URL punctuation. All ten survived reload without new prose. At 320px the kind buttons measured 111px wide in the toolbar and 99px in the folder menu. Measured creation controls met 44px in both dimensions across all three touch widths. Escape after changing placement returned focus to the local chooser. Also checked the layout at 1,410px with a fine pointer.
- Aborted writes from the Wiki toolbar, Cast, a folder page and a kind choice. Each left the writer on the relevant control for keyboard retry. A failed read after a successful creation reopened the saved identity. A rejected summary remained available through World home after closing the article. Retrying updated the folder card. Clearing and reloading preserved the original notes.
- Held the first prose link refresh, typed a second sentence and verified the document transaction committed both sentences before releasing the read. Reload returned both in the same linked document.

The final `bun run check` passed TypeScript, Biome and 2,502 tests across 129 files. Existing React act warnings remain in other suites. These local trials do not verify physical devices, live sync or deployed service workers.

### Responses

- 1-sw9j.1: fixed in 25a5157b11c630bb3cf6d11cdaf06a9fd010e125
- 1-sw9j.2: fixed in 25a5157b11c630bb3cf6d11cdaf06a9fd010e125

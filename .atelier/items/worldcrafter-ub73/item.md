---
schema: atelier.item
schema_version: 3
id: worldcrafter-ub73
title: See how many words are in this scene, chapter and book
status: changes_requested
mission: worldcrafter-ey1n
labels: []
priority: medium
blocked_by:
- worldcrafter-rub3
implementers:
- thread:delegated-task:command%3Amcp%3A628e6bde-8259-4035-b478-fb46cba7805c%3Adelegate-task%3Af4107da4-db9f-4cee-a079-eb769c0294e0
- thread:delegated-task:command%3Amcp%3A628e6bde-8259-4035-b478-fb46cba7805c%3Adelegate-task%3Aa9dd73c7-5c0b-45d3-b48a-5eada9219c70
- mcp:8a68f758-f2c4-4115-a4b8-de1ef162f891
ready: null
trivial: null
caused_by: null
created_at: 2026-12-21T18:42:41.272Z
---

## Goal

See the manuscript word count beside the scene, chapter or book being worked on. Explain each scope through actual membership, including zero-word plans and unfiled writing.

## Ready for review

- [x] Show a word count for a planned or written scene on its scene record, for written scene prose on the writing page, and on book and chapter pages. Use the shared workspace writing view. Opening a count must never create prose, write a record, start a request or initiate another scan per page.
- [x] Compare the four scopes with hand counts. Include repeated book, chapter and scene names, an empty chapter, a planned scene, direct book prose, an independent chapter and an unassigned scene. Match the actual active scene IDs on each page once, even for split groups and missing or conflicting parents. Keep the placement warning and telling order intact. Exclude all other writing.
- [x] Show the writer's live count across panes and the reader's saved count with access to refresh. Exercise typing, Undo, a change of alternative, a pending first link, a move, removal, restoration and reload. Preserve first-character entry, caret and selection, scene numbering and all four document tools. Keep counts off the rail.
- [x] Exercise singular, zero, approximate and incomplete counts. A missing or disputed scene body or interrupted generation affects its own scopes. An unrelated missing page must leave a complete scope usable. Distinguish unconfirmed recovery, unsaved writing and failed saves. While a closed document awaits save validation, show that the count is being checked on World home and affected pages. Reserve read failure advice for actual failures. Check read failure and retry without showing a previous total as current or naming hidden material.
- [x] Keep mirror count inspection mounted through pointerdown, focus and Refresh for writers and readers, while prose transfers, links and pane history still work. Isolate disclosure and Retry saves state on scene-record navigation. Disclose pending validation and real incomplete scenes together.
- [x] Reproduce typing before selectionchange and first composition with stale collapsed and expanded selections using the installed Slate handlers. Preserve following input, native replacement targets, Undo/Redo, links, selections and Android’s input-manager ownership without dependency changes or delays. Chromium probes and reruns remain with the mission lead.
- [x] Cover the scope calculation and mounted pages with tests. Check narrow layouts, long titles, keyboard and reader access. Update `PRODUCT.md` and `DESIGN.md`. Run `bun run check` in `app`.

## Scope

Use the shared service on the scene record, scene prose and container pages. Exercise repeated names, direct book scenes, empty chapters, missing parents and moves without double counting. Check incomplete totals, live and saved views, narrow widths, keyboard, readers and split panes. Preserve first typing, scene numbering, selection and toolbar geometry. Update product and design notes.

## Report

Scene records, scene prose and mirrors, and book and chapter pages now show their manuscript word count from the existing workspace writing view. A native disclosure explains the scope and provides Refresh and writer Retry saves. Its summary labels current or saved writing and shows unsaved or failed saves in reserved space. Count subscriptions stay outside the prose editor. Rendering or opening a count creates no prose, sessions, writes, requests or extra writing reads. The rail, scene numbering and four document tools keep their existing behavior.

`writingCount` selects active scenes by durable scene, document, book or chapter ID. It retains telling order and uses each scene's own assignments, including direct book scenes, independent chapters, plans and unassigned writing. It never sums chapter counts into a book. Completeness, approximation and save status belong to the selected scenes; unrelated missing articles, drafts or scenes leave complete scopes usable. World home retains its existing workspace-wide save status. Private notes, inactive alternatives and other non-manuscript writing do not contribute.

The hand fixture has two books called The Salt Light, four chapters called The Lamp, and scenes called Arrival. Its books contain 17 and 6 words, its first chapter 14, its empty chapter zero, its independent chapter two and its unassigned scene three, for 28 world words. Moving the four-word scene's book assignment while retaining its chapter gives book totals 13 and 10 and still 14 for that chapter. A direct scene with a missing chapter and split book runs retain their actual IDs once. Memory and fake IndexedDB tests cover those identities, moves, Trash, restoration and a saved reader reload.

A closed saved editor's pending version validation now has an explicit `WritingPage.checking` flag. World home and affected local counts withhold the old number and say Checking saved writing. They reserve read-failure advice for actual missing, invalid, disputed or unreadable content. Unrelated scopes stay complete. Existing recovery barriers, stale-read rejection, per-document save tickets and active-only privacy remain in force. Interrupted saved generation remains incomplete through reopen until a successful save and fresh ready read confirm it.

Validation before review round 1:

- Targeted count, workspace writing, World home, container, scene-check and stylesheet suites: 139 tests passed across six files, zero failures, 1,284 assertions. The full check additionally includes the final scoped-status regression test. New coverage checks actual listed IDs, no extra scans or writes while navigating and opening counts, reader Refresh, first-character entry during a held first link, selection and title/tool DOM identity, Undo, alternatives, both panes, singular/zero/approximate counts, long titles, missing and disputed bodies, generation recovery, pending validation on all four scopes, actual read failure/retry and failed-save recovery with local focus.
- The existing million-word fixture passed with zero full reads during twenty edits or six scheduled autosaves in single and split panes, including equal timestamps. The targeted run measured 221.7 ms initial projection, 18.2 ms for edits and 11.5 ms for saves, retaining 5,994 unchanged projections across saves. These local Bun timings are not browser latency guarantees.
- The required full app check with the specified temporary directory and 4 GiB heap passed TypeScript, Biome and all 4,042 tests across 161 files, with 254,901 assertions and zero failures. The broader suite emits React act warnings in existing app checks; it exits successfully.
- `git diff --check`, staged scope/diff inspection, `atelier check` and `atelier check --staged` pass. The staged scope is this item, the implementation and tests, PRODUCT.md, DESIGN.md and the shared writing contract. No private paths or external probes are included.

Limits: narrow-layout checks here verify wrapping, reserved status space and 44px summary/action rules, with mounted keyboard and reader tests. The mission lead owns independent Chromium trials and actual geometry at 320, 860 and 1,400 pixels. Physical phone, Safari, live sync and deployed workers remain untested. Full authoritative refreshes still read the library; merely opening a count does not. Find and manuscript download are not implemented. No independent review, merge, push, delegation, build, watch, live service, server or deployment was performed.

### Round 1 corrections and takeover

Took over the existing shared branch with `atelier start worldcrafter-ub73`.
All three findings in review 1-2366 hold. The fix-now responses will cite the
implementation commit; the deferred .3 record remains for the lead to settle.

Mirror count inspection now survives pointerdown and keyboard focus, including
Refresh, without moving the live editor or changing pane history. The existing
mirror-link exemption remains, and ordinary mirror prose still transfers the
one session. A scene record’s count is keyed by its scene ID so its open fold
and retained Retry saves state cannot leak to the next scene.

Pending validation and actual incomplete writing are independent conditions.
A mixed scope keeps Count incomplete or Manuscript total incomplete, explains
that some saved writing is still being checked and preserves failure advice
and each scene’s specific recovery. Pure checking retains its pending message
without read-failure advice. Tests combine checking with missing, invalid,
disputed and unfinished-generation bodies in books, chapters and World home.

The lead’s rapid Home/X/Y evidence identifies stale selection restoration in
Slate’s native input handler, also present before this item. The application’s
`InputSelectionPlugin` reconciles only ordinary cancelable insertText whose
single browser target agrees with the current DOM selection in the editor.
It runs before Slate captures the selection it might restore. It neither
cancels input nor replaces Slate’s insertion, link or history handling. The
lead then identified the same stale selection at the first compositionstart:
Slate’s composing-state render restored the old caret before the first IME
update, and an old expanded selection could delete unrelated prose. The
composition-start hook selects the current editor range before that render.
Both hooks skip Android; composing beforeinput, browser replacement targets
and IME updates retain Slate’s existing handling.

The native-input fixture runs in an isolated process, opts the DOM shim into
Slate’s native listener and withholds selectionchange to reproduce the event
ordering. It supplies browser DOM insertion and composition data that the shim
cannot perform. It checks immediate X then Y at start/end and selected ranges,
selection direction, a later selection change, Undo/Redo, existing links,
intentional replacement targets, first composition from stale collapsed and
expanded ranges, composing-input guards and Android’s separate ownership.
Negative controls disable only the relevant hook and reproduce each failure.
This is a permanent deterministic regression, not a claim to run a physical
IME in happy-dom.

Revision validation:

- The final targeted native-input, editor, count, workspace writing, World home,
  container, pane, scene-check and stylesheet suites passed: 198 tests across
  nine files, 1,632 assertions, zero failures.
- The required full `bun run check`, with the prescribed TMPDIR and 4 GiB heap,
  passed TypeScript, Biome (448 files) and all 4,061 tests across 162 files,
  with 255,109 assertions and zero failures. The test phase took 118.82 seconds.
- Staged scope/diff inspection, `git diff --check`, `git diff --cached --check`,
  `atelier check` and `atelier check --staged` pass. The staged scope is this
  item, the application fixes and regression fixtures, PRODUCT.md, DESIGN.md
  and the shared writing contract. It contains no private paths or lead probes.

The lead reported 72/72 rapid Home trials, 350 page checks and mirror, mixed
state and scene-switch trials passing on the working application before the
composition-start addition. The lead owns all Chromium probes and reruns,
including final composition, reload and link checks. Those probes were read
as evidence but were neither edited nor executed by this implementer.

Revision limits: real browser layout and IME, physical phones, Safari, live
sync and deployed workers are outside these local unit tests. No dependency
patch, retry, delay, weakened check, live service, model request, build, server,
watch, delegation, independent review, merge, push or deployment was used.

### Revision for round 3

The second review caught the opposite ordering of browser and editor updates.
With three inputs in one render batch, the second and third digits went to the
old caret. The mounted regression produced “Copper 321bells rang.” before
the fix. Both hooks now use Slate’s own `IS_NODE_MAP_DIRTY` check. They
leave the editor selection alone until the DOM reflects the edit.
The app directly declares the same `slate-dom` 0.124.0 that Plate already
uses, so the hooks share its map. No installed package, resolved version
or dependency source changed.

The mounted fixture checks text and caret after consecutive digits, X then
punctuation at the start, Backspace then typing, and Enter followed by typing
or composition. The same five sequences failed on the previous submission at
each of 320, 860 and 1,400 pixels in Chromium. All 15 passed with the guard.
These probes dispatch several input events before the DOM updates. They
check the browser target during dispatch and verify text and caret after
rendering. All 72 rapid Home and typing trials, 18 keyboard range changes,
18 simulated composition ranges and three editing and reload cycles with
links, Undo and Redo also passed.

The lead checked 350 page visits, six toolbar and caret layouts, six mirror
inspections, scene navigation, pending validation alongside missing writing,
and focus after retry. Removal took the 28-word manuscript to 24 words.
Restoring it returned the total to 28 after reload at each width. Three JSON
backups preserved the source documents and story records. The focused run
passed 198 tests across nine files. The full check passed TypeScript, Biome
and 4,061 tests across 162 files. These local trials cover simulated input in Chromium.
Physical keyboards and input methods, phones, Safari, live sync and deployed
workers remain unverified.

### Responses

- 1-2366.1: fixed in 8206607de5fc46e01a2b74c7f0d032d506647c10
- 1-2366.2: fixed in 8206607de5fc46e01a2b74c7f0d032d506647c10
- 2-zghw.3: fixed in 87982e586f05c4206f87dbd41328bcbc7899fe04

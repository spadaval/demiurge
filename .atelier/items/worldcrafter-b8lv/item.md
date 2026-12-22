---
schema: atelier.item
schema_version: 3
id: worldcrafter-b8lv
title: Open Find from the keyboard or phone and return to the right pane
status: in_review
mission: worldcrafter-ey1n
labels: []
priority: medium
blocked_by:
- worldcrafter-sgwl
implementers:
- thread:delegated-task:command%3Amcp%3A354ebab4-9066-4e80-b4e2-ee427693359d%3Adelegate-task%3Af156b648-b51e-42ac-b3f9-3cb3ce11824f
- thread:delegated-task:command%3Amcp%3A79d7d17c-c533-48b4-b713-98e8259eaa83%3Adelegate-task%3Ae381c233-5dbf-4159-86a3-b7ab20b7c380
- mcp:8a68f758-f2c4-4115-a4b8-de1ef162f891
ready: null
trivial: null
caused_by: null
created_at: 2026-12-21T18:42:51.760Z
---

## Goal

Open Find from prose or elsewhere by keyboard and from a narrow phone without a keyboard. Open the intended result, or cancel and resume writing with the same selection.

## Ready for review

- [x] Give writers and readers one workspace Find dialog. Command+K, Control+K and a labelled control visible with the drawer closed open it. Preserve explicit links, other shortcuts, existing dialogs, composition and preview tabs. Test with the drawer open too.
- [x] Support keyboard selection, activation, touch, pagination and Escape. Command/Control+Enter works from the query or a focused result; plain Enter/Space keeps native button activation without composition or duplicate opens. Keep the active result visible. On cancel restore the invoking control or the original editor range, including its direction, without changing the text. Test established selections and rapid focus followed by selection and shortcut separately. Check the next keystroke. Keep controls reachable at 320, 860 and 1,400 pixels with 44px touch targets on narrow screens and coarse pointers.
- [x] Use the [Find service](../../../docs/rebuild/find.md) for ranked results, locations and highlights. Cover every target kind, plans, repeated names, legacy aliases and escaped IDs. Distinguish blank input, no matches, incomplete results, pending checks, failed saves and failed reads. Offer Refresh and distinguish the saved reader view. Never render hidden text, raw source ranges or snippets as HTML. Keep searches out of URLs, storage and external calls.
- [x] Follow workspace navigation for preview, pinned tabs, Back, Forward and opening beside when space permits. Recheck the result before opening. Handle edits, moves, Trash, closed or replaced dialogs, changed queries, failed or delayed reads and repeated activation during that check without opening a stale page or stealing focus. Assert both panes' active tabs, preview and pin state and visible content immediately after opening beside, including just-edited prose, readers, existing splits and three panes. Exercise same-tab opens, Back/Forward without duplicate history, delayed checks across pane/layout changes, virtual Find clicks into unfocused panes, a merged layout and switching worlds.
- [x] Update PRODUCT.md and DESIGN.md with the entry points, result coverage, privacy limits, keyboard and focus behavior. Add mounted regression tests and run `bun run check` in `app`. Record test evidence, integration checks still needed and owner judgments about relevance and density.

## Scope

Use the search service and existing tab, route and pane rules. Cover Escape, IME, keyboard traversal, touch targets, returning from results, readers, no matches, unreadable data, split panes, Back and stale results. Check the fast initial focus case from decisions.md separately from an established selection. Preserve other shortcuts, explicit links and existing dialogs. Update product and design notes.

## Report

Find is reachable from every pane header and by Command+K or Control+K for
writers and readers. Opening closes the phone drawer without pinning the current
preview. The native modal uses ranked safe service hits, labelled locations,
text-and-mark extracts, 50-row pages, keyboard traversal, touch actions and
closed scope/problem disclosures. Refresh survives failed reads. Blank, complete
zero, incomplete zero, checking, saved-reader, unsaved and failed-save states
have distinct feedback.

Activation uses the service's fresh ownership check and a cancellable attempt
identity. Query changes, Refresh, Escape, disposal and a replaced workspace make
late callbacks inert; a repeated activation does not start another read. It uses
the invoking pane and latest Beside layout, including a merged strip. The modal
closes before navigation is published. Navigation and the pane handoff share
one synchronous React flush, with navigation started first to retain the
previous history entry. URL synchronization sees the intended
destination pane rather than replacing the source preview first. Opening
focuses the destination pane. No raw editor range is rendered or navigated to.

Cancellation captures the browser Selection at opening, preserves direction,
and retains Slate's newer selection when an edit still awaits render. Restoration
reads the dirty DOM flag before selecting, so changed or cleared selections
regain synchronous DOM endpoints without mapping unrendered text. A transforming
range reference follows intervening operations. Direct focus and
explicit DOM endpoints avoid deferred focus retries. The next native input
replaces exactly the original selected text. A hidden drawer control returns
to the visible sidebar opener. The unused floating-link chord is unbound;
explicit link actions, other shortcuts and composition retain their behavior.
The independent pre-existing arrow-key item worldcrafter-plnj is unchanged.

Takeover after review 1-ooem:

The lead requested a fresh implementer after the review and independent
Chromium trials reproduced source-pane corruption at submitted 40b5893345d4,
on World home and just-edited prose. I read the lead's blocker record at
`/tmp/authoring-basics-trials/dialog1-blocker.txt` without running or editing
any integration scripts. The review's three findings hold: the intermediate
URL publication replaced the source pane; selecting before reading the dirty
flag suppressed synchronous range restoration; and virtual Find clicks used
the previously focused pane. All three are addressed in this revision, along
with modified Enter on a focused result. Each button records its own pane and
return control; keyboard invocation records the focused pane. Composition is
guarded before native row activation, and pending checks accept one activation.

Evidence for this revision:

- The five targeted suites passed: 148 tests in 9.38 seconds. They cover Unicode matching, the Find service, mounted dialog and
  pane navigation, and native editor input. The dialog suite has 55 tests.
- Source and destination tabs are asserted independently for writers and
  readers, home/preview/pinned pages, existing splits and three panes. Checks
  include actual rendered source prose, just-edited text, unchanged session and
  saved content, target preview replacement versus pinned retention, Back and
  Forward, same-tab history deduplication, delayed reads with a changed source
  page or focus, and a resize while activation is held. A merged strip keeps
  its saved panes and widens back after Back/Forward. The test supplies the
  media-query change event happy-dom omits after resubscription; it does not
  alter production media handling.
- Modified Enter is tested with both modifiers on a focused non-first result,
  with a held ownership read, repeated keys and clicks, IME flags, key code 229
  and composition lifecycle. Plain Enter/Space keeps native default handling;
  the DOM shim supplies the browser's resulting native click.
- The isolated native-input fixture now covers 54 combinations of established
  versus rapid focus, directional ranges and carets, unchanged/moved/cleared
  Slate selections, and 320/860/1,400px widths. Each cancels and types
  immediately. Separate changed/cleared cases make stale DOM conversion throw
  during an unrendered text edit, then verify immediate input after render.
- Temporarily restoring the pre-fix production files made all five selected
  regressions fail: writer and reader source preservation, virtual Find click,
  focused-row key handling and moved/cleared native selection. The fixed files
  were restored before targeted and full verification.

- Full check passed with the requested command in app:
  `TMPDIR=$HOME/.cache/demiurge-ncx2.Nc6vGpIY NODE_OPTIONS=--max-old-space-size=4096 bun run check`.
  TypeScript and Biome passed (467 files). All 4,425 tests across 168 files
  passed with 258,341 assertions in 139.91 seconds; none were skipped.
- The staged revision contains only the item record, Find dialog/focus code,
  its mounted/native-input tests, PRODUCT.md, DESIGN.md and the Find contract.
  `git diff --cached --check`, `atelier check --staged` and `atelier check`
  passed. There are no component descriptors to update.

Integration and judgment limits:

The mission lead owns independent Chromium trials; none were run or edited by
this implementer. The native-input fixture uses its existing Bun-test child
entry point. Direct standalone Bun without NODE_ENV=test selected TanStack
Router's server export and failed at router._rendered before mounting. DOM-shim viewport tests do not establish actual 44px geometry,
320px overflow, native modal focus trapping, assistive-technology announcements
or browser selection scheduling. Physical phones, Safari, live sync and deployed
workers remain untested. Relevance and density need owner judgment. No live
models/services, dev servers, builds, deployment, delegation, review, merge or
push were used. PRODUCT.md, DESIGN.md and the Find contract document the behavior.

The final selectors and key behavior for the lead are in
[Dialog and keyboard](../../../docs/rebuild/find.md#dialog-and-keyboard):
`.find-trigger`; `dialog.find-dialog[open]`; `.find-query input[type=search]`;
`.find-results .find-result` and `[aria-current=true]`; `.find-result mark`;
`.find-status`; `.find-problems summary`; `.find-help summary`;
`nav[aria-label="Result pages"]`; and `[aria-label="Close Find"]`.
Use arrows in the query/results, Enter to open, Escape to cancel, Tab for native
controls, Command/Control+Enter or modified row click for beside, and Open beside
for touch. Refresh, Previous and Next have their visible accessible names.

### Back after a virtual click

I took over after the second approval because Chromium exposed a further
history problem at ca89241987c7. A virtual click on the first pane’s Find
button opened the result in that pane, but Back showed the second pane’s
scene. Choosing that scene itself added no history entry. The router still
had the second pane’s URL when the result opened.

In 4f06bf54 the button focuses its pane as Find opens. The router can now
record the starting page before the writer chooses a result. Keyboard
invocation still uses the focused pane. Both new mounted tests failed on
the prior code and passed with the fix. They check Back, Forward, history
length and the other pane’s tabs.

- All 150 focused tests passed. The full app check passed TypeScript, Biome
  and 4,427 tests across 168 files. React act warnings remain in unrelated
  suites. The focused run emitted none.
- In local Chromium, both virtual click history cases passed. All five
  ways of opening beside kept the edited source scene visible. Three-pane
  writer and reader trials kept both unaffected panes intact.
- At 320, 860 and 1,400 pixels, the trials checked 46 queries and 26
  destinations per width. All 24 cancellation cases restored the original
  range or caret and the next two characters landed as expected. Separate
  checks verified immediate backward selections when Slate’s selection had
  changed or cleared. The trials also covered keyboard and simulated touch,
  interrupted reads, stale hits, failed saves, alternatives, two worlds,
  five incomplete data cases and 1,000 hits across 20 pages.
- In newly created worlds, Find followed article removal and restoration.
  It excluded Scratchpad text and pending changes, then found the character
  and place after approval. The scene, chapter, book and world each showed
  four words, matching the downloaded scene prose.

These trials used local data and a simulated provider. Physical phones,
assistive technology, Safari, live sync and deployed workers remain untested.
Result relevance and density remain for the owner to judge.

### Responses

- 1-ooem.1: fixed in c19c8e04c113c8215ce93b46bd15a91dbe295c43

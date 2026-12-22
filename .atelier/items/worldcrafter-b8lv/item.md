---
schema: atelier.item
schema_version: 3
id: worldcrafter-b8lv
title: Open Find from the keyboard or phone and return to the right pane
status: changes_requested
mission: worldcrafter-ey1n
labels: []
priority: medium
blocked_by:
- worldcrafter-sgwl
implementers:
- thread:delegated-task:command%3Amcp%3A354ebab4-9066-4e80-b4e2-ee427693359d%3Adelegate-task%3Af156b648-b51e-42ac-b3f9-3cb3ce11824f
- thread:delegated-task:command%3Amcp%3A79d7d17c-c533-48b4-b713-98e8259eaa83%3Adelegate-task%3Ae381c233-5dbf-4159-86a3-b7ab20b7c380
ready: null
trivial: null
caused_by: null
created_at: 2026-12-21T18:42:51.760Z
---

## Goal

Open Find from prose or elsewhere by keyboard and from a narrow phone without a keyboard. Open the intended result, or cancel and resume writing with the same selection.

## Ready for review

- [x] Give writers and readers one workspace Find dialog. Command+K, Control+K and a labelled control visible with the drawer closed open it. Preserve explicit links, other shortcuts, existing dialogs, composition and preview tabs. Test with the drawer open too.
- [x] Support keyboard selection, activation, touch, pagination and Escape. Keep the active result visible. On cancel restore the invoking control or the original editor range, including its direction, without changing the text. Test established selections and rapid focus followed by selection and shortcut separately. Check the next keystroke. Keep controls reachable at 320, 860 and 1,400 pixels with 44px touch targets on narrow screens and coarse pointers.
- [x] Use the [Find service](../../../docs/rebuild/find.md) for ranked results, locations and highlights. Cover every target kind, plans, repeated names, legacy aliases and escaped IDs. Distinguish blank input, no matches, incomplete results, pending checks, failed saves and failed reads. Offer Refresh and distinguish the saved reader view. Never render hidden text, raw source ranges or snippets as HTML. Keep searches out of URLs, storage and external calls.
- [x] Follow workspace navigation for preview, pinned tabs, Back, Forward and opening beside when space permits. Recheck the result before opening. Handle edits, moves, Trash, closed or replaced dialogs, changed queries, failed or delayed reads and repeated activation during that check without opening a stale page or stealing focus. Exercise split panes, a merged layout, readers and switching worlds.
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
the invoking pane and latest Beside layout, including a merged strip. Navigation
starts before tab commands so Back retains the previous destination. Opening
focuses the destination pane. No raw editor range is rendered or navigated to.

Cancellation captures the browser Selection at opening, preserves direction,
and retains Slate's newer selection when an edit still awaits render. A
transforming range reference follows intervening operations. Direct focus and
explicit DOM endpoints avoid deferred focus retries. The next native input
replaces exactly the original selected text. A hidden drawer control returns
to the visible sidebar opener. The unused floating-link chord is unbound;
explicit link actions, other shortcuts and composition retain their behavior.
The independent pre-existing arrow-key item worldcrafter-plnj is unchanged.

Evidence:

- Seven focused suites passed: 159 tests and 931 assertions in 6.90 seconds.
  They cover the dialog, navigation routes, panes, native editor input, document
  links, Find service and Unicode matching. The final expanded dialog suite
  passed 35 tests and 260 assertions in 3.73 seconds.
- The permanent native-input fixture exercises 18 combinations of established
  versus rapid focus, forward/backward selection and caret, at 320, 860 and
  1,400 pixels, plus an unrendered edit. It cancels and types immediately. No
  sleep is used to establish the selection.
- Mounted tests cover every target route, plans without prose creation, repeated
  locations, authored/legacy aliases, escaped IDs and the string true, escaped
  markup, excluded private sentinels, bounded pagination, pending/failed reads,
  failed-save live text, reader recovery without writes, delayed/repeated checks,
  query/Refresh/close/unmount cancellation, edits/moves/Trash, split and merged
  layouts, world replacement and Back/Forward. Query-only work adds no reads or
  writes; injected fetch refuses external calls.
- Full check passed with the requested command in app:
  `TMPDIR=$HOME/.cache/demiurge-ncx2.Nc6vGpIY NODE_OPTIONS=--max-old-space-size=4096 bun run check`.
  TypeScript and Biome passed (467 files); all 4,405 tests across 168 files passed
  with 258,061 assertions in 136.29 seconds. No tests were skipped.
- The staged scope contains only the item record, Find implementation and tests,
  shell wiring, the link chord option and the three product/contract documents.
  `git diff --cached --check`, `atelier check --staged` and `atelier check` passed.
  There are no component descriptors to update.

Integration and judgment limits:

The mission lead owns independent Chromium trials; none were run or edited by
this implementer. DOM-shim viewport tests do not establish actual 44px geometry,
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

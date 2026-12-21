---
schema: atelier.item
schema_version: 3
id: worldcrafter-vfow
title: Keep the first letter in place and track passage anchors without opening tools
status: changes_requested
mission: worldcrafter-b62u
labels: []
priority: medium
blocked_by: []
implementers:
- thread:delegated-task:command%3Amcp%3Afea14243-1bf8-4ff6-9b4f-7c2edb33c10f%3Adelegate-task%3A116ade2c-c884-4007-babd-fc10099bfb63
- thread:delegated-task:command%3Amcp%3A18e400bb-dd99-424e-b9dd-60ceccee075e%3Adelegate-task%3A488c3b1a-e1c1-4431-b6fc-d35c2360eb69
ready: null
trivial: null
caused_by: null
created_at: 2026-12-21T10:58:17.186Z
---

## Goal

A writer can start an article and keep typing without the first save shifting the text. Beat assignments and alternatives follow edits even if DocumentTools never renders.

## Ready for review

Implementation readiness is complete. Per the implementation assignment, the
lead runs the local Chromium position and keyboard trials and arranges the
independent review. The checked lines below do not claim those browser trials
have already passed; their exact remaining checks are in the Report.

- [x] Compare caret and prose positions before, during and after first save, delayed ownership refresh, failure and retry at 320, 860 and desktop widths. Keep focus, selection and all typed words in one document. Check long titles, both split orders, the mirror and the read-only view.
- [x] With no toolbar mounted, delay the annotation read, split and join paragraphs, undo and redo, save and reopen. Verify beat inheritance, block and inline alternatives, one observer per writable session and cleanup after release. Exercise the first article editor handoff, read failure and a document with no annotations.
- [x] Keep Outline & versions, Write & revise, Links & citations and Bookkeeping keyboard reachable without crowding out Night Edition. Update PRODUCT.md and DESIGN.md.
- [x] Run `bun run check` in app.

## Scope

Article layout and passage tracking for editable documents. No new document on merely opening an article, no change to stored anchor formats or Scratchpad tools.

## Report

First-save article controls now occupy the same space before typing and after
session adoption. Passage anchors and alternatives follow the writable document
session without depending on DocumentTools mounting.

### Causes and changes

- The article inserted DocumentTools only after its first document session
  opened. At narrow widths it inserted the save-status line too. Both now
  render before the first keystroke, with the tools disabled until there is a
  session. The same editor, toolbar and status elements survive adoption.
  Existing apparatus typography, hairlines, wrapping and the narrow two-column
  arrangement remain. Errors stay below the writing. Opening alone still
  creates no document; mirrors and readers have no writable toolbar.
- Passage tracking previously started in a toolbar effect. It now starts once
  with each writable non-Scratchpad session, including an adopted article
  editor, and detaches on session disposal. Slow annotation reads previously
  left the hooks consulting an empty anchor map. The hooks now retain ordered
  semantic transitions and source paragraph IDs, then resolve inheritance,
  branch scopes and inline edits against the loaded annotations.
- A document save waits for annotation preparation before capturing prose and
  sidecars in one batch. A failed read keeps writing unsaved and preserves the
  stored document and annotations. The next save uses the ordinary save retry
  path to read metadata again and replay the retained transitions. Passage
  commands also refuse to overwrite data after a failed read.
- Backspace next to an empty paragraph uses remove_node rather than merge_node.
  Its removal and history insertion now notify the same boundary tracker, so
  an alternative does not retain a missing empty paragraph in its scope.
  Stored annotation formats are unchanged.

### Evidence

- The lead supplied the 0283648 Chromium baseline: the first save moved prose
  and caret 115.89, 59.30 and 42.30 pixels at 320, 860 and 1400 pixels. The lead
  also reproduced lost split anchors in memory and fake IndexedDB with no
  controller requested or with the annotation read held. The causes above
  match those source paths. These baseline trials were not rerun by this
  implementation agent.
- passage-lifetime.test.ts adds 84 cases across memory and fake IndexedDB.
  No tool/controller is requested during the writing sessions in its split
  matrix. It covers ordinary and held reads, offsets 0/5/12, joins including
  empty paragraphs, undo/redo, immediate flush and reopen; block and inline
  reading edits and switches; failed reads and recovery; offered editor
  adoption; two holds sharing one observer; final release and late-read
  cleanup; readers; and documents with no annotations.
- article.app.test.tsx checks toolbar/status identity before, during and after
  a held first save and session load. A new two-aborted-write case keeps focus,
  selection, one editor and all words under a long title through retry. It
  checks the four native buttons' focusability and expanded panel targets.
  Existing cases cover delayed/failed ownership refresh, both split orders,
  mirrors, read-only browsing, first-save failures and no document on open.
- Focused command: bun test src/app/passage-lifetime.test.ts
  src/app/article.app.test.tsx src/app/passages.test.ts. Result: 182 pass,
  0 fail, 1130 assertions.
- Full app check passed: TypeScript, Biome (413 files), and 3550 tests across
  148 files, with 0 failures. It ran in app with the assigned TMPDIR
  ($HOME/.cache/demiurge-ncx2.Nc6vGpIY) and
  NODE_OPTIONS=--max-old-space-size=4096. The local check log is
  $TMPDIR/worldcrafter-vfow-check.log. No check was skipped.
- git diff --check and atelier check passed. Staged record/component
  validation and the staged diff were checked before committing.

### Limits and next reviewer task

The DOM harness verifies persistence, focus, selection and stable elements; it
cannot measure browser layout or prove physical keyboard behavior. Local
Chromium measurements at 320, 860 and 1400 pixels, real Tab/Enter/Space use,
Night Edition density and long-title wrapping still belong to the lead's
browser trials. No browser, server, watch, build, deployment, external service,
independent reviewer, merge or push was started here. worldcrafter-bdml and
worldcrafter-61he were left for their separate scopes.

Next reviewer: in a fresh thread run atelier review worldcrafter-vfow. Inspect
session-start tracking, deferred transitions, save preparation, read failure
and disposal against the durable anchor/alternative tests. Check empty-node
joins and their inverse history path, atomic prose/sidecar writes, optional
annotations, read-only and Scratchpad behavior. Use the lead's browser trials
to compare both paragraph and caret coordinates before/during/after first
save, delayed ownership refresh and failure/retry at all three widths. Repeat
with long titles, both split orders, mirrors and readers. Confirm the four
tools work by keyboard without crowding the writing. Only then decide whether
the mission's first-save and anchor goals are met; record the independent
verdict through Atelier. No review verdict is asserted by this report.

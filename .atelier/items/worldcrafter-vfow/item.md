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

The lead reported 14/14 first-submission Chromium layout trials, 6/6 keyboard
trials and 60/60 anchor/alternative checks passing before its eight additional
neighbour probes failed. Round 2 needs the lead's browser reruns and a fresh
independent review. The checked lines below record implementation readiness;
they do not assert those round 2 trials have passed.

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
- Backspace next to an empty paragraph can use remove_node rather than
  merge_node. Round 1 incorrectly fabricated merge/split events for empty-node
  removal/insertion. Round 2 records empty removal explicitly and stores
  scope ownership before and after each Slate history batch. Undo/Redo restore
  those exact scopes, including inline offsets and tracked text. A delayed
  annotation read fills the same history tokens through ordered replay.
  These snapshots live in memory on bounded editor history, with scope data
  in a controller WeakMap; stored annotation formats are unchanged.
- Block version replacements now use the same replacement guard as inline
  switches. Their internal operations, and their Undo/Redo, do not infer
  ownership or beat inheritance from neighbouring paragraphs. The existing
  explicit version transitions still restore scopes and beat assignments.
- Disabled article controls omit aria-controls until their panel elements
  exist. Enabled controls continue to name their real panels.

### First-submission evidence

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

### Round 2 evidence

- Confirmed all three cases in 1-re1v.1 with regression tests before changing
  the implementation. The initial 40-case matrix failed in every case. This
  also confirmed both sides of the lead's unrelated-blank reproduction across
  memory/fake IndexedDB, ordinary/held annotation reads, live/reloaded sessions
  and Undo or Undo/Redo/Undo.
- passage-boundaries.test.ts now has 60 regressions. In addition to the
  unrelated blank before/after the reading, it tests a blank actually split
  from the branch at offset 0 or the end, removal of the branch's trailing
  blank before unrelated prose, and adjacent branches switching to/from
  readings containing blanks. It checks exact scopes, independent text in
  both readings, beat preservation, Undo/Redo and save/reopen. These new cases
  run alongside the original lifetime and first-save tests.
- The focused four-file suite passed: 242 tests, 0 failures, 1467 assertions.
  The first-save, delayed load, read-failure recovery, beat inheritance,
  session adoption, shared observer, release and late-read cleanup tests pass.
- The lead's unchanged /tmp/b62u-trials/neighbor.test.ts passed all eight
  probes against this implementation (memory/fake IndexedDB, blank before
  and after, with/without reload). It was executed read-only and not copied
  into the repository. Log: $TMPDIR/worldcrafter-vfow-neighbor-check.log.
- Full round 2 `bun run check` passed with the assigned TMPDIR and
  NODE_OPTIONS: TypeScript, Biome (414 files), 3610 tests across 149 files,
  0 failures and 236865 assertions. Log:
  $TMPDIR/worldcrafter-vfow-round2-check.log. No check was skipped.
- git diff --check, atelier check and atelier check --staged passed; the eight
  staged files and their diff were checked before committing.
- PRODUCT.md describes independent neighbour paragraphs through history and
  reopening. DESIGN.md states when first-article controls reference panels.
  1-re1v.2 is implemented and covered by the pre-session DOM assertion; its
  deferred settlement remains with the lead.

### Limits and next reviewer task

No round 2 browser trial was run here. The DOM harness cannot measure browser
layout or prove physical keyboard behavior. No server, watch, build,
deployment, external service, delegation, review, merge, push or bypass was
started. worldcrafter-bdml and worldcrafter-61he remain separate scopes.

Next reviewer: in a fresh thread run `atelier review worldcrafter-vfow` for
round 2. Reproduce all three 1-re1v.1 cases and inspect the full history-batch
scope snapshots, empty removal, ordered delayed replay and version replacement
guard. Check both unrelated blank positions with the lead's exact sequence:
Storm front. to Windy front., reopen, Backspace at the second paragraph's
start, Undo, type Independent. into the restored blank, save, reload, Restore
original, then switch back. Independent. must stay outside the reading and
keep its original position on both readings. Contrast with genuine branch
splits at the start and end, whose blanks belong to the alternative. Repeat
Undo/Redo, ordinary/held annotation reads, adjacent branches and memory/fake
IndexedDB; confirm the frozen Original, beat assignments and cleanup remain
intact. Confirm disabled controls omit aria-controls and enabled targets
exist. Use the lead's Chromium reruns at 320/860/1400 for first save, long
titles, delayed ownership refresh, failure/retry, both pane orders, mirrors,
readers and keyboard access before judging the mission's goals. Record the
independent verdict through Atelier; no verdict is asserted here.

### Responses

- 1-re1v.1: fixed in 9986bf3a0e4654f642cabe368fce5cb4a2a39444

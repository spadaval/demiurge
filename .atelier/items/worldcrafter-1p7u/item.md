---
schema: atelier.item
schema_version: 3
id: worldcrafter-1p7u
title: Outline empty chapters and start prose on planned scenes
status: changes_requested
mission: worldcrafter-o2wm
labels: []
priority: medium
blocked_by:
- worldcrafter-rlne
implementers:
- thread:delegated-task:command%3Amcp%3A38ab21ea-325e-404d-93cf-3df792442ee4%3Adelegate-task%3Afae8b45a-e670-46ca-a613-557d24f01f55
- mcp:8a68f758-f2c4-4115-a4b8-de1ef162f891
ready: null
trivial: null
caused_by: null
created_at: 2026-12-20T05:03:37.978Z
---

## Goal

Let writers create, move and rename empty books and chapters, see planned scenes and begin prose in place.

## Done when

- [x] Use persistent container IDs for folds. Load old sidebar keys safely and verify that renaming or inserting a book cannot toggle a different same-titled book or chapter.
- [x] Test three empty chapters, repeated titles, unassigned scenes, first-save failures and duplicate opens. Preserve one document identity through first prose.
- [x] Verify independent folds and consistent scene numbering against worldcrafter-4uym and worldcrafter-zqqn, including old saved keys. Record overlap and settle only demonstrated results.
- [x] Check keyboard use and narrow widths through 860px. Update PRODUCT.md and DESIGN.md.

## Scope

Leave full overview pages and new navigation to the next mission.

## Report

Writers can outline empty books and chapters, place planned scenes and start their
prose offline from the manuscript. Plan creates a book, chapter or planned scene.
Each row's Edit form renames or moves it. Name and placement use the shared story
commands in one atomic save, including populated container ranges. Invalid moves
leave the name and placement unchanged and explain the refusal in the form.
Empty containers and planned scenes stay visible. No overview page or navigation
redesign was added.

Start writing opens the existing scene's one document. The serialized storage
operation returns an existing owner or saves its new document and link together;
it refuses an occupied candidate document ID. The manuscript reserves an ID
before asynchronous work, coalesces duplicate starts, retains a successful link
before the bible refresh and retries failed session opens against the same owner.
It also projects that committed link into the manuscript while the bible read is
pending. The editor opens after the initial commit, then normal document sessions
own typing and autosave. Viewing a plan creates nothing.

This deliberately avoids the first-draft handoff involved in worldcrafter-m0mw.
The held-refresh regression opens first prose, types Original., flushes, closes
and reopens before the bible refresh, types Stranded., releases the read and
flushes. Reloading retains Original.Stranded. in one document, and pending typing
counts as unsaved until stored. The article implementation was not changed and
worldcrafter-m0mw remains for its owner.

Placement now retains an anchor when membership changes in place and it is still
valid under the empty sibling's parent. Regressions cover the reported root
chapter change and clear, root assignment to a new book by title, and book-direct
assignment to an empty chapter. The existing cross-book, deletion, whole-range,
last-scene and split protections still pass. Filling the middle of three empty
chapters or books also keeps preceding empty siblings before the newly populated
run and following siblings after it. These results cover the associated deferred
finding worldcrafter-rlne/3-e00j.1 for the lead to settle after review.

Fold keys use container kind and persistent ID. The browser key remains
`worldcrafter:<world>:sidebar`. Ambiguous old title-based tree keys are dropped;
section folds and sidebar visibility remain readable. A regression loads those
old keys, builds One, Two, One with same-titled chapters, folds them independently,
renames and inserts a book, and reloads. This demonstrates the requested overlap
with worldcrafter-4uym.

One manuscript projection numbers every scene, including planned rows and empty
chapters. Blank-titled chapters still count. Tabs, margins, scene sheets, article
backlinks, Timeline references and Reader-Order use those numbers. Reader-question
links include titles where numbers repeat across books. The two-chapter backlink
regression checks the sidebar number and confirms first prose does not change it.
This demonstrates the requested overlap with worldcrafter-zqqn. No overlapping
backlog item was closed or deferred finding settled in this implementation.

Validation:

- `cd app && bun run check` passed TypeScript, Biome (346 files, no warnings)
  and 2,277 tests across 122 files with zero failures. The final targeted run
  passed 52 tests in the manuscript, sidebar, first-prose and placement suites.
  All 30 inspector tests also pass with the shared numbers. The final sidebar
  run passed 21 tests, including moving an empty book after another at the end.
- The focused app tests exercise native labelled form fields, form submission,
  initial title focus, Escape cancellation and focus return at 375, 600 and 860px.
  They create three empty chapters, place a planned scene in the middle one and
  save first prose on that same scene. They also move and rename empty and
  populated books and chapters, preserve unassigned rows, and verify read-only
  browsing without creation, move or prose actions.
- Failure regressions cover first batch failure, stable retry IDs, a successful
  commit followed by a failed open, competing storage starts and refused atomic
  multi-command forms. The paused bible read is independent of document loading.
- Chronology keeps 32px scene and container rows, stable scene IDs for points,
  story event placement and the existing flashback and legacy timeline fallback.
  The compatibility suite exercises historical files, memory and IndexedDB,
  checkpoints and bundles, CLI, agent, demo and lighthouse without schema changes.
- PRODUCT.md, DESIGN.md and docs/rebuild/manuscript-containers.md describe the
  delivered behavior and numbering decision.
- `atelier check`, `atelier check --staged`, `git diff --check`,
  `git diff --cached --check` and staged Biome checks passed. A final separate
  TypeScript check also passed after the last source edit.

Limits: narrow-width interaction evidence is from the DOM harness and constrained
sidebar CSS, not a rendered browser layout trial. The lead owns further Chromium
trials, independent review, overlap settlement and landing. No live cross-device
sync, device-wipe recovery or visual judgment is claimed. No server, watch,
heavy build, deployment, push, merge, delegation or backlog closure was performed.

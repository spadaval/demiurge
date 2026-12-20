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

### Lead verification after round 1

I took over after review to fix empty sibling placement and two discrepancies
between the displayed outline and saved order. All three placement regressions
failed before the fix. Filling a container at its original boundary now splits
its empty peers around the new run. Filling it elsewhere leaves those peers
behind. Compare positions after extracting the moving scenes so an appended
scene can still fill a container at the end. A synthetic trial varied four
empty siblings, five boundaries, the source and destination of a direct scene
and the chosen sibling across books, root chapters and chapters in a book.
All 960 cases kept the expected order after serialization. The four in-place
cases from worldcrafter-rlne/3-e00j.1 passed, as did the prior 3,655 move and
25,585 move-then-remove checks.

A split book or chapter could show A, C, B for the stored sequence A, B, C.
When assignments conflict, the sidebar now explains why it temporarily lists
scenes in telling order without headings. No data is rewritten. A synthetic
four-scene trial varied three book choices and four chapter choices per scene,
including missing parents. All 20,736 combinations now show each scene once in
order. All 1,940 combinations accepted by containerProblem also passed before
the change. These inputs model conflicting or partial records locally.

Chromium showed the chapter selector numbering a moved chapter by storage order.
Both parent selectors now use outline order. At 320, 375, 440, 441, 768, 860
and 1,410 CSS pixels, the trial created a book and three empty chapters, renamed
and moved the third to the middle, and reloaded. The menu matched the sidebar.
Escape restored focus to Plan. The form fit without horizontal scrolling.
Double-clicking Start writing on the middle chapter's planned scene opened one
document numbered 2.1. The text survived leaving for import and returning.

With the Lighthouse backup, aborting both the first save and the automatic
retry left Quiet unlinked and existing documents intact. Keying the action by
scene kept its error off Arrival. Returning to Quiet and retrying committed
one document under the original candidate ID. A second, read-only tab could
fold same-titled books independently and had no creation or editing controls.
An unfinished plan blocked departure and remained editable after dismissal.

These were isolated Chromium contexts with local test inputs, no deployed
service worker or live sync. Physical phones and visual judgment remain
unverified.

After these changes, `cd app && bun run check` passed TypeScript, Biome and
2,281 tests across 122 files.

### Responses

- 1-c0eo.1: fixed in 1789e0af9e7b9ea6a0b0e0e7fd456e46bd69c8c2
- 2-7lit.2: fixed in d7f5b8da698a52da5153b5093dd6a69a2cc192a6
- 2-7lit.3: fixed in d7f5b8da698a52da5153b5093dd6a69a2cc192a6

### Lead verification after round 2

Both new regressions failed on the second submission. The same scene index
can become the middle of an earlier chapter. In that case an empty heading
can no longer stay anchored there. The move now advances it past the run.
A chapter losing its last scene also participates in sibling ordering when
another chapter gains its first. Chapter placement compares offsets within
the parent book, so a previously empty book keeps its chapters in order even
when it gains its first scene elsewhere.

The serialization tests cover books, chapters with and without a book, and
whole chapter transfers. A separate synthetic trial used five siblings with
zero to two scenes each. Among 6,816 in-place transfers, 2,334 changed sibling
order before this fix and none did afterward. Another 34,560 insertions kept
the sibling sequence. Moving into an empty destination away from its original
position preserved the order of the other siblings in 15,120 cases. The
prior four in-place cases, 960 empty fills, 3,655 moves and 25,585 subsequent
removals still passed.

In Chromium at 320, 860 and 1,410 CSS pixels, the sidebar placed a new book's
first scene in its middle chapter before an existing book. It kept number 2.1
on reload. Moving it into the empty first chapter gave it 1.1. Transferring
another scene from the third chapter into the first kept numbers 1.1 and 1.2,
then the empty second and third headings, through reload. These planning
edits created no prose documents.

After the second review fixes, `cd app && bun run check` passed TypeScript,
Biome and 2,283 tests across 122 files.

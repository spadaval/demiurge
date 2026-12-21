---
schema: atelier.item
schema_version: 3
id: worldcrafter-7vtj
title: Download the current manuscript as readable Markdown from World home
status: changes_requested
mission: worldcrafter-ey1n
labels: []
priority: medium
blocked_by:
- worldcrafter-rub3
implementers:
- thread:delegated-task:command%3Amcp%3A2b97087b-a979-40a8-a1f1-a6269fc10d5d%3Adelegate-task%3Abcdaa520-b6be-4081-bbd1-f641f425d039
- mcp:8a68f758-f2c4-4115-a4b8-de1ef162f891
- thread:delegated-task:command%3Amcp%3A0a5295bb-8595-401c-8b36-31e63331e7fe%3Adelegate-task%3A3f3b848a-996b-4246-8b5a-dda38fc52f63
- thread:delegated-task:command%3Amcp%3A73632dff-ca4f-4bff-af72-4c9328165b84%3Adelegate-task%3A5a94cb9b-21ef-4e06-af9d-0148a2e1ac79
ready: null
trivial: null
caused_by: null
created_at: 2026-12-21T18:42:41.899Z
---

## Goal

Download a readable .md manuscript from World home while offline. Distinguish it from a complete JSON backup. A refused save, incomplete read or unresolved generation must never produce an apparently complete file.

## Ready for review

- [x] Offer Download manuscript on World home for writers and readers without a model or network. Say what the Markdown file includes and what only a JSON backup preserves. Use the current world name for a safe .md filename. Check keyboard access, narrow layouts, repeated activation, preparation and error feedback, fresh attempts and download cleanup.
- [x] Compare the entire file with an independently written expected manuscript. Check telling order, repeated book and chapter names, direct book scenes after a chapter, independent chapters, unassigned writing, split groups, special characters and missing or conflicting parents. Each written scene appears once. Explain unresolved placement. Preserve active rich text, links, quotes, rules and heading levels as specified in decisions.md.
- [x] Use the shared selection and projection. Verify closed notes crossing marks and links stay private, unmatched brackets survive and no inactive, removed, disputed, Scratchpad, Wiki, draft or discussion text reaches the file. Skip plans and empty sections, report omissions outside the file and explain when nothing is written.
- [x] Refuse a writer download when an included scene, book or chapter title has a pending or failed save or an unfinished edit. Check again at handoff, including a title edited in another pane during the final read. Keep the draft available. Explain how to resolve it, then verify the entire file on a fresh attempt after save or discard. Ignore unrelated fields and preserve saved-only reader access.
- [x] Settle writer manuscript saves, reread and check version, membership, order, labels and active content before handing off the file. Change prose, switch an alternative, move or remove a scene, change version or leave during preparation. A stale attempt cannot deliver a file, replace newer writing or start a download later. Show how to try again. A reader downloads one coherent saved view without writes.
- [x] Exercise memory and IndexedDB, missing and disputed scene bodies, interrupted generation, failed read and save, unconfirmed recovery, ordinary writer reopen and successful save, and reader refresh. Never export an apparently complete partial manuscript or open editors to repair it. A missing unrelated article must leave a complete manuscript usable. Check JSON and Git round trips, update PRODUCT.md and DESIGN.md and run bun run check in app.

## Scope

Use one current selection for the entire file. Verify complete Markdown and filename, membership changes in telling order, unassigned scenes, repeated names, empty sections, special characters, links and rich text. Recheck across editing, save failures, replacement, removal and late reads. Check book, chapter and scene depths from decisions.md including a direct scene after a chapter and unassigned writing after a book. Test interrupted generation before and after a normal writer reopen and successful save, a failed save and a reader refresh. Wait for confirmed recovery and do not repair data from export. Keep reader download read-only. Test cleanup, cancellation or retry, narrow layouts and the existing JSON and Git paths. Document inclusions and limitations.

## Report

World home now offers Download manuscript to writers and readers without a
model or network. It hands one readable Markdown file to the browser, using
the current world name for a safe Unicode `.md` filename. The page explains
which scene writing it includes, the omitted private work, and the separate
JSON and Git backup paths. Continue or New scene remains the single primary action. The download
button remains mounted and focusable while busy, ignores repeated activation, reports preparation and failures,
and permits a fresh explicit attempt. Leaving World home cancels delivery.
Browser handoff removes its temporary anchor and releases the object URL,
including when the browser refuses it. Success says handed to the browser,
not saved to disk.

The formatter uses `readSavedWriting` and `projectManuscript`, retaining the
shared ownership and private-note rules. Each written scene appears once in
telling order. Book and chapter runs use durable IDs even when titles repeat.
Direct scenes after a chapter return to level 2; independent chapters and
unassigned scenes stay in place. Body headings sit below scene headings.
Missing or conflicting parents flatten the affected scene to level 1 with an
external explanation. Plans, empty scenes and unused sections produce no
headings and are reported outside the file. There is no blank download,
world heading or synthetic divider. Marks, surviving links, quotes, rules
and unmatched brackets retain their readable meaning. Closed notes across
marks and links stay private. Inactive alternatives and non-manuscript bodies
never enter the file.

Preparation captures existing session identities and immutable editor trees,
checks the version and selects saved owners. A writer flushes only permitted
manuscript sessions through their existing save path. Export writes no
captured tree, opens no editor and repairs no record. It then rereads and
compares scene membership, order, titles, parent assignments, linked documents,
container labels and active content. A dirty or failed save, unresolved
generation, failed confirmation or changed identity refuses the entire file.
Ordinary writer reopen may normalize interrupted generation, but only a
successful save and fresh saved-ready read authorize its words. A reader
flushes nothing and downloads one coherent saved selection. Missing unrelated
articles do not block a complete manuscript. Story commits, editor changes,
version mismatches, suspension, disposal and page cancellation invalidate late
work; the final check and browser handoff have no intervening await.

Evidence:

- Six targeted suites pass: 107 tests, 648 assertions, zero failures. The
  three manuscript/download suites are joined by the existing app JSON,
  storage JSON and Git repository suites.
- Entire independently written expected Markdown files are compared on
  memory and fake IndexedDB. They include two identically named books,
  repeated chapter titles, an independent chapter, direct book prose,
  unassigned prose, private note cuts across marks and links, active rich
  text, unmatched brackets and a real rule. A second complete expected file
  checks four repeated book runs without regrouping by title. Special title
  characters and missing/conflicting parents have a full-file comparison.
- Service tests exercise failed saves while live text remains editable,
  split sessions saving once, the reader's previous saved file and refresh,
  missing/disputed bodies, failed reads, interrupted generation before and
  after normal writer reopen, refused recovery saves and failed confirmation.
  Delayed reads reject prose edits, alternatives, moves, removal, label and
  owner changes, version switches, departure and explicit cancellation.
  Separate cases change storage between confirmation reads, type during an
  in-flight save and edit during the final version check. Fresh attempts use
  current writing and cannot put the captured copy back into the editor.
- DOM tests check the native button and retained focus, reader access,
  preparation feedback, repeated activation, failed reads and explicit retry,
  changing the world name, cancellation on unmount, MIME type and URL/anchor
  cleanup after success and browser failure. The action reuses World home's
  single-column wrapping section, action gap and 44px minimum button target.
- JSON import preserves the complete source records (including private text)
  and reproduces the same entire manuscript on both adapters. A Git bundle
  imports into an isolated revision store; its restored records reproduce
  the same entire file, retain private source and leave both catalogs intact.
- PRODUCT.md, DESIGN.md, the workspace-writing contract and the new
  [download contract](../../../docs/rebuild/manuscript-download.md) describe
  the behavior and its limits.

The first full run exposed a second primary action on World home and a
cross-test URL-release race. Download now preserves the existing primary
writing action. Download tests await each actual URL revocation before
restoring their globals, instead of letting a cleanup timer reach the next
test. The focused download/sidebar rerun passed 42 tests and 374 assertions.

Full app check passed with the requested temporary-directory setting and
4 GiB Node heap: TypeScript, Biome and 4,088 tests across 164 files,
255,290 assertions, zero failures. The broader suite still emits existing
React act warnings from generate tests; the download suites emit none.
`git diff --check`, staged scope/diff inspection, `atelier check` and
`atelier check --staged` pass. Only this item record, the download code/tests,
the product/design docs and two relevant contracts are included.

Limits: DOM tests inspect native keyboard semantics and focus, and the existing
World home rules supply wrapping and 44px targets. The mission lead owns the
independent Chromium keyboard, touch, 320/860/1400px and split-pane integration
trials; these are not claimed here. Physical phone, Safari, live sync, deployed
workers and disk-save completion remain untested. Download relies on the
existing world lock and storage contracts for writes outside this app; it adds
no new cross-tab lock or version transaction. Interrupted generation remains
blocked until its writer saves and a fresh read confirms ready. A canceled
storage read may finish, but it cannot deliver a file. JSON and Git paths and
formats remain intact. No independent review, merge, push, live services,
server, build, watch, deployment, delegation or other-item work was performed.
The lead’s trial scripts were not edited.

### Lead checks after the first review

The first submission downloaded old headings in nine split-pane trials at
1,400 pixels in Chromium. Failed saves for each kind of title, a scene rename
that failed on blur, two unsaved container titles and three titles edited
during the confirmation read all returned a success message. The new text
was still visible in the other pane. The prose checks alone missed these
edits because the heading drafts live outside the editor.

Finding 1-2wk4.1 also reproduced. Spaces, a tab and newline, and a nonbreaking
space produced empty headings for a book, chapter and scene. The formatter
now falls back to the corresponding untitled label while preserving all
nonblank titles. The new whole-file test failed before the fix and passed
afterward. It also compares exact backups before and after the download.
All 24 focused tests across the formatter, projection and download UI passed.

### Title handoff fix for round 2

The split-pane blocker is fixed in the draft ownership path. App services now
capture scene title and book/chapter title edit revisions before the first
await. The formatter supplies the exact owners whose headings enter the file.
Download checks those drafts after selecting saved writing and immediately
before synchronous browser handoff. This catches drafts created in another
pane during the final read or version check, along with dirty, saving and
failed titles. A refusal keeps input and says how to reopen the page, finish
or retry a scene title with Enter, or save/discard a container title, then
explicitly try Download manuscript again. Download submits no title field and
never schedules delivery when a rename settles.

The checkpoint reads owner stores rather than mounted controls, so closed-tab
and offscreen drafts remain guarded and available when reopened. Editing and
then discarding during preparation invalidates that attempt. Discarding a
scene draft cannot cancel a queued rename: its in-flight count remains
pending until all submitted renames settle. This closes the sibling path
where discard previously hid a write still able to change a heading. Queued
successes retain the latest title; failures retain it for retry. No copied
title or prose is written by export.

Only contributing headings participate in the title checkpoint. Dirty Wiki
and loose draft names, synopsis, notes, craft fields, an omitted note-only
scene, a plan and unused containers neither block this check nor enter the
file. Readers ignore local title drafts and download saved writing without
writes. Existing story-commit, ownership, session, version and cancellation
checks continue to invalidate stale preparation independently of this draft
check. The whitespace fallback in 7c28a504 remains intact. The round 1 review
and its deferred finding record are untouched for the lead to settle.

Evidence for the new criterion:

- 66 new mounted split-pane cases exercise real app services, title stores,
  memory and fake IndexedDB. Each successful retry compares the entire file
  against independently written Markdown. Cases cover dirty, failed and held
  titles of all three kinds; failed scene blur; queued rename success and
  failure/retry; failed titles after tab closure; dirty container titles after
  tab closure; drafts first created during the final version check; edits
  during the confirmation read; discard during preparation; discard with a
  rename still in flight; unrelated owners/fields/omitted material; and
  saved-only readers. Discarding unrelated fields during the final check also
  leaves an untouched title alone. Refusals and save settlement create no object URL;
  only a fresh activation hands off the complete current file.
- Two new title-store tests check scoped revisions for drafts begun later and
  preserve pending status after discard until an in-flight rename settles.
  Empty title discards do not invent an edit. Existing title-store tests also pass. Fake IndexedDB fixture helpers wait
  for transaction/event-loop completion rather than assuming microtasks have
  completed a storage transaction.
- The 11 targeted suites passed: 245 tests, 16,431 assertions, zero failures.
  They include manuscript formatting/projection, title and download UI,
  existing manuscript/container UI, writing orchestration, app/storage JSON
  backup and Git repository restore. The pre-existing prose, privacy,
  interrupted-recovery and round-trip cases remain covered.

PRODUCT.md, DESIGN.md and both relevant writing/download contracts describe
the title guard, explicit-save behavior and fresh retry. These local tests do
not replace the lead's Chromium reruns of the nine reported failures, keyboard,
touch or 320/860/1,400-pixel layouts. No browser trial scripts were edited or
run. No review, merge, push, build, server, watch, live service, deployment,
delegation, other item or bypass was used. Draft preservation is within this
world session, including closed workspace tabs; it does not add persistence
across browser reload. Physical phone, Safari, live sync, deployed workers
and actual disk-save completion remain outside this evidence.

Final validation for round 2: the requested full app check,
`TMPDIR=$HOME/.cache/demiurge-ncx2.Nc6vGpIY NODE_OPTIONS=--max-old-space-size=4096 bun run check`,
passed TypeScript, Biome and 4,157 tests across 165 files with 255,999 assertions
and zero failures. Existing broader UI suites still emit React act warnings;
the 66 new title/download UI cases emit none. The final targeted run passed
245 tests across 11 suites with 16,431 assertions. The staged scope is the item
record, seven production modules, two test files and four relevant docs.
`git diff --check`, `git diff --cached --check`, staged diff/scope inspection,
`atelier check` and `atelier check --staged` passed. No review record or other
item is staged. This is submitted for a fresh independent round 2 review;
Chromium integration reruns remain the mission lead's work.

### Sidebar title ownership fix for finding 2-5h0v.1

The review finding holds. The earlier title checkpoint covered the page title
stores but missed the sidebar's actual rename path. `ManuscriptPlan` held its
rename, pending save and error only in React state, and scene heading owners
carried a document ID without the scene ID used by the sidebar. Three mounted
memory regressions failed before the fix: unfinished book, chapter and scene
titles each produced an object URL and a file containing the old heading.

Sidebar rename work now belongs to the session's sidebar store, keyed by
record kind and ID. Download captures its revisions alongside both page title
stores before the first await and checks the exact contributing owners at
selection and final handoff. Scene heading owners now carry scene and document
IDs so the two draft paths remain independently guarded even when the IDs
differ. Unfinished, pending and refused sidebar titles block the file without
submitting the form or replacing its input. Typing and then cancelling during
preparation still changes that owner's revision. Save or Cancel permits only
a fresh explicit download. Recovery feedback names the sidebar, Manuscript,
Save plan, Cancel and waiting for or retrying a submitted save.

The store retains rename text, pending state and errors through form unmounts.
A delayed result updates the store without a mounted form and cannot close a
replacement plan for another owner. Cancellation never clears a pending write.
Page drafts and sidebar drafts remain independent; resolving the sidebar does
not discard or authorize a page draft. Untouched titles still follow saved
page names. Placement-only work, new plans, omitted scenes, unused containers
and unrelated identities do not become title blockers. Readers retain the
saved-only path and make no writes.

The sibling-path audit checked the scene `TitleField` and `manuscript.rename`,
book/chapter `ContainerPage` and `manuscriptPages.save`, rail row edits and
Edit placement (both mount `ManuscriptPlan`), and the inspector's scene sheet.
The inspector offers placement and scene metadata rather than an additional
inline heading-title editor. Article/Wiki, folder, Talk, version and World
registry names are not manuscript heading owners. Their existing paths remain
unchanged. Existing story-commit, selection, prose, version, generation and
lifetime checks remain in place, as does the whitespace fallback. Deferred
1-2wk4.1 settlement and its review record remain the mission lead's work.

Evidence:

- 120 new mounted application cases cover both memory and fake IndexedDB.
  They cover all three title kinds through actual sidebar row controls, dirty,
  failed, held and late edits, cancellation during the final await, save/discard
  retry, remount with a pending or refused save, and saves completing or failing
  while unmounted. Complete hand-written expected Markdown files are compared
  after fresh attempts. The written scene deliberately has different scene
  and document IDs.
- Controls cover untouched and changed placement forms, pending/refused
  placement saves without a title edit, opening/cancelling an untouched form
  during preparation, independent simultaneous page drafts, new and omitted
  headings, unrelated identities, cancellation of unrelated work during the
  final await and reader zero-write access. Refused attempts and later save
  settlement create no download URL. The prior 66 page-title cases still pass.
- The four targeted suites pass 244 tests and 2,061 assertions with no failures:
  title/download mounted cases, existing container and manuscript application
  cases, and the full-file formatter/backup cases. Existing manuscript UI tests
  emit React act warnings; the title/download suite emits none.
- PRODUCT.md, DESIGN.md and the download/workspace contracts now describe
  sidebar ownership, recovery, independent drafts and scoped exclusions.

The first placement fault-gate trial used Keep this position, which correctly
made no storage write. The tests now request an actual move before holding or
refusing it; no production retry, delay or suppression was added.

Final validation passed with
`TMPDIR=$HOME/.cache/demiurge-ncx2.Nc6vGpIY NODE_OPTIONS=--max-old-space-size=4096 bun run check`:
TypeScript, Biome (455 files), 4,277 tests across 165 files, 257,013 assertions
and zero failures. `git diff --check`, `git diff --cached --check`, exact
12-file staged scope inspection, `atelier check` and `atelier check --staged`
also passed. Only this item record, six production modules, one mounted
test file and four relevant docs are staged. Chromium integration scripts
and reruns were neither edited nor run. No review, merge, push, build,
server, watcher, live service, delegation, bypass, performance work or deferred
finding settlement was performed. The draft retention added here lasts within
this world session; it does not promise unsaved work survives a browser reload.

### Responses

- 2-5h0v.1: fixed in 3241685ae105a413b57f02bb485c264fbf4d44ba

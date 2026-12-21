---
schema: atelier.item
schema_version: 3
id: worldcrafter-7vtj
title: Download the current manuscript as readable Markdown from World home
status: approved
mission: worldcrafter-ey1n
labels: []
priority: medium
blocked_by:
- worldcrafter-rub3
implementers:
- thread:delegated-task:command%3Amcp%3A2b97087b-a979-40a8-a1f1-a6269fc10d5d%3Adelegate-task%3Abcdaa520-b6be-4081-bbd1-f641f425d039
- mcp:8a68f758-f2c4-4115-a4b8-de1ef162f891
- thread:delegated-task:command%3Amcp%3A0a5295bb-8595-401c-8b36-31e63331e7fe%3Adelegate-task%3A3f3b848a-996b-4246-8b5a-dda38fc52f63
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
- [ ] Refuse a writer download when an included scene, book or chapter title has a pending or failed save or an unfinished edit. Check again at handoff, including a title edited in another pane during the final read. Keep the draft available. Explain how to resolve it, then verify the entire file on a fresh attempt after save or discard. Ignore unrelated fields and preserve saved-only reader access.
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

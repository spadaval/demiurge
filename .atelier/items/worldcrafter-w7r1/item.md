---
schema: atelier.item
schema_version: 3
id: worldcrafter-w7r1
title: Write, branch and review a manuscript offline with grounded world context and separate agent and prose models
status: changes_requested
mission: null
labels: []
priority: medium
blocked_by: []
implementers:
- fa9d64b4-d98b-4ef1-b6ed-7f343b1b5f44
ready: null
trivial: null
caused_by: null
created_at: 2026-12-16T01:25:10.545Z
---

## Goal

Let a writer explore alternatives in the same manuscript, ground the prose in a cited World and use different models for writing and bookkeeping.

## Ready for review

- [x] The app installs and opens offline after the first online load. Inference and private data are outside the shell cache.
- [x] A scene or Wiki writer can keep and restore alternate passages, work with an expandable beat outline, and keep citations. Only active prose and selected context reach writing tools.
- [x] A writer can link scenes and articles and inspect relevant Wiki context. Creative generation and bookkeeping use selectable profiles and bounded inputs. Pi runs a scoped review against story tools with proposed changes under writer control.
- [x] Check the app, production bundle, storage round trip and browser flows. Document what was verified and the provider and deployment limits.

## Scope
Build the agreed web-first writing and worldbuilding workflows. Keep MCP and alternate world histories deferred. Use the requested Cloudflare custom domain after verification.

## Report

Scenes and Wiki prose now share four tools. Beat records and editable passage alternatives travel with the world file. The active reading feeds prose requests. Linked and mentioned Wiki articles appear in context. Passage citations link to URLs, internal records or notes, with a locator and stance. Writing, ideas and agent work can use separate profiles. Pi's bounded review reads the story and stages edits for the writer. The optional local subscription edition uses Pi OAuth and serves the built app on loopback. Cloudflare has a separate custom-domain deployment configuration, keeping the original Worker intact.

The change also covers the first-article reopen race from worldcrafter-m0mw and the disconnected Wiki context from worldcrafter-t4nh. Both have regression tests.

From app, bun run check passed with 2,059 tests across 110 files, including world export and import. bun run build and Wrangler's dry run passed. Chromium loaded the built editor, saved a scene, anchored a beat, kept the generated draft as a separate alternative, ran Pi with a scripted tool call and saw the summary awaiting approval. The scene, beat and version survived an offline reload. The shell cache held 98 resources and zero API requests.

No live provider account was used. The model and subscription tests use scripted transports and Pi's faux provider. Input budgets are estimates. Preview drafts must be inserted or kept before leaving the sheet. Passage alternatives share one world. The new origin requires a world-file transfer for existing data. Sync and the hosted inference proxy are disabled on that origin. Deployment and HTTPS verification follow review.

After review, noncontiguous replacements are refused before any mutation. A direct edit of Original creates a new editable reading. Other edits refresh the active reading and are saved in the same batch as its manuscript. Inline offsets track Slate text operations, including replacements at either boundary, and replacements require matching context at those exact offsets. Editing an active version and switching to another now use the same undoable operation. The independent editor retains its draft and refuses a stale save if the manuscript changed that reading.

The 17 new regressions include every reported case, immediate save and reopening, adjacent selections, undo and redo, and concurrent changes. The second bun run check passed 2,076 tests across 110 files. Rebuilt the app and repeated the offline flows in Chromium. Editing the first of two identical words, reloading offline, restoring Original, then switching back preserved both readings and left the last word intact. A disputed citation and a confirmed Wiki link also survived offline reload. Chromium reported no installability errors.

After the second review, paragraph splits, merges and their inverse operations move intact selections and adjust the IDs of branched paragraphs. Switching refuses to replace unrelated text at an outside join. A copy across beats now maps anchors paragraph by paragraph, including null assignments. Restoring an existing reading after splitting or joining its alternative recovers its own anchors. A new reading with a different paragraph count and ambiguous assignments is refused before mutation.

The third bun run check passed 2,093 tests across 110 files, including 17 more regressions. The build and Wrangler dry run passed. In Chromium, splitting just before the inline alternative, saving, reloading offline, restoring the original and switching back all preserved the paragraph break and the intended text. Also repeated the prior offline checks and installability check.

After the third review, each saved reading keeps its own beat assignments, including copies that have never been active. Switching, undo and redo restore the mapping even when two revisions share paragraph IDs. Deleted beats stay deleted. Formatted paste now tracks text inserted or removed as inline nodes, including inverse operations. Replacing a reading uses its explicit range transition once.

Eight more regression tests cover both review findings, including undo with shared paragraph IDs and restoring a copy after deleting its beat. The final bun run check passed 2,101 tests across 110 files. The production build and Wrangler dry run passed. In Chromium, pasting bold text before and over a branched word, reloading offline, restoring Original and switching back preserved the correct text and formatting in both cases. Repeated the offline drafting, bookkeeping, Wiki, citation, repeated-word and paragraph boundary checks.

### Responses

- 1-gkvq.1: fixed in 8cca17a52e6dc1d7091100c49c281de0b1ac82ef
- 1-gkvq.2: fixed in 8cca17a52e6dc1d7091100c49c281de0b1ac82ef
- 1-gkvq.3: fixed in 8cca17a52e6dc1d7091100c49c281de0b1ac82ef
- 1-gkvq.4: fixed in 8cca17a52e6dc1d7091100c49c281de0b1ac82ef
- 1-gkvq.5: fixed in 8cca17a52e6dc1d7091100c49c281de0b1ac82ef
- 2-i7xi.6: fixed in 7a411337743dd6a9bd95e0d9eacdea4e882cf2f3
- 2-i7xi.7: fixed in 7a411337743dd6a9bd95e0d9eacdea4e882cf2f3
- 3-aimn.2: fixed in 5bc62905f31326b3a3f2c0b8e01543edd7475896
- 3-aimn.3: fixed in 5bc62905f31326b3a3f2c0b8e01543edd7475896

## Rulings

- Round 3: fix, by human, 2026-12-16T04:51:42Z: “Fix both issues and continue review for deployment” (transcribed by Codex from the user’s explicit decision in this thread).

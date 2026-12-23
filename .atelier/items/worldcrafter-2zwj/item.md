---
schema: atelier.item
schema_version: 3
id: worldcrafter-2zwj
title: Keep the earlier text as an alternative when regenerating in a document
status: approved
mission: worldcrafter-cele
labels: []
priority: high
blocked_by:
- worldcrafter-cphx
implementers:
- thread:delegated-task:command%3Amcp%3A31e28896-dc37-4481-b49c-86397fd85774%3Adelegate-task%3Ad1ea80fb-6ee8-44da-9a67-753c66b55c96
ready: null
trivial: null
caused_by: null
created_at: 2026-12-23T03:00:52.110Z
---

## Goal

Regenerating in a document keeps the earlier text one step away, as it already does in a story tree. Today the old text goes into an archive no screen can open.

## Done when

- [x] Regenerating AI text in a document keeps each earlier result as an alternative in the same place, including the writer's edits to it. The writer can go back and forth, and regenerate again from any of them.
- [x] Each result keeps the link to its own request.
- [x] A regeneration that is stopped, fails or is deleted midway leaves the earlier text as it was, with nothing lost.
- [x] Accepting one result makes it ordinary text. The others remain available as alternatives until the writer discards them, and history has them after that.
- [x] Undoing a regeneration restores exactly what was there before it.
- [x] Nothing new is written to the archive. What it already holds stays untouched (decision 7). AI text undone or redone in the editor doesn't lose its request (the cases noted on worldcrafter-yx9v on 2026-10-17 and 2026-10-18).
- [x] Alternatives never appear in the manuscript, word counts, download or model requests, as now.
- [x] Local Chromium trials pass at 320, 860 and 1,400 pixels with keyboard and simulated touch. PRODUCT.md and DESIGN.md describe it.
- [x] `cd app && bun run check` passes.

## Scope

In: AI segments in documents, and passage alternatives. Out: story trees, and generating several results at once.

## Report

Regenerating AI text in a scene no longer loses the text it replaces. Each result stays in the same place with the writer's edits, and two arrows in the caption ("Version 2 of 3") go between them.

### After round 1: what the review found

All three findings were real and are fixed in `08070f9f`. Each has tests on both storages that fail on the reviewed code.

- **1-4erc.1 (the condition).** Undo steps save scopes as block IDs, and ones taken during an empty regeneration named its segment. The review proposed rewriting the saved typing scopes. A version switch made meanwhile saves scopes too, so the controller now remembers that the withdrawn ID stands for the one that took its place, and applies that wherever an undo step's scope is replayed. No other swap needs it: every other one is an undo step itself, or a write from outside, which clears the undo stack.
- **1-4erc.2.** Taking back a regeneration closes the group when one version is left. Redo also no longer brings back versions the writer had discarded or closed before the undo.
- **1-4erc.3.** A switch now moves the scope of any passage around it, and undo and redo move it back, even if the switched group was closed since. This holds for all passage alternatives, not only AI text.

### How it works

- **A regeneration makes a passage alternative.** The earlier text and the new one are versions of one branch on that AI segment. Regenerating again, from any version, adds another. No new kind of record was needed, so the outline panel, history and sync already know it.
- **Each result has its own request.** A segment's `ai_provenance` record says how the text under that ID was made. Accepting, deleting, undoing and regenerating no longer change it. That is what fixes the yx9v cases: before, those steps archived the record and undo came back without it. A version also names its request, and a copy of AI text made by "+ Branch selection" keeps the request too.
- **The text that leaves the page is saved at once,** in the write that takes it away, before any new text arrives. A closed tab can't lose it.
- **Undo.** Ctrl+Z and redo take a regeneration back and bring it again, with its version. Undoing `generation:<segment ID>` through `undoChange` puts back the document and every record exactly. No second undo path was written.

### Choices to judge

- **Stopped or failed with some text:** the partial text stays on the page as the newest version, and the earlier text is one step away, unchanged.
- **Stopped or failed with no text, or deleted by the writer while it is written:** the earlier text goes back on the page. Ctrl+Z after such a deletion shows the partial text again.
- **After Accept,** the caption and its arrows are gone, so a notice says the other versions are under Alternatives in Outline & versions. Switching to one there brings its AI text back.
- **When one version is left,** the group closes, as there is nothing to choose.
- **"Restore original" is not offered** for these, since no version is the writer's own text.
- **Versions can't be switched or deleted while one is being written.** The app says to stop it first.
- **If the scene's alternatives can't be read,** Regenerate refuses before sending anything.

### Files shared with worldcrafter-m1ro

`document-session.ts` and the storage files are not edited, so there are no lines to list. The archive is no longer written; what it holds is still read for its request and otherwise left alone.

### How it was checked

- `app/src/generate/regenerate.test.ts` covers each Done when line on both the memory and IndexedDB storage. After every test it checks that nothing was written to the archive and that the change log has no broken links.
- `bun run check:regenerate` is new. It tries the built app in Chrome at 320, 860 and 1,400 px, with touch at the first two and a mouse at the third, and the keyboard at all three. It covers going back and forth, stopping, Ctrl+Z and redo, deleting midway, reloading, the manuscript download, accepting, and switching in the panel. I also looked at its screenshots.
- `check:undo` still passes. It and the new trial now share `scripts/trial-world.ts`.
- Old tests changed: three in `generate.test.ts` expected the archive, or no record for deleted text. A fourth, about a replacement deleted midway, is replaced by three cases in the new file.
- With `master` at `bdbd8b38` merged in, `bun run check` passes as one command (4,906 pass, 0 fail), and so do `bun run build`, `check:regenerate` and `check:undo`.

### Merged with `master` at `a740b716`, then `bdbd8b38`

There were no conflicts either time.

### Left alone

- The duplicated paragraph after a delete across a segment's edge, also noted on yx9v, isn't a lost request.
- "Earlier regenerations" in Write & revise still lists what the old archive holds. worldcrafter-mnhn removes the archive.

### Responses

- 1-4erc.1: fixed in 08070f9f9e62d5db8fd3d234615441a7503d296e

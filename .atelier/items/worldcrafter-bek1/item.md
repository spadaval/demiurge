---
schema: atelier.item
schema_version: 3
id: worldcrafter-bek1
title: Keep a paragraph joined to a placeholder with Backspace or Delete from being wiped by the next key
status: changes_requested
mission: null
labels: []
priority: high
blocked_by: []
implementers:
- mcp:b54e20f7-5747-41cc-bfc2-309fe2180f42
ready: null
trivial: null
caused_by: null
created_at: 2026-12-26T09:47:42.592Z
---

## Goal

Pressing Backspace at the start of a paragraph that follows a placeholder, or Delete at the end of a placeholder before a paragraph, joins the paragraph into the placeholder. The next key then clears the whole block as if it were the hint, so the writer loses the paragraph. Backspace at the start of a placeholder after a paragraph does the reverse: the hint's words become part of the story.

Reproduced at 6cb8ad6d with createDocumentEditor: a placeholder "cue" and a paragraph "old", caret at [1, 0] offset 0. `editor.tf.deleteBackward("character")` leaves one placeholder "cueold", and `editor.tf.insertText("O")` leaves only "O". worldcrafter-bdml fixed the same join for a selection across blocks, in `replacePlaceholders` in app/src/editor/document-editor.ts. Deleting from a caret takes another path.

## Done when

- [x] No paragraph text is lost or put in a placeholder by Backspace or Delete at the edge between the two, in either order, by character, word or line, and the hint's words never enter the paragraph. Tests cover the text, caret and block types after the deletion and after the next key, and undo.
- [x] Deleting inside a placeholder, and between ordinary paragraphs, works as before.

## Scope

Deletion from a caret next to a placeholder, in app/src/editor/. The stored format stays unchanged.

## Report

Backspace or Delete where a placeholder meets writing now removes the hint and leaves the writing as it was: same text, block type and ID, with the caret at the edge. The next key goes into the writing. One undo brings the hint back.

Slate ends every deletion across blocks with `editor.tf.mergeNodes`, so `PlaceholderPlugin` in `app/src/editor/document-editor.ts` decides there. That covers both keys, every unit, and a deletion that starts away from the edge. When the neighbour is empty, that block goes and the hint stays. Plate did this only for plain paragraphs and headings; before an empty quote, list item or AI text it put the hint's words in the story (review round 1). Two placeholders also join as before.

Evidence:

- New tests in `document-editor.test.ts` cover text, caret, block type and ID after the deletion and after the next key, then undo and redo. They also cover headings, quotes, list items, marked text, AI text and empty blocks of each kind. 12 of the first round's fail without the fix.
- Backspace by line stops at the start of its block, so it joins nothing, before and after this change. Slate measures the line in the page, so `delete-line.app.test.tsx` shows it in a mounted editor.
- In the built app in headless Chrome, real Backspace, Delete, Ctrl+Backspace and Ctrl+Delete presses at all four edges, in a scene and in the Scratchpad, kept the writing. Ctrl+Z brought the hint back. That script was a throwaway and is not in the change. It ran before the round 1 fix for empty blocks, which only the tests cover.

Not checked: a phone's keyboard, and Cmd+Backspace on a Mac.

### Responses

- 1-irxp.1: fixed in 4066246733095dd0bbab0969635c80a89a4104ae

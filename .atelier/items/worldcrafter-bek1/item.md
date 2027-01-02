---
schema: atelier.item
schema_version: 3
id: worldcrafter-bek1
title: Keep a paragraph joined to a placeholder with Backspace or Delete from being wiped by the next key
status: building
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

- [ ] No paragraph text is lost or put in a placeholder by Backspace or Delete at the edge between the two, in either order, by character, word or line, and the hint's words never enter the paragraph. Tests cover the text, caret and block types after the deletion and after the next key, and undo.
- [ ] Deleting inside a placeholder, and between ordinary paragraphs, works as before.

## Scope

Deletion from a caret next to a placeholder, in app/src/editor/. The stored format stays unchanged.

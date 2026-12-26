---
schema: atelier.review
schema_version: 3
round: 1
commit: a9c220656b9a69351b9b8ba090f1234620598928
reviewers:
- thread:delegated-task:command%3Amcp%3A5ff759b6-634d-442d-9269-b51d6c294027%3Adelegate-task%3A6c405a52-47d0-4746-9a05-fdc51bca5e95
model: null
verdict: approve
created_at: 2026-12-26T09:48:52.160Z
---

## Summary

Reviewed `git diff master...a9c220656b9a69351b9b8ba090f1234620598928` (`app/src/editor/document-editor.ts`, `app/src/editor/document-editor.test.ts`, `.atelier/items/worldcrafter-bdml/item.md`, and the follow-up item `.atelier/items/worldcrafter-bek1/item.md`) against Slate's `deleteText`, `unhangRange`, and `insertText` transforms, Plate's `isAt`, and the item's goal and checklist.

- Ran `bun run check` in `app`: `tsc --noEmit`, `biome check` (840 files), and `bun test` (6,554 tests across 269 files) all passed.
- Verified Arrival from `app/src/storage/fixtures/lighthouse-v3.json` in headless Chrome against `app/dist/` at 320, 860, and 1,400 px for both Ctrl+A and backward selections typed key by key: all 6 runs kept `"One storm broke across the dark water."` immediately after the first two keys, after the full sentence, and after saving and reloading.
- Probed additional editor cases with `createDocumentEditor`: single-undo restoration (one undo brings both blocks and their IDs back), single placeholder collapsed and expanded typing and `deleteFragment`, multiline plain-text and HTML paste, partial selection across a link and a placeholder, selections spanning an `ai_segment` and a placeholder, pending marks on a placeholder, hanging backward selections, and selections ending on a void `hr`.

## Size

- **Complexity:** low, a localized replacement of `replacePlaceholder` with `replacePlaceholders` and `replacedRange` in `app/src/editor/document-editor.ts` and focused unit tests, with no new state or moving parts.
- **Value:** high, fixes first-character data loss on a core writing path (replacing prose that includes a placeholder, including Arrival in the pinned fixture).
- **Risk of merging it:** low, confined to `PlaceholderPlugin`, covered by unit and headless Chrome checks, and cheap to revert.

## Finding 1: Useful: `insertText` over a selection ending on a void block clears a leading placeholder even though Slate aborts the insertion

Recommendation: defer

In `app/src/editor/document-editor.ts`, `PlaceholderPlugin` runs `replacePlaceholders(editor)` before calling `insertText(text, options)`. When the selection starts in a placeholder and ends on a void block such as `hr` (for example `[placeholder("cue"), hr]` with Ctrl+A), Slate's `Transforms.insertText` exits early because `Editor.void(editor, { at: end })` is true, so no text is inserted and the `hr` stays, yet `replacePlaceholders` has already converted the placeholder into an empty paragraph and removed its hint text. Because no authored prose is lost and ending a selection on a trailing `hr` is uncommon, this does not block the merge; if addressed later, skipping `replacePlaceholders` in `insertText` when `editor.api.void({ at: RangeApi.end(editor.selection) })` is truthy keeps the placeholder intact when Slate refuses the insert.

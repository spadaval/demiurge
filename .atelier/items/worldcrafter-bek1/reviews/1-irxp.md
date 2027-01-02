---
schema: atelier.review
schema_version: 3
round: 1
commit: f44a2867467857e671cc3f638123391bec70aec3
reviewers:
- thread:delegated-task:command%3Amcp%3Adbaa4453-7e83-48a6-9f20-00d26a6c1021%3Adelegate-task%3Abek1-review-1
model: null
verdict: changes
created_at: 2027-01-02T10:46:37.976Z
---

## Summary

Checked the diff (`master...f44a2867467857e671cc3f638123391bec70aec3`) against the goal and every Done-when line:

- Read `app/src/editor/document-editor.ts`, `app/src/editor/document-editor.test.ts`, `app/src/editor/delete-line.app.test.tsx`, `app/src/editor/schema-plugin.ts`, and the underlying Slate and Plate implementations of `delete`, `mergeNodes`, `shouldMergeNodes`, and `slate-dom`'s `deleteBackward("line")`.
- Ran `bun run types`, `bun run lint`, and `bun test src/editor/` in `app/` (all 122 tests across 7 files passed).
- Ran a targeted probe matrix covering all schema block types (`p`, `h1` through `h3`, `blockquote`, list items, `hr`, `ai_segment`, marked text, links), empty and non-empty, before and after both non-empty and empty placeholders, across `Backspace` and `Delete` with `character`, `word`, `line`, and `block` units, plus three-block documents, `deleteFragment` hanging selections, and single-step undo.
- Verified in happy-dom that `deleteBackward("line")` actually deletes text within a block (at offset 5 of `"hello world"`), confirming `delete-line.app.test.tsx` exercises `slate-dom`'s real line-deletion path rather than a no-op stub.
- Did not re-run the headless Chrome interactive check, a phone keyboard, or macOS Cmd+Backspace.

### Sizing

- **Complexity:** low. One 20-line helper and a 4-line `mergeNodes` override in `PlaceholderPlugin`, with no new state or stored-format change.
- **Value:** high. Prevents silent loss of a whole paragraph on the next keystroke and keeps hint text out of the manuscript on ordinary Backspace and Delete edits.
- **Risk of merging it:** medium. It touches `mergeNodes` for every block-crossing deletion in the editor, and the empty-block bypass below still lets hint words enter the story in real editing cases.

The approach of deciding at `mergeNodes` is clean and right-sized for the goal, so the value is worth the cost once Finding 1 is fixed.

## Finding 1: Critical: Empty quote, list item, or AI-segment paragraph before a placeholder absorbs the hint's text

Recommendation: fix now

The first Done-when line does not hold: "No paragraph text is lost or put in a placeholder by Backspace or Delete at the edge between the two, in either order, by character, word or line, and the hint's words never enter the paragraph."

`hintJoinedToWriting` in `app/src/editor/document-editor.ts` returns `undefined` whenever `NodeApi.string(other[0]) === ""`, assuming Plate's `mergeNodes` will drop the empty block and keep the placeholder. That holds when the empty block is a top-level `p` or heading (`h1` through `h3`), or when the empty block follows the placeholder. It fails when the empty block comes before the placeholder and is one of:

- an empty blockquote (`[blockquote(""), placeholder("cue")]`)
- an empty list item (`[p("", { listStyleType: "disc" | "decimal", indent }), placeholder("cue")]`)
- an `ai_segment` whose last (or only) child is an empty paragraph (`[ai_segment([p("old"), p("")]), placeholder("cue")]`)

Pressing Backspace at the start of the placeholder or Delete at the end of that empty block (by character, word, line, or block) moves `"cue"` into the blockquote, list item, or `ai_segment` paragraph as permanent story prose. Typing after that appends to `"cue"` instead of replacing it. These states occur in normal editing, for example typing `> ` or `- ` above a placeholder, or pressing Enter at the end of an AI segment above a placeholder.

Cause: Plate's `editor.api.shouldMergeNodes` only removes an empty `prevNode` when `PathApi.isSibling(prevPath, nextPath)` is true and the block's plugin enables `rules.merge.removeEmpty` without overriding it to `false`. `BlockquotePlugin` leaves `removeEmpty` unset, `ListPlugin` overrides `merge.removeEmpty` to `false` on list items, and a paragraph inside `ai_segment` is not a sibling of the top-level placeholder. `mergeNodes` therefore falls through to `merge_node` and pulls the placeholder's children into the empty writing block.

## Finding 2: Useful: delete-line.app.test.tsx omits IS_REACT_ACT_ENVIRONMENT and prints React act warnings

Recommendation: defer

`app/src/editor/delete-line.app.test.tsx` calls React's `act(...)` without setting `globalThis.IS_REACT_ACT_ENVIRONMENT = true`, unlike the other mounted tests in the repo. Running `bun test` prints around 70 lines of `The current testing environment is not configured to support act(...)` warnings.

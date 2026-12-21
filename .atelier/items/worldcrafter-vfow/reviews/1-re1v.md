---
schema: atelier.review
schema_version: 3
round: 1
commit: 50d5bd979a1a424be2133857bc85a74cbde6eaab
reviewers:
- thread:delegated-task:command%3Amcp%3Afea14243-1bf8-4ff6-9b4f-7c2edb33c10f%3Adelegate-task%3Af51dcf1b-715f-483f-99a2-0d15ae442617
model: null
verdict: changes
created_at: 2026-12-21T12:58:54.871Z
---

## Summary

Reviewed `master...50d5bd979a1a424be2133857bc85a74cbde6eaab` across all 11 changed files (`DESIGN.md`, `PRODUCT.md`, `article.tsx`, `document-tools.tsx`, `styles.css`, `document-session.ts`, `passages-controller.ts`, `passage-plugin.ts`, `article.app.test.tsx`, `passage-lifetime.test.ts`, and `item.md`).

**Sizing**
- **Complexity:** medium — adds session-owned passage controller attachment/disposal, deferred hook replay with `beforeSaving` retry gating, empty-paragraph boundary hooks, and pre-session disabled article controls across editor, workspace, and app layers.
- **Value:** high — directly satisfies the mission's first-save layout stability and toolbar-independent passage tracking goals.
- **Risk of merging it:** high — the article layout changes are low-risk, but the new empty-paragraph `remove_node`/`insert_node` boundary synthesis silently corrupts or expands block alternative scopes in multi-paragraph documents.

The value is worth the scope and no `Shrink:` or `Reject:` finding applies.

**What was checked and how**
- **Automated checks:** ran `bun test src/app/passage-lifetime.test.ts src/app/article.app.test.tsx src/app/passages.test.ts` (182 pass, 0 fail), `bun test src/workspace/document-session.test.ts` (17 pass, 0 fail), `bun test src/app/scratchpad*.test.*` (40 pass, 0 fail), `bun run lint` (413 files clean), `NODE_OPTIONS=--max-old-space-size=4096 bun run build` (clean), `atelier check`, and `git diff --check`.
- **Session lifetime & Scratchpad / read-only isolation:** audited `document-session.ts` and `passages-controller.ts` for single-observer attachment on writable non-Scratchpad sessions, offered-editor adoption, deferred transition replay, atomic prose+sidecar writes, read-failure retry via `beforeSaving`, and disposal cleanup; verified directly with a `bun -e` check that a writable Scratchpad session attaches `PassagePlugin` hooks as `null`.
- **Empty-paragraph boundary reproduction:** ran targeted `bun -e` scripts against `openDocumentSession` + `getPassagesController` on multi-paragraph documents and reproduced silent block-branch scope corruption and cross-branch scope expansion (Finding 1).
- **Local headless Chromium measurements:** built `app/dist/` and measured `.article-status`, `.document-toolbar`, `.prose`, first `<p>`, and caret coordinates in headless `google-chrome` before typing, during first save (`Unsaved changes`), and after adoption (`Saved`) at `320px`, `860px`, `1400px`, and `320px` with a 65-character title. Every measured delta was `0px` (`0` stored documents before typing, `1` after; focus stayed in `.prose`; all typed text preserved), and all four toolbar buttons were Tab-reachable in order once enabled.
- **Not verified in a live browser:** Chromium runs for delayed ownership refresh, first-write storage failure/retry, both split-pane orders, mirror, and read-only view (these remain covered in `article.app.test.tsx` under happy-dom).

## Finding 1: Important: Empty-paragraph `remove_node`/`insert_node` synthesis corrupts or expands block alternatives in multi-paragraph documents

Recommendation: fix now

`app/src/editor/passage-plugin.ts:286-361` now synthesizes `onBoundary` `{ kind: "merge" }` on every top-level `remove_node` of an empty paragraph and `{ kind: "split" }` on every top-level `insert_node` of an empty paragraph, unconditionally preferring `next` over `previous` (`const left = next ? removed : previous; const right = next ?? removed; const whole = next ?? previous;`) and without excluding version replacements (`replacing.has(editor)`).

In multi-paragraph documents, this breaks normal editing and block alternative switching in three reproduced cases:

1. **Corrupts a preceding block branch to duplicate an unrelated neighbour's ID (`remove_node`):**
   - Document has `[0] "a" ("First")` (block branch `B1`, scope `["a"]`) and `[1] "b" ("Second")`.
   - Writer presses Enter at the end of `"a"` -> `[0] "a"`, `[1] "e" ("")`, `[2] "b"`, so `B1.scope.blockIds` becomes `["a", "e"]`.
   - Writer places the caret at the start of `"b"` (`[2, 0]`) and presses Backspace to pull `"b"` up and remove the blank line `"e"`. Slate issues `remove_node [1]`.
   - Because `next` (`"b"`) is truthy, `passage-plugin.ts:298-304` emits `{ kind: "merge", whole: b, left: e, right: b }`.
   - `moveBlockBoundary(["a", "e"], ...)` (`app/src/app/passages-controller.ts:498-515`) matches `left.id === "e"` at index 1, sees `next[2] !== "b"` and `right.text.length > 0`, and splices `["b", "b"]` in place of `"e"`.
   - `B1.scope.blockIds` becomes `["a", "b", "b"]`, and `switchAlternative` permanently fails with `anchor_not_found`.

2. **Expands a following block branch to swallow an unrelated empty paragraph on Undo (`insert_node`):**
   - Document has `[0] "e" ("")` and `[1] "b" ("Second")` (block branch `B2`, scope `["b"]`, not containing `"e"`).
   - Writer presses Backspace at `[1, 0]` (`remove_node [0]` removes `"e"`), then presses Undo (`insert_node [0]` reinserts `"e"`).
   - `passage-plugin.ts:340-346` unconditionally emits `{ kind: "split", whole: b, left: e, right: b }`, so `B2.scope.blockIds` expands to `["e", "b"]`. Switching `B2` then deletes the unrelated empty paragraph `"e"`.

3. **Adjacent block branch steals an empty paragraph during `switchAlternative` (`insert_node` during `applyBlockSwitch`):**
   - Adjacent block branches `B1` (`["a"]`, with an alternative containing `["Alt A", ""]`) and `B2` (`["b"]`), or `B1` (`["a", "e"]`) switching back to Original next to `B2` (`["b"]`).
   - `applyBlockSwitch` (`app/src/app/passages-controller.ts:1495-1504`) runs `removeNodes`/`insertNodes` without `withVersionReplacement`, and `remove_node`/`insert_node` do not check `replacing.has(editor)`.
   - Inserting `B1`'s empty paragraph emits `{ kind: "split", whole: b, left: empty, right: b }`, changing `B2.scope.blockIds` to `[empty, "b"]` so both branches now claim the same block ID.

`passage-lifetime.test.ts` did not catch these because its block-branch test used a single-paragraph document split at offset 0.

**Suggested direction:**
- Suppress boundary hooks in `remove_node`/`insert_node` while `replacing.has(editor)` and wrap `applyBlockSwitch`'s node edits in `withVersionReplacement`.
- Handle empty-paragraph deletion/reinsertion explicitly instead of fabricating `merge`/`split` against `next ?? previous`: removing an empty paragraph should only remove that empty block ID from a branch that owns it (without splicing a neighbour's ID into the scope), and reinserting an empty paragraph should only restore it to a branch that previously owned that removed empty block (not expand an unrelated following branch).
- Add multi-paragraph tests for all three cases above (including delayed annotation reads).

## Finding 2: Useful: Disabled first-article toolbar buttons expose dangling `aria-controls` before the session opens

Recommendation: defer
Dropped by mcp:8a68f758-f2c4-4115-a4b8-de1ef162f891: Fixed in 9986bf3 and verified in 2-906e. Disabled controls omit aria-controls until the panels exist. Six local Chromium keyboard trials at 320, 860 and 1,400 px verified the targets on both sides of the first save.

In `app/src/app/document-tools.tsx:38-61`, while `session === null` (before the article's first save), the four disabled buttons set `aria-controls={id + i}` even though the panel `<div id={id + i}>` elements are gated behind `{session && ...}` and not yet rendered in the DOM. Setting `aria-controls={session ? id + i : undefined}` avoids dangling ARIA references before the first save without affecting layout.

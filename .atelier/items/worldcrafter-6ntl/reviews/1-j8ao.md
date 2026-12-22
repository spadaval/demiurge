---
schema: atelier.review
schema_version: 3
round: 1
commit: 08c18ceb9f764e341a16b7dd95fc882a67f505cd
reviewers:
- thread:delegated-task:command%3Amcp%3A30725430-fd62-452b-a7d6-5429b48b1bf5%3Adelegate-task%3A563ea57c-9a7c-4cd7-abb1-3312f0a168a7
model: null
verdict: approve
created_at: 2026-12-22T22:06:25.519Z
---

## Summary

Reviewed the full diff `master...08c18ceb9f764e341a16b7dd95fc882a67f505cd` across all 31 files against every Done when line and the three lead scope additions:

- Read and traced `app/src/trees/records.ts` (including the `Set` fix for `group.removed`), `path.ts`, `request.ts`, and `store.ts` (`settleCopy`), verifying token-budget compatibility against `checkRequest` in `app/src/llm/client.ts` and record/sync invariants.
- Read and traced `app/src/app/story-trees.ts`, `story-tree-page.tsx`, `story-tree-layout.tsx`, `story-tree-sidebar.tsx`, `story-tree.css`, and all shell/router/sidebar/trash/work-guard wiring, verifying layout isolation (`story-tree-layout.tsx` + the `Arrangement` CSS block), read-only behavior, departure/unload guards, and canon isolation.
- Checked `PRODUCT.md`, `DESIGN.md`, and `docs/rebuild/story-trees.md` against the implementation.
- Ran the full `cd app && bun run check` (`tsc --noEmit && biome check && bun test`: 4552 passed, 0 failed across 175 files) and `cd app && bun run build` (clean production build).
- Could not check: live generation quality of `DEFAULT_TREE_PROMPT` on a local model or raw completion endpoint, or live Chrome layout at 320/860/1400px (relied on code/CSS inspection and the unit/app tests).

### Sizing

- **Complexity:** high — introduces a new top-level product surface (`/tree/<id>` page, sidebar section, state/generation service, path/request builders, and `settleCopy` command), though cleanly split so layout arrangement stays isolated from state and generation.
- **Value:** high — delivers the core Story trees writing, branching, request inspection, manual editing, and two-device conflict settlement loop required by the mission.
- **Risk of merging it:** low — story trees stay in their own `treeRecords` collection and `isolation.app.test.tsx` verifies zero impact on manuscript, World, Drafts, word counts, download, or writing/Talk requests.

Value justifies the scope; no shrink or blocking issues found.

## Finding 1: Useful: Removing a second tree after folding "Removed story trees" leaves the fold closed

Recommendation: defer
Dropped by mcp:launch:fdf08aafb67e482a528cd54a239e6a7ad281e93f61bdf973ea1d06af6478bc2e: Taken into worldcrafter-l8bu's Scope as a small fix

In `app/src/app/story-tree-sidebar.tsx` (`StoryTreeList`), `<details className="tree-removed" open={removed !== null || undefined}>` has no `onToggle` handler. Removing a first tree sets `removed` to its ID (`open` becomes `true`), opening the fold and focusing its Restore button. If the writer then closes the fold via `<summary>`, React still holds `open={true}`; removing a second tree updates `removed` to the second tree's ID while `removed !== null || undefined` stays `true`, so React leaves `<details>` closed and `RemovedRow` calls `focus()` on a hidden button.

## Finding 2: Useful: SentRequest reloads from storage on every streamed token if open during Try again

Recommendation: defer
Dropped by mcp:launch:fdf08aafb67e482a528cd54a239e6a7ad281e93f61bdf973ea1d06af6478bc2e: Taken into worldcrafter-l8bu's Scope as a small fix

In `app/src/app/story-tree-page.tsx` (`SentRequest`), the `useEffect` that loads the stored request depends on the entire `run` object (`[trees, tree.id, node.id, run]`). When the Request panel is left open on an empty/failed node and the writer clicks `Try again`, `run` changes on every streamed delta (`show({ text })`), issuing a `storage.requests.load()` call per chunk. Depending on `run?.state` (or a saved-request signal) avoids repeated storage reads during streaming.

## Finding 3: Useful: Retrying an empty ancestor node in place doesn't wire Escape or live status, and can race an open manual edit

Recommendation: defer
Dropped by mcp:launch:fdf08aafb67e482a528cd54a239e6a7ad281e93f61bdf973ea1d06af6478bc2e: Taken into worldcrafter-l8bu's Scope as a small fix

In `app/src/app/story-tree-page.tsx` (`TreeSheet`), `writing` only checks `path.at(-1)`. If a failed empty node already has a descendant and the writer clicks `Try again` on that ancestor, the node's own `Stop` button still works, but `Escape`, `WritingStatus`, and scroll-into-view treat `writing` as `null` (`path.findLast(...)` would cover any node on the path). Separately, in `app/src/app/story-trees.ts` (`retry`), `unsettledPath` checks `old.parent`'s ancestors rather than `edits.get().has(node)`, so pressing `Try again` on an empty node while its `NodeEditor` is open streams behind the open editor.

## Finding 4: Useful: A copy for a node deleted on another device can only be restored, not dismissed

Recommendation: defer

In `app/src/app/story-tree-page.tsx` (`TreeCopy`) and `app/src/trees/store.ts` (`settleCopy`), when a `copy` record references a node with no live record (`current: null`), `Choice` only offers "Put it back" because `wanted: RecordWriting` cannot represent keeping the deletion. No current UI command deletes nodes (nodes are pruned), so this is rare, but if sync ever delivers a deleted-node copy the writer cannot dismiss it without restoring the node first.

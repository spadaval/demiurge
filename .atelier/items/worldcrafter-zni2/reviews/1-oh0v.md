---
schema: atelier.review
schema_version: 3
round: 1
commit: d5c5bf5cfe4d49d7095a9343749e8dacbc9d2ba7
reviewers:
- thread:delegated-task:command%3Amcp%3A5af8a494-cee1-4f2e-ac95-9c70036ed561%3Adelegate-task%3A329d7928-d566-4686-ab3e-ad57d2df10bb
model: null
verdict: approve
created_at: 2026-12-22T21:26:16.435Z
---

## Summary

Checked `master...d5c5bf5cfe4d49d7095a9343749e8dacbc9d2ba7` against the Goal, Scope, Done when criteria, and mission decisions (`worldcrafter-n5hu`, decisions 1, 2 and 8):

- Read the full diff across storage (`types.ts`, `internal.ts`, `memory.ts`, `indexeddb.ts`, `contract.ts`, `world-file.ts`), history (`git.ts`, `diff.ts`), sync (`client.ts`, plus `protocol.ts` and `worker/ledger.ts`), workspace/app wiring (`connected-storage.ts`, `bible.ts`, `import-mode.tsx`), the new `app/src/trees/` module and tests, and `docs/rebuild/story-trees.md`, `history.md`, and `sync.md`.
- Verified `master`'s `world-file.ts`, `git.ts`, `memory.ts`, and `indexeddb.ts` directly against this branch: worlds without `treeRecords` keep identical collection key order and v3–v6 manifests/JSON without the `treeRecords` key, while worlds with `treeRecords` write v7, which `master` rejects in both `parseWorldFile` and `readWorld`.
- Checked every `runTreeCommand` path and refusal (including `guardedWrite` retries, cycles through recovered branches, editing hidden/recovered nodes, and unknown/v2 records) and traced two-device sync races (concurrent adds, concurrent edits, same edit at different timestamps, edit vs. delete, marker conflicts, and content-addressed copy records).
- Verified `watchStoryWrites` and `isolation.app.test.tsx` keep `treeRecords` completely out of canon, manuscript counts/order/download, Drafts, continuity checks, and writing/Talk requests.
- Verified `cd app && bun run check`: `tsc --noEmit`, `biome check` (473 files), and `bun test` (4,501 pass, 0 fail across 172 files).

### Size

- **Complexity:** high — introduces a new synced collection (`treeRecords`), bumps IndexedDB to v10 and world files/Git checkpoints to v7, adds conflict-copy preservation to sync, and establishes the `app/src/trees/` record and command contract for later items.
- **Value:** high — foundational enabler for the Story trees mission (`worldcrafter-n5hu`), protecting writer text across backups, Versions, Git bundles, sync, and older builds before UI work begins.
- **Risk of merging it:** medium — touches persistence, world-file serialization, IndexedDB upgrades, Git checkpoints, and sync conflict handling, but has no live UI writers yet, keeps v3–v6 output byte-identical, and is thoroughly tested on both adapters.

The scope is well-sized for the outcome (and cleanly closes the `COLLECTION_NAMES` dump/restore gap noted in `worldcrafter-a8v5`); no shrink or reject needed.

## Finding 1: Useful: `readTree` checks removed-tree membership linearly per node

Recommendation: defer
Dropped by mcp:launch:fdf08aafb67e482a528cd54a239e6a7ad281e93f61bdf973ea1d06af6478bc2e: Taken into worldcrafter-6ntl's Scope as a small fix

In `app/src/trees/records.ts` (line 331), `readTree` checks `group.removed && !group.removed.nodes.includes(node.id)` inside the per-node traversal loop, whereas `group.pruned` already converts `parsed.data.nodes` into a `Set` once in `readTrees` (line 264). At normal tree sizes (hundreds of nodes) this is negligible, but for a very large removed tree (e.g. the 20,000-node stress case in `store.test.ts`), scanning the array on every node is `O(n²)`. Storing `group.removed` as `ReadonlySet<string> | null` makes removed-tree reads linear, matching `pruned`.

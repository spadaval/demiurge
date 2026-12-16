---
schema: atelier.review
schema_version: 3
round: 2
commit: 0913ba85438a41abb605daf86fa68ae0f5bd9c81
reviewers:
- thread:delegated-task:command%3Amcp%3A4745267e-1b40-4473-a481-b04e4e2dbd30%3Adelegate-task%3A43f6a335-d25d-45d3-b5c1-27b283449a63
model: null
verdict: conditional
created_at: 2026-12-16T18:35:57.833Z
---

## Summary

Reviewed the round-2 changes (`6223201a0c978d6c4b1d11455d36a9fac5e931bc..0913ba85438a41abb605daf86fa68ae0f5bd9c81`) and re-checked the revision, bundle, storage, and UI integration across `master...0913ba85438a41abb605daf86fa68ae0f5bd9c81`.

Verified locally:
- `cd app && bun run check`: `tsc --noEmit`, `biome check` (318 files), and all 2,125 tests across 111 files pass.
- `cd app && bun run build`: production build and `scripts/offline.ts` pass cleanly.
- Verified `1-q69p.1`, `1-q69p.2`, and the round-1 deferred whitespace-label finding (`1-q69p.3`): `RevisionConflict` propagates cleanly through `transact` -> `checked` -> `attempt` with `kind: "concurrent"`, `WriterHistory` separates checkout warnings (`problem`) from auto-checkpoint failures (`autoProblem`) and clears `autoProblem` on recovery, `HistoryDialog` checks `!view.baseMatches` before `!view.hasChanges`, and blank milestone/proposal inputs are rejected without withdrawing proposals or adding no-op milestones.
- Ran a live native-Git probe with `bun -e` against `exportBundle`, `importBundle`, and `repo.checkout({ kind: "adopt" })` for a second commit on a native Git branch whose prior tip was adopted onto Main; that reproduced the merge-base defect recorded in Finding 3 below.
- Did not run interactive Chromium checks (verified UI logic and build output directly).

## Finding 1: Important: Native Git branches imported after a recovery snapshot or Main move get `base = head`, blocking adoption and misreporting "Make changes in this draft first."
Recommendation: fix now
Was: 1-q69p.1
Response: fixed in 629116db4ee231afe07261d0e9eb0b6dfc27a99f
Now: fixed

Verified `app/src/history/bundle.ts` now walks Main's parents on import, `app/src/app/history-dialog.tsx` checks `!view.baseMatches` before `!view.hasChanges`, and `app/src/history/repository.test.ts` covers both adoption after a recovery snapshot/unchanged checkpoint and blocking after a genuine edit on Main. (A separate merge-base edge case after a prior adoption is filed as Finding 3 below.)

## Finding 2: Important: Background auto-checkpoint CAS collisions leave a stale error alert stuck in the sidebar rail
Recommendation: fix now
Was: 1-q69p.2
Response: fixed in 629116db4ee231afe07261d0e9eb0b6dfc27a99f
Now: fixed

Verified `RevisionConflict` in `app/src/storage/revisions.ts` and `indexeddb.ts`, `kind: "concurrent"` classification in `app/src/history/repository.ts`, `autoProblem` isolation and clearing in `app/src/app/history-control.tsx`, and the concurrent-save regression test in `app/src/history/repository.test.ts`.

## Finding 3: Important: `commonAncestor` picks the pre-adoption Main parent instead of the adopted draft tip on follow-up native Git commits

Recommendation: fix now

In `app/src/history/bundle.ts` (lines 139–152), `commonAncestor` returns the first commit encountered during a BFS from `main` that appears in `incoming`:

```ts
const pending = new Set([main]);
for (const id of pending) {
  if (incoming.has(id)) return id;
  const { commit } = await readCommit({ ...local, oid: id });
  for (const parent of commit.parent) pending.add(parent);
}
```

Because `Repository.checkout` writes every adoption commit on Main with parents `[active.head, source.head]` (`app/src/history/repository.ts:280`) where `active.head` (`M1`) is an ancestor of `source.head` (`D1`), BFS always queues `M1` ahead of `D1`.

In the normal iterative native-Git workflow (export `world.bundle` at `M1` -> commit `D1` on branch `alt` -> import and adopt `D1` onto Main as `M2` with parents `[M1, D1]` -> commit follow-up `D2` on `alt` and import a second bundle), `incoming` contains `{D2, D1, M1}`. BFS from `M2` visits `M1` before `D1`, sees `incoming.has(M1)`, and returns `M1` instead of `D1`. Reproduced locally with native `git` and `importBundle`: `imported.base` is set to `M1` (`sameWork(M2, M1) === false`) instead of `D1` (`sameWork(M2, D1) === true`), so Demiurge rejects adopting `D2` and reports `"Main differs from the starting point"` even though Main has no edits since adopting `D1`.

Condition to merge:
- In `app/src/history/bundle.ts`, compute a true lowest common ancestor (merge-base) instead of stopping at the first BFS hit: collect Main's reachable commits in BFS order once per `importBundle`, filter to `common = [...mainAncestors].filter((id) => ancestors.has(id))`, collect all strict ancestors of `common` via `commits` into a `dominated` set, and pick `common.find((id) => !dominated.has(id))` (falling back to `head` when `common` is empty).
- Add a regression test in `app/src/history/repository.test.ts` verifying that importing a follow-up commit on a native Git branch after its earlier commit was adopted onto Main sets `base` to the adopted commit and allows adoption.

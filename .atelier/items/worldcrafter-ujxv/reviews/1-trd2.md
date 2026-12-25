---
schema: atelier.review
schema_version: 3
round: 1
commit: 6fbd42c63ce4ff2e217e0a159191a8fe704f8078
reviewers:
- thread:delegated-task:command%3Amcp%3A1b796040-2507-46eb-8a72-7b325e62ad55%3Adelegate-task%3Ac9ef3f33-005b-4949-8ec8-9c139bd417df
model: null
verdict: conditional
created_at: 2026-12-25T17:14:06.569Z
---

## Summary

Reviewed the full diff `master...6fbd42c63ce4` across `app/src/sync/combine/merge.ts`, `app/src/sync/combine/sync.test.ts`, `app/src/sync/combine/trial-checks.ts`, `app/src/sync/combine/trial.test.ts`, `app/src/undo/merge-trial.ts`, `app/src/undo/merge.test.ts`, `docs/rebuild/sync.md`, and the Report in `.atelier/items/worldcrafter-ujxv/item.md`.

Verified by reproducing and running:
- Reproduced all four failing seeds on `master` (`76f522cc`): `18747` (12 steps), `524823` (9 steps), `720255` (11 steps, `listed ‹686› is lost`), and `740018` (32 steps, `listed ‹751› is lost`).
- Traced seed `18747` step by step on `master` and verified the Report's account of each device's actions and the sync-order limit documented in `docs/rebuild/sync.md`.
- Reproduced the exact scenario of the new `sync.test.ts` test on `master` and confirmed it fails without the `merge.ts` fix (`open(c.world)` is `[]` instead of `[["version:r1/v2", [GONE]]]`).
- Ran all four seeds, fresh spot-check seeds (`combine-trial.ts 800001 500 80 deletions`, `merge-trial.ts rule 800001 10 900 deletions`, `merge-trial.ts rule 800101 10 900 dismissals`), `bun run check:fast` (lint, types, full suite), and standalone `bun test src/undo/merge.test.ts` (92 passed; `merge.test.ts` hit its 60s timeout only when run concurrently with the trial commands) on the submitted tree `6fbd42c63ce4`.
- Verified `wentWithRecord` against a constructed `World` with an open `ended: "gone"` listing on a live document and an empty `deleted` map, confirming it vacuously returns `true`.
- Could not re-run the full 12-minute merge-trial sweep or 40,000-seed combine-trial sweep from the Report.

### Sizing

- **Complexity:** low — one small helper (`wentWithPassage`) in `merge.ts`, narrow trial-check adjustments in two test files, and two paragraphs of docs.
- **Value:** high — fixes a real conflict-loss bug on passage alternatives (`524823`), diagnoses all four failing seeds, and restores green sync/merge trial sweeps.
- **Risk of merging it:** low — the production change in `saysOf` matches `withBranch` and is well-scoped; the only issues are two overly permissive gaps in the new merge-trial oracle helpers.

## Finding 1: Important: `wentWithRecord` vacuously returns `true` for any open `ended: "gone"` listing

Recommendation: fix now

In `app/src/undo/merge-trial.ts:1277-1302`, `wentWithRecord` filters listings with `!listed.ended`:

```ts
const listings = (conflict?.texts ?? []).filter(
  (listed) => !listed.ended && textsOf(listed).includes(text),
);
if (!conflict || listings.length === 0) return true;
```

`copiesIn(side)` uses `openConflict(held, side)`, which treats both `!listed.ended` and `listed.ended === "gone"` (when `placeOf(conflict, side) !== null`, i.e., a live document or passage) as open. When a text's open listing(s) on `side` have `ended === "gone"` on a live record, `listings` is empty on every entry of `side`, so `[...side].every(...)` vacuously returns `true` — even when `deleted` is empty, the record is live in `merged`, and `other` never settled the listing. The same happens if `side` has one `!listed.ended` listing on a deleted record and a second `ended === "gone"` listing on a live record. In addition, line 1299 (`settled.get(...)`) treats `ended: "gone"` on `other` as settled, though `"gone"` means dismissed only while the place was deleted.

This makes `checkMerge` silently pass a lost re-opened `ended: "gone"` listing, wider than what the Report states `wentWithRecord` lets through.

**Condition:** In `wentWithRecord`, match open listings the same way `openConflict` does (`!listed.ended || (listed.ended === "gone" && placeOf(conflict, side) !== null)`), require at least one matching open listing (`found = true`) so it cannot return `true` vacuously, and require `other` to have settled each listing with `"dismissed"` or `"taken"` (not `"gone"`). Re-run `bun run check` and the `720255` / `740018` trials after the fix.

## Finding 2: Important: `noteSettledSince` records a taken or in-place text as `listed` instead of `spare`

Recommendation: fix now

In `app/src/undo/merge-trial.ts:939-955`, `noteSettledSince` always records `removed[side].set(copy, OWN)` (i.e. `listed <text>`), without distinguishing `spare <text>` as `note()` does at lines 806-816:

```ts
if (
  copy.startsWith("listed ") &&
  !is.has(copy) &&
  listingsOf(now(side), textOf(copy)).some(
    ({ id, ended }) => ended && settled.has(id),
  )
)
  removed[side].set(copy, OWN);
```

In `merge-trial.ts`, `removed[side].has("listed <text>")` authorizes `checkMerge` (line 1421) to drop **`placed <text>`** as well as `listed <text>`, whereas `spare <text>` (line 1433) only authorizes dropping `listed <text>` because "Who dismisses that refuses nothing, and still has the text" (lines 681-684). If the writer settled a listing after the merge by **taking** it (`ended === "taken"`) or while the same words stand in place (`is.has("placed " + text)`), undoing the merge should not mark `<text>` as refused by `OWN`. Similarly, `ended === "gone"` in `settledIn`/`noteSettledSince` only means dismissed while deleted, not permanently dismissed.

**Condition:** In `noteSettledSince` (and `settledIn`), only count `"dismissed"` / `"taken"` (not `"gone"`), and when `is.has(\`placed ${text}\`)` is true — or when none of the matched listings settled since the merge was `"dismissed"` (only `"taken"`) — record `spare ${text}` instead of `listed ${text}`. Re-run `bun run check` and seed `740018` (and a short dismissals sweep) after the fix.

## Finding 3: Useful: `checkListed` in `trial-checks.ts` treats `ended: "gone"` on `local` as ended

Recommendation: defer

In `app/src/sync/combine/trial-checks.ts:1046-1049`, the new `ended` callback passed to `checkListed` checks `one.ended && listedKey(one) === listedKey(text)`. Because `"gone"` is truthy, a listing that `local` only dismissed while its document or passage was deleted (`ended: "gone"`) satisfies `ended(unit, text)` even though `checkListed` runs for live `now` where `"gone"` listings should stay open. Narrowing to `one.ended === "dismissed" || one.ended === "taken"` matches the comment and prevents `"gone"` from masking a dropped conflict on a previously overwritten text.

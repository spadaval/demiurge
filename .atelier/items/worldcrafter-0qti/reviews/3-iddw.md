---
schema: atelier.review
schema_version: 3
round: 3
commit: 2fb1832b598d19e4c3015309039cfbb216ebc56a
reviewers:
- thread:delegated-task:command%3Amcp%3A381ff07e-f53b-4441-9948-b2c383a9be56%3Adelegate-task%3Abb11c22f-8e74-48fc-8681-7f28ebb1b36d
model: null
verdict: approve
created_at: 2026-12-25T16:19:46.567Z
---

## Summary

Reviewed the full branch diff (`git diff master...2fb1832b598d19e4c3015309039cfbb216ebc56a`) and the round 2 → round 3 delta (`80116e54..2fb1832b`).

### What I checked and how

1. **Diff audit against `master`:**
   - Confirmed nothing of `presumed`, `compared`, or the round 1/2 `taken && sameText(text, place)` guard remains. `app/src/sync/combine/merge.ts`, `app/src/sync/combine/rebase.ts`, `app/src/sync/combine/merge.test.ts`, and `app/src/undo/merge.ts` are identical to `master`, so a deleted document's texts are handled exactly as on `master`.
   - Confirmed the only remaining production change in `app/src/sync/combine/` is the `isSettled` check in `joinTexts` (`app/src/sync/combine/conflicts.ts:187-221`). Exhaustively checked all 64 `(old, server, local)` combinations of `Ended | undefined`: in a single combine, all 8 changed triples strictly move `ended` earlier in `ORDER` (from `"taken"`/`"dismissed"` to `undefined`/`"gone"`), and `joinTexts` stays symmetric between sides. Across a two-step three-party chain, resetting `"taken"` back to `undefined` can drop a text where `master` keeps it in one narrow case where a third party explicitly dismisses and overwrites a text that already stood beside itself (recorded as deferred Finding 2).
   - Confirmed `aroundChange` (`app/src/undo/bring.ts:164-177`) cleanly catches remotely omitted optional parts on whole-record deletions (`after === null && held?.parts.size !== parts.length`).
   - Confirmed `app/src/undo/merge-trial.ts`: redo cut filtering (`!copy.startsWith("placed ")`) keeps only conflict-list settlements (`listed ` / `spare `); `offeredAgain` (`merge-trial.ts:1187-1204`) is used solely in the "is back, though it was gone or settled in both" check (`merge-trial.ts:1372-1379`), requires `!placed.has(text)`, an open matching entry in the same conflict, a matching text in `placeOf(conflict, base)`, and a whole-record deletion (`!side.has(...)`). It excuses no text that was in place and no listed text going off the list.
   - Confirmed `docs/rebuild/history.md` ("Known limits") records seed 210063 as a repeated listing and `docs/rebuild/sync.md` ("Conflicts") matches the `joinTexts` change.
2. **Pre-fix failure reproduction (running `2fb1832b`'s tests against earlier code):**
   - Against `master`: both `settledApart` tests in `app/src/undo/merge.test.ts` fail and `app/src/undo/bring.test.ts`'s refused partial-deletion assertion fails; all four three-version `settledBetween` tests pass.
   - Against round 2 (`80116e54`): all four three-version `settledBetween` tests and `settledApart(false)` ("and stays listed when Main then writes over it") fail; `settledApart(true)` passes.
   - Against round 1 (`c01201af`): both `stored.test.ts` (memory and IndexedDB, `deleted: true`) and `merge.test.ts` ("a text that stood in place stays listed where the other relies on that, though its document was deleted") fail.
3. **Full check suite and target seeds on `2fb1832b`:**
   - `cd app && bun run check`: passed (`tsc --noEmit`, Biome checked 784 files, **6,123 pass, 0 fail** across 251 files).
   - Target seeds: `merge-trial` `rule` `210063`, `210132`, `300163` (900 steps, `deletions`) and `IndexedDB` `210063`, `210132` (900 steps, `deletions`) all passed with nothing lost.
4. **Fresh independent sweeps on `2fb1832b` (seed ranges disjoint from the Report and rounds 1–2):**
   - `merge-trial` `rule` (900 steps each, 550 runs): `900000..900199` (`deletions`), `920000..920149` (`dismissals`), `930000..930099` (`restores`), `910000..910099` (all) — all passed, nothing lost.
   - `merge-trial` `IndexedDB`: `941000..941019` (20 runs, 240 steps, `deletions`) — passed, nothing lost.
   - `combine-trial`: `40001..45000` (5,000 runs `deletions`, 0 returned; 5,000 runs normal, 2 returned; 80 steps) — all passed, nothing lost.
   - `sync-trial`: `memory` `3001..3200` (200 runs `deletions` and 200 runs normal, 80 steps) and `IndexedDB` `401..425` (25 runs `deletions`, 80 steps) — all passed, nothing lost.

## Finding 1: Important: In a three-version merge chain, `presumed` drops a text that a third version's writer never settled, where `master` keeps it listed
Recommendation: fix now
Was: 2-0dzu.1
Response: fixed in 18aee0500dee39da722a85f80dcb4c36e45eeec9
Now: fixed

Verified: `presumed` and `compared` are removed completely in `18aee050`, deleted documents are handled as on `master`, and all four three-version regression tests pass on `2fb1832b` (and fail on `80116e54`).

## Finding 2: Useful: Across a three-party chain, resetting `"taken"` back to open in `joinTexts` lets a third party's dismissal and overwrite drop a text that `master` keeps listed
Recommendation: defer

In a single combine, the `isSettled` branch in `app/src/sync/combine/conflicts.ts:220-221` only ever lists more. Across two combines with a third version or device still on an earlier pre-settlement base, it can list less than `master` in one narrow case:

- Start with a shared state where `‹main›` (or `"A"`) already stands in place in `b1` **and** is listed open beside itself in `b1`'s conflict.
- Party `v` / `b` takes that text in place (`ended: "taken"`).
- Party `Main` / `a` dismisses it (`ended: "dismissed"`), merges/syncs with `v` / `b` (setting their shared base to `"dismissed"` while `v` / `b` stays `"taken"`), then undoes its dismiss (`ended: undefined`) and merges/syncs again. On `master`, `v` / `b` stays `"taken"`; on `2fb1832b`, `joinTexts` resets `v` / `b` to `ended: undefined`, which now equals the earlier base shared with the third party `w` / `c`.
- Party `w` / `c` (still on the initial shared state) both dismisses the conflict text and writes `‹w_since›` / `"over it"` into `b1`, then merges/syncs with `v` / `b` and `Main` / `a`.
- Reproduced in both `Versions` (`w -> v`, `v -> Main`) and 3-device `syncWorld`: on `master`, `v` / `b`'s `"taken"` beats `w` / `c`'s `"dismissed"` and `combineTexts` keeps `‹main›` / `"A"` listed on all three; on `2fb1832b`, `v` / `b`'s `undefined` matches the base, so `w` / `c`'s `"dismissed"` wins and the text is neither in place nor listed on any of the three.

Deferred because `w` / `c`'s writer explicitly dismissed and overwrote the text (so neither `merge-trial` nor `combine-trial` counts it as lost), it requires the text to have already been listed beside itself before being taken in place, and preserving `"taken"` here would directly break seed `210132`. Worth noting as a nuance to "This only ever lists more" if conflict-settlement state is ever revisited.

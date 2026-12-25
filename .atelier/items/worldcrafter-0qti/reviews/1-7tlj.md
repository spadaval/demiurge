---
schema: atelier.review
schema_version: 3
round: 1
commit: c01201af085a73b3648cb96f768c90af3d4d0f86
reviewers:
- thread:delegated-task:command%3Amcp%3A381ff07e-f53b-4441-9948-b2c383a9be56%3Adelegate-task%3A5f12e71f-aa63-47ac-834f-1c62283963d2
model: null
verdict: approve
created_at: 2026-12-25T15:01:57.023Z
---

## Summary

- **Complexity:** low — targeted changes to conflict joining/combining (`app/src/sync/combine/conflicts.ts`, `app/src/sync/combine/merge.ts`), single-change pre-state validation (`app/src/undo/bring.ts`), stricter trial assertions (`app/src/undo/merge-trial.ts`), tests, and docs, with no new state or moving parts.
- **Value:** medium — resolves both remaining `merge-trial` conflict-list failures (a re-listed settled text and a dropped re-opened listing), tightens the trial by removing the `takenThenDeleted` excuse and filtering redo cuts, and fixes the narrow synced-world deletion hole in `aroundChange`.
- **Risk of merging it:** medium — edits shared conflict-combining rules used by both version merging and multi-device sync, though every case is well-bounded and backed by unit tests and fresh randomized sweeps of both merge and sync.
- **Value vs. cost:** worth merging as built; small, disciplined change that fixes real conflict-list bugs and makes the merge trial strictly tighter.

### What I checked and how

1. **Code and documentation review** of `git diff master...c01201af085a73b3648cb96f768c90af3d4d0f86`:
   - `joinTexts` and `combineTexts` (`app/src/sync/combine/conflicts.ts`): verified every `(old, server, local)` combination for `isSettled` and the new `taken` + `sameText(text, place)` + `has(side.says, text)` guard. When one side settles as `"taken"` and the other as `"dismissed"`, a later re-listing (`undefined` or `"gone"`) wins over the differing settlement unless the taken text still stands in place. Also verified against concurrent multi-device sync (both when the taken text remains in place and when it was overwritten since).
   - `presumed` (`app/src/sync/combine/merge.ts`): sound for whole-record deletions in version merges (`changesBetween` yields `after: null`, leaving `unit.unit !== null` unsigned) and preserves sync's known limit when a device actually wrote a part (e.g., took a text) before deleting its document. Found that deleting a single paragraph/item rather than the whole document leaves `kept.deleted` unset and still re-lists a settled base text (recorded as Finding 1, deferred — repeated listing only, no prose lost).
   - `aroundChange` (`app/src/undo/bring.ts`): `(after === null && held?.parts.size !== parts.length)` cleanly catches remotely omitted optional parts on whole-record deletions without false refusals on local logs (`diffRecord` emits every part of `before` on deletion).
   - `merge-trial.ts`: confirmed both changes only tighten checks — removing the `takenThenDeleted` excuse and filtering `target.cut[0]` to exclude `placed ` entries on redo (`worldcrafter-x09s/1-k14v.2`).
   - `docs/rebuild/sync.md` ("Combining" and "Conflicts") and `docs/rebuild/history.md`: verified both match the code.
2. **Pre-fix reproduction on `master` (`51af3982`, identical `app/` to `master` `01a0cf13`):**
   - Confirmed `bun scripts/merge-trial.ts rule 210063 1 900 deletions` fails (`‹e2› is back, though it was gone or settled in both`, 10 steps) and `210132` fails (`listed ‹723› is lost, and nobody took it out`, 34 steps).
   - Confirmed the new `bring.test.ts` "taken and written over" sequence (not run without the fix in the Report) fails on `master`, re-listing `["d1 block:b1", "‹since›", "‹b1›"]`.
   - Confirmed sync rule seed `18747` (`bun scripts/combine-trial.ts 18747 1 80 deletions`) fails identically on `master` and on `c01201af` (`{"from":{"change":"C-1","device":"C"},"value":{"children":[{"text":"‹138›"}],"id":"e2","type":"p"}} was listed for block:e2 of documents/d2`, 12 steps).
3. **Checks and target seeds on `c01201af`:**
   - `cd app && bun run types && bun run lint`: passed (`tsc --noEmit`, Biome checked 784 files).
   - `cd app && bun test`: passed (**6,118 pass, 0 fail** across 251 files).
   - Target seeds: `merge-trial.ts rule` on `210063`, `210132`, `300163` (900 steps, `deletions`) and `merge-trial.ts IndexedDB` on `210063` and `210132` (900 steps, `deletions`) all passed with nothing lost.
   - Targeted probes: verified concurrent sync re-list vs take (in place vs overwritten), sync take-then-delete offering the text as documented, and version-merge `agreed="dismissed"` / `Main="taken"` / `v="gone"` (both in place and overwritten).
4. **Independent fresh sweeps on `c01201af` (seeds outside the Report's ranges):**
   - `merge-trial` `rule` (900 steps each, 700 runs): `400000..400299` (`deletions`), `420000..420199` (`dismissals`), `430000..430099` (`restores`), `410000..410099` (`all`) — all passed, nothing lost.
   - `merge-trial` `IndexedDB` (240 steps each, 50 runs): `441000..441024` (`deletions`), `443000..443024` (`dismissals`) — all passed, nothing lost.
   - Sync `combine-trial` (80 steps each, 10,000 runs): `20001..25000` (`deletions`, 2 returned) and `20001..25000` (normal, 3 returned) — all passed, nothing lost.
   - Sync `sync-trial` (80 steps each, 550 runs): `memory` `1001..1250` (`deletions` and normal), `IndexedDB` `201..230` (normal) and `201..220` (`deletions`) — all passed, nothing lost.

## Finding 1: Useful: `presumed` only covers whole-record deletions, so deleting a paragraph after settling a brought conflict still re-lists the base text

Recommendation: defer

In `app/src/sync/combine/merge.ts:815-823`, `presumed` is set only when `world.get(nameOf(unit.collection, unit.key))?.deleted === true`. When a version instead deletes a single item (a paragraph `block:b1`, beat, passage, or alternative) from a live record, `kept.deleted` is `undefined`, while `remember(base, [changesBetween(base, v)])` copies `base`'s `block:b1` into `kept.lost`. `saysOf` then returns `[{ value: "‹b1›" }, GONE]` with `presumed: false`, so `combineTexts` still treats `"‹b1›"` as standing in place when settled and re-lists it.

Reproduced on `c01201af` with the same setup as the new test in `app/src/undo/bring.test.ts:285-303` (write `"older"` then `"turn"` in Main, bring `"turn"` into `"v"`, dismiss `"‹b1›"` or take `"‹b1›"` and overwrite with `"other"`), substituting `cut("b1")` for `cutDocument("d1")`, writing `"since"` to `b1` in Main, and merging `"v"` into Main: Main keeps `b1: ‹since›` in place and lists `["d1 block:b1", "‹since›", "‹b1›", "deleted"]` (dismissed) or `["d1 block:b1", "‹since›", "deleted", "‹b1›"]` (taken and overwritten), re-listing the settled `‹b1›`. No prose is lost and versions agree, so this is a rare repeated listing rather than data loss; extending `presumed` to deleted items (`!kept.parts.has(unit.unit)` and checking `sign` on non-`GONE` entries of `says`, since `remember` signs `GONE` for deleted items) would close it too.

---
schema: atelier.review
schema_version: 3
round: 1
commit: 0622e3280593e66a67d3e45f8a02a21c846aafa5
reviewers:
- thread:delegated-task:command%3Amcp%3A31e28896-dc37-4481-b49c-86397fd85774%3Adelegate-task%3A0cb29a4d-3f7a-4e56-8e6f-64c5e94aa67a
model: grok-4.6
verdict: approve
created_at: 2026-12-23T11:46:01.604Z
---

## Summary

Reviewed `master...0622e3280593` against every Done when line, architecture.md "Old Git data", and the choices in the report.

**Sizing:**
- **Complexity:** high — irreversible deletion of Git objects, document snapshots and the regeneration archive, plus a new writer-open path and a changed document-save contract that other missions must keep.
- **Value:** high — the mission outcome is one history, and this is the item that removes the rest.
- **Risk of merging it:** medium — it ships to the live site and the designed deletion cannot be undone by reverting the code, which Sumeet approved; current records are compared store by store, a failed or half-finished removal leaves a world that opens and saves, and `DB_VERSION` stays 13 so a later item can still take 14.

**Checks run:**
- Read `clearOldHistory` / `removeOldHistory`, provenance stripping, document-session save, generator accept/regenerate, world-file snapshot handling, vite/package removal, living docs.
- `cd app && bun run check`: `tsc --noEmit`, `biome check` (579 files), `bun test` (5,095 pass, 0 fail across 203 files).
- Targeted tests for fixture worlds v10–v13, half-finished removal, reader tabs, replaced-text clearing, passage alternatives, select-all delete, repair on load, accept undo, world-file snapshots left out, and the creation-token guard.

**What holds:**
- Writer open empties `gitObjects`, `snapshots`, `snapshotContent`, and `revisions` keys `op:*` / `refs` / `working`. `creationToken` and unknown keys stay. A reader tab writes nothing (`old-git-data.test.ts`, `old-history.test.ts`). Fixtures from the live build (`world-v10.json`), psh6 (`world-v11.json` / `world-v12.json`) and 0e3x (`world-v13.json`) keep current records, log entries, and each recorded version's name, archive state and note. A failure or close halfway leaves the world open and saveable; the next writer open finishes.
- `isomorphic-git`, `buffer`, the vite Buffer workaround, `app/src/history/`, and the snapshots API are gone. IndexedDB only clears `gitObjects`; nothing reads the objects.
- Documents no longer write snapshots. Select-all + delete after save, accepted AI text, and repair on load are in the log and can be taken back (`document-session.test.ts`, `generate.test.ts`). World files with snapshots open and do not import them. The `sync_conflict` snapshot path was already gone from `client.ts`; this item removes the reason value. Sync sending the log is ezlm's.
- The other-world storage guard still holds after removal.
- Tests that used Git to show records survive now use versions and a world file with history, as the report lists. Coverage that only tested removed Git checkout/bundle code is gone.
- Nothing writes `ai_provenance_archived` or `replaces.content`. Opening as writer strips replaced text, keeps request identity, deletes a replaced record only when it names no request, and leaves passage alternatives (`old-history.test.ts`, `regenerate.test.ts`). **Earlier regenerations** is gone from the writing tools.
- `retention.ts` is gone.
- PRODUCT.md, DESIGN.md and `docs/rebuild/history.md` describe one history. World files still emit an empty `records.snapshots` list so older builds accept them.
- The report gives the line and built-app size figures.

**Choices:** Clearing after open, not in an upgrade, is the right seam: an upgrade failure would shut the world, and an upgrade also runs in a reader tab. Git's list goes only after step 13, and `removeOldHistory` refuses it otherwise. Stripping replaced text as a recorded change keeps the log additive. Empty snapshot/Git stores left in the schema let tpzx take 14 independently.

**Not re-run:** the implementer's one-off Chrome open of the five fixtures (not in the repository). `bun run check:*` trials (need a production build). Sumeet's own world, and a world large enough to time the annotation scan.

Approve. Two useful findings, neither blocking.

## Finding 1: Useful: worldcrafter-ey04 is still open, and worldcrafter-3z9j's lead was not told

Recommendation: defer
Dropped by mcp:launch:3227361d8fced228a9d007786d0efd976c6938679018995372f3e39e786c6735: Told worldcrafter-3z9j's lead on 2026-12-23 that worldcrafter-ey04 has nothing left to do; dropping it is theirs

**Case:** After this lands, worldcrafter-ey04 still sits waiting on a human to enable snapshot thinning that no longer exists.

**What breaks:** `retention.ts` is gone, which is the software part of the Done when line. The rest of that line — tell 3z9j's lead and drop ey04 — the report says was left for this mission's lead. Until someone does that, the backlog still offers work on a thinning rule that cannot run.

**Required fix:** The mission lead tells 3z9j's lead and drops worldcrafter-ey04, as the report already assigns.

## Finding 2: Useful: every writer open reads every annotation to strip replaced text, unmeasured on a large world

Recommendation: defer
Dropped by mcp:launch:3227361d8fced228a9d007786d0efd976c6938679018995372f3e39e786c6735: Taken into the item filed from worldcrafter-m1ro/1-4969.2, which covers both scans

**Case:** Opening a large world as its writer, including after an import or a version switch that can bring copies back.

**What breaks:** `clearReplacedText` lists all annotations on every writer open and, for archived provenance, may read the document. The report did not time that. A slow open would show; it does not lose records. Most worlds skip the document reads.

**Required fix:** Measure on a world the size of `measure:history`'s year, or skip the scan when no provenance record still holds replaced text.

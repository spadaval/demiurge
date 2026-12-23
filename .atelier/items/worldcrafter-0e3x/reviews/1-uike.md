---
schema: atelier.review
schema_version: 3
round: 1
commit: e418c2a5cb5bc7e8b20aecb43d5c719cb71a40e1
reviewers:
- thread:delegated-task:command%3Amcp%3A31e28896-dc37-4481-b49c-86397fd85774%3Adelegate-task%3Ab344392c-5820-4390-9601-bd85b5552c6d
model: grok-4.6
verdict: approve
created_at: 2026-12-23T10:58:15.793Z
---

## Summary

Reviewed `master...e418c2a5cb5b` against every Done when line, decisions 6, 7 and 9, and `.atelier/missions/worldcrafter-cele/architecture.md` (version identity, `refs` carried before Git goes, sync constraints on the log).

**Sizing:**
- **Complexity:** high — a new version store on the change log, irreversible `DB_VERSION` 13, world-file format 8, and restore / Use as Main as whole-world changes that other missions (sync, Git removal) must keep.
- **Value:** high — this is the item that takes Versions and backups off Git, which the mission outcome needs.
- **Risk of merging it:** medium — it ships to the live site and a database at 13 cannot go back, but the upgrade only adds rows, deletes nothing, and failures in the screen show. Real-world upgrade was not run.

**Checks run:**
- `cd app && bun run check`: `tsc --noEmit`, `biome check` (580 files), `bun test` (5,116 pass, 0 fail across 203 files).
- Targeted tests for versions, the v12 upgrade fixture, restore / Use as Main, agent marks, requests across versions, the Versions dialog, history session, work guards, and world-file round trips.

**What holds:**
- Versions lists the versions the log met, carries names / archive / notes out of `revisions["refs"]`, drops the rest with one dismissible notice, and makes the open version Main when Main was never recorded (`versions-upgrade.test.ts`, decision 7).
- One screen browses changes by day and who, names a moment, shows the world then, restores it as one undoable `world/…` change, starts / switches / renames / archives / compares versions, and **Use this version as Main** replaces proposals (`versions-dialog.app.test.tsx`, `world.test.ts`).
- Requests behind accepted AI text and agent marks survive switch, restore, a version started from a moment, and Use as Main.
- Checkpoints, Git bundle export/import, and **Propose to Main** are gone from the app interface. App code no longer constructs a `Repository`. `app/src/history/` remains for tests and `measure:history`, as left for worldcrafter-mnhn. Saves still write the `working` token.
- **Export as JSON** includes history of every version unless turned off, warns that deleted text may be in it, restores into a fresh store, and still omits keys and provider settings. A file without history keeps versions 3–7.
- Switching and restoring refuse the same in-flight work as before, before and after save (`work-guards.app.test.tsx`).
- PRODUCT.md (Versions and JSON backups), DESIGN.md, README.md, and `docs/rebuild/history.md` describe the new screen.

**Not re-run:** `bun run check:versions` (needs a production build). The trial script exists and the same flows are covered in tests. Touch was simulated there, as the report says. Import with history was checked on fake IndexedDB, not in Chrome. Sumeet's own world was not opened.

The leftover Git backup sentence in PRODUCT.md does not stop the Goal. Approve, with Finding 1 deferred.

## Finding 1: Useful: PRODUCT.md still points writers to Git checkpoints as the backup for versions

Recommendation: defer
Dropped by mcp:launch:3227361d8fced228a9d007786d0efd976c6938679018995372f3e39e786c6735: Fixed in worldcrafter-mnhn: PRODUCT.md and docs/rebuild no longer name Git checkpoints as the backup for versions

**Case:** A writer reading **Download manuscript** in PRODUCT.md, or the matching lines in `docs/rebuild/manuscript-download.md` and `docs/rebuild/manuscript-containers.md`, after this item lands.

**What breaks:** The Versions and JSON-backup bullets were updated, but Download manuscript still ends “Settings JSON preserves exact content, alternatives, records and snapshots; Git checkpoints and versions retain their separate backup path.” Bundle export has left the interface, and a JSON file with history is now that path. `manuscript-download.md` still says “JSON restore and Git bundle restore retain…”, and `manuscript-containers.md` still says “JSON and Git bundle exports retain empty containers…”. Someone following those lines would look for a Git bundle that is no longer offered.

**Required fix:** Drop the Git-checkpoint backup clause from PRODUCT.md’s Download manuscript bullet so it matches the JSON-backup bullet. Say the same in the two rebuild docs if they are still meant to describe current export.

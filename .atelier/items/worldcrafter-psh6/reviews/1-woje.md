---
schema: atelier.review
schema_version: 3
round: 1
commit: 7c530b4461bfbe9923c0fd053fa0e8c69f956634
reviewers:
- thread:delegated-task:command%3Amcp%3A45d298fb-84a0-4774-ae53-1a0e51b5394b%3Adelegate-task%3Ab5a71a71-a37c-4730-9b16-fbbb95a6cbb8
- thread:delegated-task:command%3Amcp%3A45d298fb-84a0-4774-ae53-1a0e51b5394b%3Adelegate-task%3Abc5de644-98d4-4555-b94f-ca7ba5771ea9
model: grok-4.6
verdict: conditional
created_at: 2026-12-23T04:03:14.474Z
---

## Summary

Reviewed `master...7c530b4461bf` (66 files) against the Goal, Scope, and every Done when line, plus `architecture.md` and decisions 3–4 and 7 in mission `worldcrafter-cele`.

Read the format and both adapters (`change-log.ts`, `indexeddb-history.ts`, `memory-history.ts`, `origin.ts`, the `indexeddb.ts` / `memory.ts` write paths, `installCheckout` / `recordCheckout`, `sameWork` in `history/git.ts`) and the origin wrapping at document sessions, generation, the agent runner, Talk, proposals, bookkeeping, story trees, sync, and passage commands.

Checked the claims that could fail by running, in a detached worktree of `7c530b44`:

- `bun test` on `change-log.test.ts`, `history-upgrade.test.ts`, `document-session.test.ts`, `memory.test.ts`, `indexeddb.test.ts` (380 tests, including the 300-step memory property run, the IndexedDB run with switches and restores, the v10 fixture upgrade, and the adapter contract for every save/delete/batch/restore path)
- `bun test` on `runner.test.ts`, `talk.test.ts`, `generate.test.ts`, `passage-boundaries.test.ts`, and `src/history/` (181 tests, including a failed/resumed/paused agent run as one change, Talk attribution, generation-through-accept paragraph history, and passage commands vs typing)

All 561 of those passed.

Did not run `cd app && bun run check` in full (claimed 4,675 tests), `bun run build`, or `bun run measure:history`. Did not open the app by hand or a world of Sumeet's. The cost table in `docs/rebuild/history.md` was read, not remeasured.

## Size and Verdict

- **Complexity:** high — a new log format and indexes, recording inside every storage transaction, origin wrapping at every writer, `DB_VERSION` 11, and a contract later items must keep.
- **Value:** high — the rest of the mission stands on this recording.
- **Risk of merging it:** high — Cloudflare will upgrade live worlds to schema 11 on open, that upgrade does not revert, and a wrong log is silent until undo and history screens land. Git and snapshots still run.

The value is worth that cost. The Done when lines hold, with one wrong label on a path the Versions screen already uses. The fix is exact, so this review approves conditionally.

## Finding 1: Important: Adopting a version is recorded as `restoreVersion`

Recommendation: fix now

`recordCheckout` in `app/src/storage/indexeddb-history.ts` sets the change's label with `from === to ? "restoreVersion" : "switchVersion"`. Adopt stays on Main (`from === to`), so it is stored as a restore.

`Repository.checkout` already tells them apart: adopt writes `Adopted ${name}` into the Git operation journal, restore writes a restore. The change log is what later items will read once Git is gone, and `HistoryChange.label` is the name for what was done (`docs/rebuild/history.md`, "Saying who made a change").

`history-upgrade.test.ts` checks that adopt is one `checkout` on Main with a nonempty diff, and that sessions kept from the other version do not refuse it. It does not check `label`. Restoring a checkpoint of Main is also a `checkout` on Main with a nonempty diff, so the two cannot be told apart from the entry.

This is a case the Versions screen already offers. Undo and paragraph history would treat an adoption as a restore of Main.

**Condition to merge:**

- Thread the checkout action kind from `Repository.checkout` through `RevisionStorage.publish` into `recordCheckout`.
- Set `label` to `adoptVersion` when the action is adopt, `restoreVersion` when it is restore, `switchVersion` when it is switch.
- In `history-upgrade.test.ts`, assert the adopt entry's `label` is `adoptVersion` (and that a restore on the same version still says `restoreVersion`).

## Finding 2: Useful: A switch can bring back a request or session this world already deleted

Recommendation: defer
Taken: worldcrafter-g3nh by mcp:launch:3227361d8fced228a9d007786d0efd976c6938679018995372f3e39e786c6735

`installCheckout` keeps the live `requests` and `agentRecords` stores and then `putLive`s each record from the checkpoint whose key is missing (`getAllKeys` only). A tombstone is not a live key, so a request or session that was deleted here and still exists in the destination checkpoint is written back and its tombstone cleared.

Requests are almost never deleted in the app today, and decision 4 is about not dropping them on a switch. Consulting tombstones (or recording the resurrection as a link on the checkout) can wait until something actually deletes these records in normal use.

## Finding 3: Useful: Retrying a split generation save writes the writer's part a second time

Recommendation: defer
Taken: worldcrafter-bmku by mcp:launch:3227361d8fced228a9d007786d0efd976c6938679018995372f3e39e786c6735

While a generation streams, `writeStep` in `document-session.ts` can commit the writer's document first and the generating segment in a second transaction. If the second fails, the step stays queued. Retry always saves the writer's document again (`updatedAt` moves), so the log gains another command or typing entry for the same words, then retries the generation write.

The implementer already named this split. IndexedDB failures mid-save are rare, the retry does keep going, and a time-only extra entry is not listed as a change (`subjectsOf` skips parts-empty edits). Fix it when undo has to walk these entries.

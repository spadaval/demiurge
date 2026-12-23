---
schema: atelier.review
schema_version: 3
round: 1
commit: 95d8490f208a845dd1a7206a51bc0a47a6c43f08
reviewers:
- thread:delegated-task:command%3Amcp%3Aba898017-5343-4195-be03-6d5705aa11c3%3Adelegate-task%3Ab7b4d7b0-0092-416f-8aab-44dad797f371
model: null
verdict: changes
created_at: 2026-12-23T06:54:56.138Z
---

## Summary

Reviewed `master...95d8490f208a` against the Goal, Done when, Scope, mission `worldcrafter-ezlm`'s `architecture.md` and `decisions.md`, and mission `worldcrafter-cele`'s `architecture.md` ("Going live" and shared-file agreement):

- Read the D1 migration (`app/migrations/0001_worlds.sql`), `app/wrangler.jsonc`, Worker routing/Access/SQL handlers (`app/src/worker/index.ts`, `access.ts`, `worlds.ts`, `testing.ts`), sync protocol/bundle/device/transport/client (`app/src/sync/*`), sync storage and all seven files shared with `worldcrafter-cele` (`change-log.ts`, `indexeddb.ts`, `indexeddb-history.ts`, `indexeddb-sync.ts`, `sync-store.ts`, `memory.ts`, `memory-history.ts`, `types.ts`, `contract.ts`), the v11 upgrade fixture and test (`fixtures/world-v11.json`, `history-upgrade.test.ts`), measurement scripts (`app/scripts/measure-sync*`, `chrome.ts`), callers, and docs (`docs/rebuild/sync.md`, `history.md`, `story-trees.md`, `PRODUCT.md`).
- Checked out `95d8490f208a` detached in this checkout and ran `cd app && TMPDIR=/var/tmp bun run check`: `tsc --noEmit`, `biome check`, and all 4,672 tests in 182 files passed.
- Verified each finding below with standalone `bun -e` reproductions against the submitted code. Did not re-run `bun run measure:sync` or live `workerd` D1.

### Size and verdict

- **Complexity:** high — adds the D1 schema, Worker SQL handlers, sync protocol, sync client, `DB_VERSION` 12 storage stores (`storage.sync`), and `lineSpans` history-reader support across both adapters, establishing the contracts five downstream sync items build on.
- **Value:** high — proves the D1 tables, protocol, and log exchange end to end before combining and UI work begin.
- **Risk of merging it:** medium — `DB_VERSION` rises from 11 to 12 on the live site (verified on the `3c653cbf` fixture) and shared storage/history files change, while `DB` stays unbound in `wrangler.jsonc` and nothing in the app calls the sync client yet.

The scope fits the outcome with no overreach, and the overall design is clean and well tested. Two fix-now findings need to be addressed before merging: a race on page 1 of `records` that can silently drop records when opening a world, and missing `documentId` metadata (`about`) when a device edits an annotation created on another device.

## Finding 1: Important: `records` can silently drop records on page 1 when a push lands between its size and body queries

Recommendation: fix now

In `app/src/worker/worlds.ts` (`records`, lines 346–376), the handler reads row sizes in a first query (`SELECT size ...`), picks `rows = fitting(sizes)`, and then runs `[SELECT collection, key, part, body ... LIMIT ?6, SELECT rev FROM worlds]` in a second batch, returning `more: rows < sizes.length`.

If another device pushes between those two queries during **page 1** (`after: null`) and adds a record (or splits an existing record into more parts), the second batch executes at the new revision `R + 1` with the old `LIMIT` and `more: false`. Because `currentRecords` in `app/src/sync/client.ts` has no earlier page's `rev` to compare against on page 1 (`rev ??= page.rev`), it accepts the truncated page as the complete world at `R + 1`:

- Added records beyond `LIMIT` are silently dropped, while `openWorld` sets `agreed: R + 1` so later syncs pull only after `R + 1` and never fetch them; `agreed` permanently disagrees with the server.
- If an existing record grew across a row split, `LIMIT` cuts off trailing `part` rows while returning `more: false`, causing `openWorld` to fail JSON parsing.

Reproduced directly against `worker/worlds.ts` and `sqliteD1()`: with `probe/a` at rev 1, injecting a laptop push of `probe/b` (rev 2) immediately after `records`'s `SELECT size` query caused `openWorld` on the phone to succeed with `agreed: 2` and `["probe/a"]` while the server and laptop held `["probe/a", "probe/b"]`.

Fix: read `SELECT rev FROM worlds WHERE world = ?1` in the same batch as `SELECT size ...`, and if the second batch's `rev` differs from the first's, re-read sizes and bodies (bounded, returning a 409/retryable error if it keeps moving). Add a test covering a push landing between the size read and body read on page 1.

## Finding 2: Important: `packed` drops an annotation's `documentId` when edited by a device that did not create it

Recommendation: fix now

In `app/src/sync/client.ts` (`packed`, lines 281–299), when an entry updates an annotation without changing `documentId` (`documentInParts(change) === undefined`), `packed` looks up `documentId` with `storage.history.recordAt({ device, seq }, "annotations", key)`.

Because `history.recordAt` replays only this device's own entries from its own start state, any annotation created on another device after this device's last `start` replays over `undefined`, returning a partial record with `documentId: undefined`. `JSON.stringify` strips that entry from `about`, so the receiving device stores the entry without indexing `doc:<documentId>` in `historyTouches`. Document-scoped history (`worldcrafter-m2op` and any `historyTouches` query for that document) will silently miss cross-device edits to annotations (beats, passage branches, notes).

Reproduced directly on IndexedDB: laptop creates document `d1` and turns sync on; phone opens the world, creates annotation `n2` (`documentId: "d1"`) and syncs to laptop; laptop edits `n2` (same `documentId`) and syncs back to phone. Inspecting `historyTouches` on phone for laptop's edit change shows only `["record:annotations/n2", "world"]` — `"doc:d1"` is missing.

Fix: when `recordAt` does not yield a `documentId` (it still handles annotations created and deleted before `turnOn`), resolve `documentId` from the agreed/current state (e.g. `storage.sync.agreed([{ collection: "annotations", key }])` or the replayed records in `advance`), since any annotation edited in a push without `field:documentId` in the push's parts existed at the agreed revision. Add a test where one device creates an annotation and another edits it, checking that `about` carries `documentId` and the receiving device indexes `doc:<documentId>` in `historyTouches`.

## Finding 3: Useful: IndexedDB `recordAt` returns a corrupted record for a middle span after a second device rename

Recommendation: defer
Dropped by mcp:a74d37f6-8309-493e-a9ef-de12e71d1607: Fixed in round 2 at 53ccf78a by the lead's ruling, and judged fixed by both round 2 reviewers

After two renames of a world (e.g. `was -> copy` at seq 2, then `copy -> third` at seq 4), `storage.history.recordAt({ device: "copy", seq: 4 }, "documents", "d")` returns `{ id: "d", updatedAt: 4, title: "", content: [] }` on IndexedDB while memory storage returns the full document `{ id: "d", updatedAt: 4, title: "d", content: [...] }`.

Two causes interact:
1. `readRecordAt` in `app/src/storage/indexeddb-history.ts` checks `device === log.device` to decide whether to use `lineSpans(log)` or `lineSpans({ device })`, so querying an earlier span in `log.line` misses the start state and earlier edits from prior spans.
2. `renameDevice` in `app/src/storage/indexeddb-sync.ts` leaves `["start", was, version, seq]` in `historyMeta` even when `seq < from` (so `historyStates` for `seq` lives under an earlier ID, not `was`).

Reproduced directly comparing `createMemoryStorage()` and `openIndexedDbStorage()`. Only affects worlds renamed more than once when reading `recordAt` on a middle span.

## Finding 4: Useful: IndexedDB `sync.write` silently drops received entries when `changes` is empty

Recommendation: defer
Dropped by mcp:a74d37f6-8309-493e-a9ef-de12e71d1607: Fixed in round 2 at 53ccf78a by the lead's ruling, and judged fixed by both round 2 reviewers

In `app/src/storage/indexeddb-sync.ts` (`receive`), `held` is mapped from `changes` and passed to `whenAll(held, abort, ...)`. Because `whenAll` in `app/src/storage/indexeddb-history.ts` is a no-op when `requests` is empty (`const last = requests.at(-1); if (last) ...`), passing a `ReceivedEntries` with `entries.length > 0` and `changes: []` skips validation, skips storing the entries, and never calls `done()` (also dropping any subsequent items in `received`), while still committing `to`, `revisions`, `agreed`, and `live`. `createMemoryStorage()` throws `entry <seq> has no change` and rolls back.

Reproduced directly against both adapters. Currently masked in `client.ts` because `decodeBundle` rejects missing changes before calling `storage.sync.write`, so it only affects direct callers of `StorageAdapter.sync.write`.

## Finding 5: Useful: `fetchLog` with a small `pages` cap stalls indefinitely on a multi-page bundle

Recommendation: defer
Dropped by mcp:a74d37f6-8309-493e-a9ef-de12e71d1607: Fixed in round 2 at 53ccf78a by the lead's ruling, and judged fixed by both round 2 reviewers

In `app/src/sync/client.ts` (`fetchLog`, lines 815–862), the `for (let page = 0; page < pages; page += 1)` loop increments `page` on every `pullPage` call, even when `arrived.length === 0 && more` (a multi-part bundle still buffered in `joiner`). If a caller passes a `pages` cap smaller than the number of pages one bundle spans (e.g. `fetchLog(connection, 1)` on a bundle over ~500K chars compressed, such as a large `start` state), `fetchLog` returns `ok(false)` without advancing `state.log.next`, so calling it again repeats from the same cursor forever.

Currently `pages` defaults to `Infinity` and no app code calls `fetchLog` with a small cap yet, so this is safe to defer until `worldcrafter-avfl` wires background log fetching (incrementing the counter only when a revision completes ensures every call makes forward progress).

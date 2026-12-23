---
schema: atelier.review
schema_version: 3
round: 1
commit: 5d077ae2b25ba4ecbe9b6fe845ecf38a871cf201
reviewers:
- thread:delegated-task:command%3Amcp%3A8932dd9e-2156-460b-a8a3-e1cae7db9b47%3Adelegate-task%3A81d0f6b7-d0ac-4b4a-ad3c-64844161421f
model: null
verdict: changes
created_at: 2026-12-23T05:21:08.449Z
---

## Summary

I reviewed mission `worldcrafter-ezlm` (`mission.md`, `decisions.md`, `architecture.md`) and all seven of its items (`worldcrafter-jy7w`, `worldcrafter-tpzx`, `worldcrafter-avfl`, `worldcrafter-qzzq`, `worldcrafter-m2op`, `worldcrafter-9xrl`, `worldcrafter-zcsu`) as they stood at commit `5d077ae2b25b`. I checked the plan's claims against the repository and the in-flight dependency commits named in `architecture.md`: `worldcrafter-psh6` (`d643f869`: `change-log.ts`, `indexeddb.ts`, `indexeddb-history.ts`, `talk/talk.ts`, `docs/rebuild/history.md`, `scripts/measure-history.ts`), `worldcrafter-cphx` (`cec2af41`: `undo/plan.ts`, `undo/undo.ts`, `undo/workspace.ts`, `app/undo.ts`, `workspace/workspace.ts`), current `worker/index.ts`, `worker/access.ts`, `wrangler.jsonc`, `storage/types.ts`, `storage/world-registry.ts`, `storage/world-file.ts`, `talk/records.ts`, `agent/records.ts`, `trees/records.ts`, `story/store.ts`, `story/wiki.ts`, and sibling mission `worldcrafter-cele` (`worldcrafter-x81a`, `worldcrafter-m1ro`, `worldcrafter-0e3x`). I did **not** read the other round-1 reviewer's file before writing this review or entering my verdict. I did not run live Cloudflare or Wrangler checks, since this is a plan review.

- **Complexity:** high — introduces a multi-device log-sync subsystem, three-way combining and conflict model, D1 schema and transactional protocol, and live editor/store reconciliation across seven items.
- **Value:** high — delivers the core multi-device writing, shared history, and D1 server-record foundation Sumeet asked for (and unblocks MCP and publishing).
- **Risk of merging it:** high — silent data loss, corrupted intermediate history/undo states, cross-device divergence, or broken Access isolation are all possible if the log, combining, and auth contracts are underspecified.

The scope and phasing across the seven items are tight and well matched to the Outcome, so no `Shrink:` or `Reject:` finding is warranted. However, several foundational design assumptions in `architecture.md`, `decisions.md`, and the first four items contradict the actual `worldcrafter-psh6` / `worldcrafter-cphx` / `worker` code and need to be settled before implementation starts.

## Finding 1: Critical: Agreed state cannot be rebuilt with `recordAt` across multiple devices or during background log download

Recommendation: fix now

`architecture.md` ("A sync — Agreed state") says: *"Combining compares three states: what the devices last agreed on, the server's and the local one. The log can rebuild the agreed state of a record (`recordAt`), if sync stores its place in the log each time."* This breaks Mission Criteria 1 and 2, `worldcrafter-jy7w` Done when #6, and `worldcrafter-tpzx` Done when #1–#4 and #7 in two normal-use cases:

1. **Multi-device history:** In `app/src/storage/indexeddb-history.ts` (at `d643f869`), `readRecordAt({ device, seq }, collection, key)` looks up only `["start", device, version, from]` and replays only that single device's `historyEntries`. `worldcrafter-jy7w` explicitly keeps log readers single-device (*"The log readers go on giving this device's history correctly"*), and multi-device ordering is deferred to `worldcrafter-m2op` (Item 5) — *after* `worldcrafter-tpzx` (Item 2). After the very first sync where two devices have both contributed entries, `recordAt` cannot reconstruct the agreed state at server revision `R`.
2. **Records-first startup on a new device (Decision 6):** `worldcrafter-jy7w` Done when #6 requires a newly opened device to download current records at revision `R`, start writing immediately, and fetch the log (`1..R`) in the background. If another device pushes `R+1` before that background log download finishes, the new device has no local `start` entry or prior log for `1..R` to replay forward from, yet must still perform a three-way combine.

**What to change in the plan:** Replace the `recordAt` assumption in `architecture.md` (and make it explicit in `worldcrafter-jy7w` / `worldcrafter-tpzx`) with a mechanism that works with multi-device history *and* before background history finishes — for example, capturing a per-record base snapshot in IndexedDB the first time a record is modified locally after an agreed revision (only dirty records, cleared on push), or reconstructing the agreed record by reversing this device's own unsent `RecordChange`s once retry semantics (Finding 2) keep the unsent stream clean.

## Finding 2: Critical: Appending un-rebased local entries plus a post-hoc combining entry corrupts intermediate history, breaks cross-device undo, and pollutes push retries

Recommendation: fix now

`architecture.md` ("A sync" steps 2–4 and "Combining is an entry") specifies that unsent entries are never rewritten, that the server line replays *"what others did, then this device's entries as they were made, then one entry that turns that replay into the combined world"*, and that Step 2 commits the combining entry to IndexedDB before Step 3 pushes (looping back to Step 1 if the server moved). This breaks Mission Criteria 1, 2, and 4, `worldcrafter-tpzx` Done when #3 and #4, and `worldcrafter-m2op` Done when #1 and #2:

1. **Corrupted intermediate states in `worldAt`:** Suppose Device A deletes document `d1` (`(A, 1)` sets `after: null`), while offline Device B edits one paragraph `b2` of `d1` (`(B, 1)` carries only `block:b2`). Replaying `(B, 1)` directly after `(A, 1)` in `createReplay` (`app/src/storage/change-log.ts` at `d643f869`) instantiates a malformed stub document holding only `block:b2` — with no `title`, `order`, or other blocks — until `(B, 2)` patches the rest back. Any history view or `worldAt` inspection at `(B, 1)` sees an unreadable document.
2. **Broken `before` chains and cross-device undo (`worldcrafter-m2op`):** If Device A edits `b1` (`"base" -> "A"`) and offline Device B edits `b1` (`"base" -> "B"`), `(B, 1)` sits after `(A, 1)` with `before: "base", after: "B"`, while `(B, 2)` does not touch `b1` because Device B's wording stayed. `planUndo` (`app/src/undo/plan.ts` at `cec2af41`) checks `samePart(current, entry.after)` and restores `entry.before` — so undoing `(B, 1)` restores `"base"` and silently erases `(A, 1)`'s `"A"` rather than reverting to the pre-`(B, 1)` state. Concurrent edits to lists (`order`, `sceneOrder`) similarly leave `(A, 1)`'s `after` overwritten by `(B, 1)` and rewritten by `(B, 2)`, breaking `samePart` checks when undoing `(A, 1)` or `(B, 1)`.
3. **Aborted combining entries stacked on push retry (`tpzx` Done when #4):** Step 2 writes the combining entry `(B, 2)` into IndexedDB *before* Step 3 pushes. If another device pushed `R+2` first, Step 3 fails and Step 4 loops to Step 1. Because `(B, 2)` is already a permanent unsent entry (and local edits `(B, 3)` may already have landed after it), combining cannot *"start again from the newest revision"* cleanly: `(B, 2)` stays in the permanent log as a dead merge patch for `R+1`, followed by a second combining entry `(B, 3)` for `R+2`, risking re-emitted conflicts and conflated local edits.

**What to change in the plan:** Settle both contracts in `architecture.md` and `worldcrafter-tpzx` before coding:
- Define how replay and `worldcrafter-m2op` undo handle a combined push so intermediate un-combined states are never exposed and `undo` never drops a concurrent device's change (e.g., either the server's replayable transition for a combining push is atomic from server `rev` to `rev+1` with original concurrent device entries kept as provenance/attribution rather than blindly replayed onto a different base, or `worldAt`/`recordAt`/`planUndo` treat a combining push as an indivisible merge group with explicit base semantics).
- Clarify the Step 2–4 retry flow so a rejected push does not accumulate aborted combining entries in the permanent log (while keeping network I/O outside `Workspace.writeOutside` holds).

## Finding 3: Critical: Offline discussions collide on sequential keys in both `talkRecords` and `agentRecords`, and `worldcrafter-psh6` does not prevent it

Recommendation: fix now

`worldcrafter-tpzx` Done when #1 tests Decision 3 on *"discussions"*, `worldcrafter-qzzq` Done when #3 requires *"Two devices that carry on one discussion while apart lose no message and no agent step from either"*, and `architecture.md` ("Known traps") says: *"Agent session records have keys numbered within a session, so two devices continuing one discussion offline can write the same key. Neither may be lost. worldcrafter-psh6 already lets a discussion go on in a session of its own when the old one has moved past it."* Three code facts break this plan:

1. **`talkRecords` has the same sequential-key collision as `agentRecords`:** In `app/src/talk/records.ts`, messages are keyed `${topic}/message/000001`, `000002`, …, and `Topic` stores `messages`, `answered`, `session`, and `pending` (where `readTopic` strictly enforces `pending.messageId === messageRecordId(id, messages)`). Because `talkRecords` is a logged collection in `BY_FIELD`, `worldcrafter-tpzx` applying Decision 3's field-by-field conflict rule overwrites the first device's `message/000003` as a conflict (instead of keeping both turns as `qzzq` requires) and can leave `Topic.messages`/`pending` invalid under `readTopic`.
2. **`worldcrafter-psh6` does not solve offline session collisions:** In `app/src/talk/talk.ts` at `d643f869`, `rejoin()` only forks a new session when a local restore moved a `Topic` *behind* an existing `AgentSession` (`outgrown`). Two offline devices continuing one topic will both write `<sameSession>/step/000003` and `<sameSession>/session` before syncing, colliding on the single `(world, collection, key)` row in D1's `linked` table unless steps/sessions are re-keyed or forked on sync (and every `TalkMessage.author.session`/`requestId`/`trace` and `ChangeWhy.session` reference updated to match).
3. **Going live before `worldcrafter-qzzq` breaks continuing synced discussions:** `worldcrafter-zcsu` is only `blocked_by: [worldcrafter-avfl]`, allowing deployment before `qzzq`. In `app/src/talk/talk.ts:726-796`, replying to a synced topic whose `topic.session` has not arrived in `agentRecords` fails with `{ kind: "no_session" }`.

**What to change in the plan:** Specify the concurrent-discussion rule across `talkRecords` and `agentRecords` together (aligning `worldcrafter-tpzx` Done when #1 with `worldcrafter-qzzq` Done when #3 instead of applying overwrite-with-conflict to sequential message keys), remove the inaccurate claim that `worldcrafter-psh6` already prevents offline session-key collisions, and either make `worldcrafter-avfl` handle missing synced sessions gracefully (e.g. `rejoin` from synced messages or pause replying with a clear message) or block `worldcrafter-zcsu` on `worldcrafter-qzzq`.

## Finding 4: Important: Copied-profile recovery triggers on Pull before Push, needs unsent-entry re-keying, and conflicts with opaque server bundles

Recommendation: fix now

`architecture.md` ("Known traps: A copied browser profile") and `worldcrafter-jy7w` Done when #3 put detection on the server push (*"The server must refuse an entry whose name it holds with other contents, and the device then carries on under a new ID"*), while `worldcrafter-avfl` Done when #8 requires a tested recovery path. Three parts of this flow don't hold together:

1. **The collision happens on Pull first:** Step 1 of `A sync` pulls before pushing. If Profile 1 pushed `(dev-1, 101)` and Profile 2 locally wrote a different `(dev-1, 101)`, Profile 2 hits a primary-key collision on `[device, seq]` in its own IndexedDB `historyEntries` store during Pull. Even if Profile 2 raced Profile 1 on Push, the server rejects for stale `baseRev` first, sending Profile 2 straight back to Pull.
2. **Changing the device ID for future entries does not unstick unsent entries:** Profile 2's already-recorded unsent entries `(dev-1, 101..k)` (and their `historyChanges`/`historyTouches` rows) still share keys with Profile 1's entries. Unless recovery explicitly re-keys those unsent local entries to the new device ID (an explicit exception to *"Unsent entries are never rewritten"*), Profile 2 can neither store Profile 1's `(dev-1, 101)` nor push its own.
3. **Opaque bundles cannot check per-entry content on the server:** Decision 7 stores log entries as *"compressed bundles the server never opens"* (`entries: world, rev, device, from, to, bundle`). If a lost-response retry sends a wider bundle `(dev-1, 101..104)` after `(dev-1, 101..103)` landed, or a copied profile sends a different `(dev-1, 101..103)`, the server cannot distinguish same-entry retry from different-content collision per entry without either storing per-entry `(device, seq, contentHash)` metadata or restricting bundle overlap checks to exact ranges with hashes.

**What to change in the plan:** Specify Pull-side `[device, seq]` content-mismatch detection alongside Push-side range/hash checks, explicitly allow re-keying unsent local entries to a new device ID during copied-profile recovery, and align D1's `entries` metadata with Decision 7 so the server can enforce `jy7w` Done when #3 without decompressing bundles.

## Finding 5: Important: Refusing oversized records by name while syncing the rest contradicts log/record equivalence

Recommendation: fix now

`worldcrafter-jy7w` Done when #10 says: *"Values over D1's row limit are split or refused by name with a message the app can show. Neither blocks the rest of the world from syncing."* Meanwhile Decision 4, Decision 7, and `worldcrafter-tpzx` Done when #3 require that current `records` in D1 are plain JSON, one row each, and that *"Replaying the server's log gives exactly the server's records."*

A document or record over D1's 2 MB row limit can be touched by a tiny 200-byte paragraph entry in the change log (and a year-old world's `start` state is ~4 MB uncompressed per `docs/rebuild/history.md` at `d643f869`). If the server **refuses** an oversized record while letting the rest of the world sync:
- Letting its log entry land while refusing its `records` row makes D1 `records` diverge from the log and leaves newly opened devices (Decision 6) missing or seeing a stale version of that document.
- Skipping its log entry leaves a gap in `(device, seq)` that breaks replay and later entries referencing that record.

Conversely, splitting an oversized `records` row across multiple D1 rows changes the plain-JSON contract for MCP/publishing unless documented.

**What to change in the plan:** Split `worldcrafter-jy7w` Done when #10 into two explicit rules:
1. Log bundles and `start` states are always chunked below D1's row and 100-bound-parameter limits so large worlds and restores never fail.
2. For an individual record whose plain JSON exceeds D1's 2 MB row limit, pick one coherent policy — either chunk it in D1 (documenting the chunk layout for MCP/publishing) or enforce a <2 MB record cap (consistent with `MAX_RECORD_BYTES = 1_900_000` already in `app/src/agent/proposals.ts`) and pause pushing that world with a clear message naming the record until shortened — rather than skipping the record while continuing to advance the linear log.

## Finding 6: Important: `worker/access.ts` accepts an empty `subject`, which would share world ownership across un-identified tokens

Recommendation: fix now

`worldcrafter-jy7w` Done when #4 requires that each server world *"belongs to the Access identity that created it. Another identity can't list, read or write it, or learn that it exists"*, and its Scope says *"Keep `worker/access.ts` and the inference proxy."*

In `app/src/worker/access.ts:181-186`:
```ts
const subject =
  typeof payload.email === "string"
    ? payload.email
    : typeof payload.sub === "string"
      ? payload.sub
      : "";
return { ok: true, subject };
```
Because the old `SyncWorld` Durable Object did not check per-owner authorization, returning `{ ok: true, subject: "" }` for a token lacking `email` and `sub` (for example, a Cloudflare Access service token or a non-email policy) had no isolation impact. Under the shared D1 schema keyed by `worlds.owner = subject`, any two tokens with an empty subject would silently share `owner = ""` and read/write each other's worlds.

**What to change in the plan:** Require `worldcrafter-jy7w` to harden identity extraction in `worker/access.ts` (or reject empty/blank `subject` before any D1 query) and normalize the owner identity (deciding `sub` vs lowercased `email`), with a test proving a token without a valid subject is refused.

## Finding 7: Important: Open conflicts stored only in the log cannot appear on records-first downloads or sync dismissals cleanly

Recommendation: fix now

Decision 3 says: *"A conflict is written into the log by the combining device, with both texts, so every device shows it. It ends when someone takes the other text, dismisses it, or edits that part again having seen it."* `worldcrafter-tpzx` Done when #5 and `worldcrafter-avfl` Done when #7 require listing all open conflicts in one place, marking them in text, and ending them on every device when dismissed.

With conflicts stored only inside compressed log bundles (and no conflicts table or index in `architecture.md`):
1. A newly opened device downloading current records first (Decision 6) will not see unresolved conflicts until the entire background log finishes downloading.
2. Opening a world with a year's history (~118 MB uncompressed) cannot list open conflicts quickly without an indexed projection.
3. Dismissing a conflict ("keep this one") writes no record change, whereas `indexeddb-history.ts` currently omits no-op writes — so dismissals need an explicit log entry kind (or conflict record) to sync to other devices.
4. Auto-ending a conflict when someone *"edits that part again having seen it"* requires comparing against the conflict's revision/ID so an offline edit made by a third device *before* pulling the conflict does not silently dismiss it.

**What to change in the plan:** Add an open-conflicts projection/index to `architecture.md` (delivered with initial records on D1 and updated atomically in IndexedDB as entries land), specify the conflict-dismissal log entry in `worldcrafter-tpzx`, and state the revision rule that distinguishes a post-conflict edit from a concurrent unseen edit.

## Finding 8: Important: `worldcrafter-avfl` only coordinates open document sessions, omitting Bible edits, form drafts, Story Trees, and view refreshes

Recommendation: fix now

`worldcrafter-avfl` Done when #4 and #5 rely on `Workspace.writeOutside` for open scenes and articles and pause *"While text is generating, or a document can't be saved."* In `worldcrafter-cphx` (`app/src/workspace/workspace.ts` and `app/src/app/undo.ts:240-335` at `cec2af41`), `Workspace.writeOutside` only flushes, holds, and reloads open Plate `DocumentSession`s. To write safely under an open app, `app/src/app/undo.ts` also had to:
- acquire `bible.edits.hold()` so Bible form mutations cannot interleave,
- block/defer on dirty `titleDrafts`, `articleDrafts`, sidebar scene plans, and active story-tree generation (`trees.isBusy()`), and
- explicitly refresh `workspace.refreshDocuments()`, `manuscript.refresh()`, `talk.refresh()`, `trash.refresh()`, and `trees.refresh()`.

Because sync runs automatically every minute in the background (Decision 9), omitting these holds and refreshes means incoming changes to Bible records, titles, scene order, Talk topics, Trash, or Story Trees will either race with open form/tree edits or leave visible views stale until reload (and risk overwriting synced records on the next save).

**What to change in the plan:** Extend `worldcrafter-avfl` Done when #4 and #5 (and `architecture.md` "Seams") to coordinate with `bible.edits.hold()`, defer/retry on dirty title/article/plan drafts or active story-tree generation, and refresh every affected app store after sync applies.

## Finding 9: Useful: Pin down three cross-mission and deployment seams (`wrangler.jsonc` `env.ink`, `x81a` conversion after sync, and legacy `sync_conflict` reads)

Recommendation: defer

Three smaller seams are worth noting in `architecture.md` / the later items so implementers do not trip over them:

1. **`app/wrangler.jsonc` has two Worker environments:** root (`worldcrafter`) and `env.ink` (`demiurge`, custom domain `demiurge.spadaval.com`), and both declare `durable_objects`, `migrations`, and `vars`. `architecture.md` and `worldcrafter-zcsu` should name `env.ink` explicitly so D1 binding and `SyncWorld` deletion are applied to the right environment (and not accidentally triggered on the wrong one on push to `master`).
2. **Git-history conversion (`worldcrafter-x81a` / `worldcrafter-0e3x`) on an already-synced world:** If sync goes live in `worldcrafter-zcsu` before `worldcrafter-0e3x` lands, `0e3x` will later prepend converted Git history before the `start` entry already uploaded to D1. `worldcrafter-9xrl` (or `worldcrafter-m2op`) should note whether pre-`start` converted history syncs to other devices and how it avoids colliding with the existing `start` entry.
3. **`sync_conflict` compatibility with `worldcrafter-x81a` and v1–v7 world files:** Mission Criterion 8 removes `sync_conflict` handling, while `worldcrafter-x81a` Done when #2 and `app/src/storage/world-file.ts:284` (for v1–v7 backups in `worldcrafter-0e3x`) still read legacy `"sync_conflict"` snapshots. Clarify that Criterion 8 removes creating and special-casing `sync_conflict` snapshots in sync/retention while keeping legacy import/conversion parsing intact.

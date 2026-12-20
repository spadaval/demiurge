---
schema: atelier.review
schema_version: 3
round: 1
commit: 43ed73f4e831346005f541e42502148c9d95517e
reviewers:
- thread:delegated-task:command%3Amcp%3A38ab21ea-325e-404d-93cf-3df792442ee4%3Adelegate-task%3Ae6b9d5f9-e647-4583-b07a-4fc9e04650ae
model: gemini-4-neon
verdict: changes
created_at: 2026-12-20T09:41:41.707Z
---

## Summary

Reviewed the full submitted diff (`master...43ed73f4e831346005f541e42502148c9d95517e`, 38 files) against the Goal, Done when items, and Scope in `.atelier/items/worldcrafter-vuq8/item.md`, the mission and decisions in `.atelier/missions/worldcrafter-o2wm/mission.md` and `.atelier/missions/worldcrafter-o2wm/decisions.md`, and surrounding callers across `story/`, `storage/`, `sync/`, `worker/`, `workspace/`, `context/`, `generate/`, `agent/`, `outline/`, `world/`, and `app/`.

Verified locally:
- Ran `bun run check` in `app`: `tsc --noEmit`, Biome (`354` files), and all `2,355` tests across `125` files passed.
- Ran `atelier check` and `git diff --check master...43ed73f4e831346005f541e42502148c9d95517e`: both passed cleanly. Verified historical JSON fixtures and bundles were left untouched; only `app/src/story/fixtures/lighthouse.ts` added `scratchpad`.
- Checked and independently reproduced via `bun -e` against the submitted code:
  - Reserved-ID quarantine in Drafts (`workspace.documents` + `Rail` `Drafts` + `bible.error` guard), direct routes (`/doc/demiurge:world-scratchpad` and encoded), and legacy/split saved tabs (`loadTabs`, `quarantineTabs`, `setTabs`).
  - Stale scene links through `storedProse`, `sceneDocuments`, `manuscriptView`, `startSceneDocument`, `buildContextPacket`, and `gatherBibleContext` (no Scratchpad prose read or emitted).
  - Valid legacy context with a separate valid entry alongside a colliding reserved-ID `worldEntries` record before `prepareWiki`, after `prepareWiki`, and through invalid-bible fallback: the valid entry survives while the reserved ID and its bytes stay quarantined.
  - Refusal of new attachments (`setSceneDocument`, `setArticleDocument`, `addArticleDocument`, `addSceneWithDocument`, `applyOutlineCommand("addScene")`, `world.execute("attachEntry" | "addRelation")`) and stale held-session saves, plus confirmed `StorageConnection` `reopen` is invoked `0` times on ownership refusal.
  - Partial owner arrivals (owner-only, document-only, late owner over unmarked legacy doc), JSON export/import and Git checkpoint restore round trips, all-record-kind sync, two offline pads converging with a `sync_conflict` snapshot, and exclusion from `buildContext`, `gatherWorldContext`, `gatherBibleContext`, `runBookkeeping`, and `createGenerator` (`prepare`, `send`, `sendEdited`, `regenerate`).
  - Reproduced two `Important` bugs via `bun -e` (Findings 1 and 2) and noted one `Useful` error-mapping gap (Finding 3).

Not verified: live browser visual layout, live cross-device Cloudflare Worker sync, or device-wipe recovery (outside local synthetic review scope).

### Sizing

- **Complexity:** high — introduces a singleton `scratchpad` story record, an optional `purpose: "world-scratchpad"` document marker, an `ownership_conflict` storage error, a dedicated Scratchpad service and sheet, and guards across storage, sync, Worker ledger, workspace, routing, context/generation, and bookkeeping.
- **Value:** high — the mission outcome requires one isolated, autosaved World Scratchpad kept outside Drafts, active manuscript prose, and automatic model requests.
- **Risk of merging it:** high — touches sync, Worker ledger, world-file validation, and session lifecycle boundaries; the two fix-now findings leave an existing Scratchpad permanently stuck read-only after a `no_snapshot` open failure and leak the `scratchpad` owner record onto a colliding legacy world during sync.

The scope stays inside the item and mission boundaries (no Process UI, no discussion UI, no overview redesign). No shrink or reject finding is warranted.

## Finding 1: Important: Retrying a failed recovery snapshot on an existing Scratchpad cannot reopen the session

Recommendation: fix now

When an already-created Scratchpad opens and `snapshotOnOpen` fails (e.g., transient quota error), `openDocumentSession` returns a read-only session with `readOnlyReason: { kind: "no_snapshot" }`. `createScratchpad` explicitly includes a retry branch in `save()` (`app/src/app/scratchpad.tsx:71-79`) wired to the sheet's `"Try saving again"` button:

```ts
if (handed && state.get().session?.readOnlyReason?.kind === "no_snapshot") {
  hold?.release();
  hold = null;
  handed = false;
  writing = attach().finally(() => {
    writing = null;
  });
  return writing;
}
```

However, `hold.release()` in `app/src/workspace/workspace.ts:430-440` releases its lease asynchronously (`void session.then(() => void loaded.value.flush().then(() => releaseOnceSaved(..., lease)))`), while `attach()` synchronously calls `workspace.holdScratchpad()` -> `takeLease(SCRATCHPAD_ID)`. Because the new lease is taken before the old lease is decremented, the refcount goes `1 -> 2 -> 1`, never reaches `0`, and `sessions.get(SCRATCHPAD_ID)` is never disposed. `loadSessionNow` then immediately returns the exact same cached read-only `no_snapshot` session.

Reproduced directly with `createScratchpad` on an existing Scratchpad where `snapshots.save` fails on initial `open()` and then succeeds: 3 consecutive `await pad.save()` retries all returned `sameSession = true`, `readOnly = true`, `readOnlyReason.kind = "no_snapshot"`. Because `createScratchpad` never releases its hold when the tab closes (`open()` returns early whenever `state.get().editor` is non-null), the Scratchpad remains permanently read-only until a full page reload, contradicting the alert text ("Free up disk space, then close and reopen it"). Also, while in `no_snapshot`, `ScratchpadPage` renders both `<SaveProblem session={session} />` (`app/src/app/pages.tsx:335-366`) and `{problem && ...}` (`app/src/app/scratchpad.tsx:199-209`), duplicating the same `role="alert"` message.

Fix by waiting for the released hold to actually release/dispose the read-only session (or exposing an awaitable/immediate release for read-only holds) before calling `workspace.holdScratchpad()` in `attach()`, avoiding duplicate `no_snapshot` alerts, and adding a test covering recovery from `no_snapshot` on an already-existing Scratchpad.

## Finding 2: Important: Racing stale push and post-edit pull still write the scratchpad owner onto a colliding legacy world

Recommendation: fix now

The report claims that pad-versus-legacy collisions stop sync before either side is replaced in both sync orders and during a racing stale push. While the legacy document's own prose is preserved, two collision paths still write `storyRecords["scratchpad"]` onto the colliding legacy world/server:

1. **Racing stale push** (`app/src/worker/ledger.ts:127-156`): When `laptop` (Scratchpad + `storyRecords["scratchpad"]`) starts `syncWorld` and `phone` (unrelated legacy document at `demiurge:world-scratchpad`, no `purpose`) races and syncs first, `laptop`'s push gets `status: "conflict"` for `documents["demiurge:world-scratchpad"]`, **but the Worker ledger accepts `storyRecords["scratchpad"]`** into the ledger alongside the unmarked legacy document. `laptop` aborts on its second pull with `ownership_collision`, while `phone`'s next `syncWorld()` succeeds cleanly (`pulled: 4, conflicts: [], rejected: []`) and writes `storyRecords["scratchpad"]` into `phone`'s bible.
2. **Pad edited after initial sync, then legacy device syncs** (`app/src/sync/client.ts:264-277`): When `laptop` syncs a new Scratchpad (`documents` rev 1, `storyRecords["scratchpad"]` rev 2) and then edits and syncs the Scratchpad again (`documents` rev 5), `phone` (holding unmarked legacy prose at `SCRATCHPAD_ID`) pulls changes in `serverRev` order. Because `adopt()` only checks `collection === "documents" && isScratchpadId(key)`, `phone` writes `storyRecords["scratchpad"]` (`rev 2`) to local storage **before** hitting `ownership_collision` on `documents["demiurge:world-scratchpad"]` (`rev 5`).

Reproduced both cases against `inProcessWorker()` and `syncWorld()`. Although `loadScratchpad(phone.storage)` still refuses because `purpose` is absent, leaving an orphaned `storyRecords["scratchpad"]` on the server and legacy device blocks future Scratchpad creation even after the legacy document is moved/deleted, and breaks older builds (which reject the unknown `scratchpad` story record kind) on a legacy world that never used Scratchpad.

Fix by:
- In `app/src/sync/client.ts` (`adopt`), also checking `collection === "storyRecords" && key === "scratchpad" && change.record !== null`: if local storage already holds `documents[SCRATCHPAD_ID]` without `purpose === SCRATCHPAD_PURPOSE`, return `ownership_collision` before writing the owner record.
- In `app/src/worker/ledger.ts` (`apply`), rejecting `storyRecords["scratchpad"]` (`change.record !== null`) when the ledger already holds an unmarked `documents[SCRATCHPAD_ID]` (and symmetrically rejecting an unmarked `documents[SCRATCHPAD_ID]` when the ledger holds a live `storyRecords["scratchpad"]`).
- Adding sync tests asserting neither the server nor the legacy device gains `storyRecords["scratchpad"]` in both the post-edit pull and racing stale-push cases.

## Finding 3: Useful: `holdScratchpad` maps ownership conflicts to `not_found` instead of `ownership_conflict`

Recommendation: defer
Dropped by mcp:8a68f758-f2c4-4115-a4b8-de1ef162f891: Fixed in 46d20d6. The workspace preserves ownership_conflict without reopening storage, and the retry action distinguishes opening from saving. Verified in 2-66wq and 4-xvg6.

`loadScratchpad` (`app/src/story/store.ts:896-934`) returns `{ kind: "invalid_story", message: "The Scratchpad owner and document do not agree..." }` on partial sync or reserved-ID collision. While `saveScratchpadWrites` (`app/src/story/store.ts:975-1003`) maps that to `{ kind: "ownership_conflict", message }` so the UI shows the ownership explanation without reopening storage, `workspace.ts:306-316` (`loadSession`) and `document-session.ts:170-183` (`openDocumentSession`) map non-storage errors from `loadScratchpad` to `{ kind: "not_found", collection: "documents", id: "demiurge:world-scratchpad" }`. If ownership breaks between creation and `attach()` (or before a new `holdScratchpad()` call), `describeCommandError` shows `"That document no longer exists (demiurge:world-scratchpad)."` instead of the ownership refusal message. (Separately, in `app/src/app/scratchpad.tsx:199-209`, the retry button reads `"Try saving again"` even when `editor === null` and the click calls `scratchpad.open()` to retry loading.) Mapping `invalid_story` to `ownership_conflict` in `loadSession`/`openDocumentSession` would keep the error message consistent while still avoiding DB reconnects.

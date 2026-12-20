---
schema: atelier.item
schema_version: 3
id: worldcrafter-vuq8
title: Give the World Scratchpad an isolated owner through save and restore
status: changes_requested
mission: worldcrafter-o2wm
labels: []
priority: medium
blocked_by:
- worldcrafter-rlne
implementers:
- thread:delegated-task:command%3Amcp%3A38ab21ea-325e-404d-93cf-3df792442ee4%3Adelegate-task%3Afc86e297-e6b4-4ac0-9397-808cacf0c780
- mcp:8a68f758-f2c4-4115-a4b8-de1ef162f891
ready: null
trivial: null
caused_by: null
created_at: 2026-12-20T05:03:39.174Z
---

## Goal

Keep one autosaved World Scratchpad outside ordinary drafts and automatic model context.

## Done when

- [x] Create lazily under the reserved document ID in decisions.md. Test concurrent offline creation, conflicting legacy document IDs, conflict snapshots, partial sync, direct routes and stale tabs.
- [x] Prove unique ownership, recovery after failed writes, sync record coverage, JSON and history round trips and exclusion from active manuscript and model inputs.

## Scope

Include route, tab, Drafts, owner and request-builder guards. No Process or discussion UI.


## Report

The World Scratchpad now keeps raw ideas out of ordinary drafts and automatic model requests. Its sidebar link opens one Plate editor per world. Opening or focusing a blank pad creates nothing. The first content edit commits `demiurge:world-scratchpad` and its singleton `scratchpad` owner in one batch, then hands the same editor to normal document autosave and recovery snapshots. Failed first writes and handoffs keep the writing in memory and in workspace departure guards. Split panes share the editor and mirror it elsewhere.

A `purpose: world-scratchpad` document marker distinguishes a real offline pad from unrelated legacy prose at the same ID. Owner-only and document-only arrivals remain unknown ownership. A late owner cannot claim an unmarked document. Creation refuses existing prose, legacy world entries and scene/article owners. New scene, article, legacy outline and world-entry attachments refuse the reserved ID. New workspace holds and held-session saves recheck ownership; ownership refusal is distinct from a storage outage, so it does not reopen the database.

Reserved IDs stay out of Drafts, manuscript prose and Wiki migration/reconciliation. Old document routes and legacy/split saved tabs open the Scratchpad sheet. Scene prose reads, legacy context before and after Wiki preparation, invalid-bible fallback, direct request assembly, generation resend/regeneration and bookkeeping all quarantine it. Existing conflicting records remain intact for backup and repair.

Two genuine offline pads converge through the existing conflict snapshot. A pad versus unrelated reserved-ID prose stops sync before either is replaced. The Worker also rejects purpose changes at a current revision, protecting the server copy against older editors that omit the marker. The in-process Worker tests cover both sync orders and a racing stale push; no live service was used.

### Lead follow-up after round one

I took over after reproducing the two review failures and an ownership error that looked like a missing document. Six new regression cases failed on the submitted code. Retry now waits for the old read-only session to release before acquiring a new editor. A single alert explains how to retry. Reads and saves preserve the ownership error. The client checks for unrelated local prose before applying the owner, even if an edit puts the owner first in revision order. The Worker refuses an owner when its document lost a race to unrelated prose.

Three further trials changed the implementation.

- In a modified Lighthouse backup, marking the Arrival document as Scratchpad prose let its text reach a scene agent packet. File, history, sync and compound command checks now reject the wrong identity. A second owner key is also invalid.
- A synced deletion of unrelated legacy prose could displace new writing into a local snapshot and leave the owner behind. Sync now stops before that deletion can replace a marked document.
- A browser tab running the previous build refused a backup with a marked document but showed the same writing in Drafts when it opened the database directly. IndexedDB v7 keeps all stores intact and prevents v6 clients from opening an upgraded world. This affects every world opened in the updated build. Save an old-format export before upgrading if an older client still needs it. JSON and Git manifests use v4 for worlds containing either Scratchpad record. Other worlds continue writing v3.

### Evidence

- In Chromium I opened an updated reader while a v6 writer held the lock. The writer saved one more edit and closed. The updated app upgraded in place with every document unchanged. In the reverse direction, v6 could open neither the upgraded world nor a direct document link. The previous app refused a v4 file before allocating another world.
- At 320, 860 and 1400px, focusing created no records. Typing and reloading restored one document and owner. A second tab stayed read-only. Desktop split panes showed one writer with a live mirror. The link and retry action measured 44px high on narrow screens. Legacy and split tab restores kept a control draft visible and excluded orphaned Scratchpad prose.
- At 320px I aborted first writes and recovery snapshots. The departure warning remained and retry preserved additional typing across reload. For an existing pad, a single alert cleared on retry and a subsequent edit reached storage. Holding the first transaction callback while leaving and reopening also kept all three edits.
- Memory and IndexedDB trials covered both sync orders for independent pads and for a collision with unrelated prose. The former retained both texts across JSON restore, including the local conflict snapshot. The latter preserved both originals. Starter data and pinned v1, v2 and v3 imports matched their pre-change exports on both adapters. Git verified the pinned bundle. Tests also import one bundle containing checkpoints before and after Scratchpad creation.

Reserved-ID collisions need backups and explicit repair. Physical phones, live sync, deployed service workers and recovery from a device wipe remain unverified. The mixed-version trial used Web Locks. Browsers without them still cannot coordinate two writers. Visual judgment remains with the owner.

### Sync after repairing a legacy collision

The second review found that the Worker rejected a new Scratchpad even after the device synced the deletion of the conflicting legacy document. I reproduced both rejected records in memory and IndexedDB. A deletion has a revision but no live owner. The Worker now checks the revision first and compares ownership only for a live document. A three-device regression confirms that the two devices which synced the deletion share the new Scratchpad. The offline third device keeps its unrelated prose, reports the conflict and receives no owner record. These tests use synthetic data and the in-process Worker.

A separate ledger trial covered 27 combinations of stored and incoming records (legacy prose, Scratchpad or deletion) and base revisions (absent, stale or current). All preserved the expected owner and conflict behavior. The check before round three passed TypeScript, Biome and 2,370 tests across 125 files.

### Protect an older writer during selection

The third review found a route around the startup check. I reproduced it through both the recovery page and the sidebar in Chromium. Selecting a world upgraded version 6 to 7 under its writer. A regression test also caught a direct History open requesting that upgrade. Selection now takes the destination lease and checks the registry again. Readers can still select version 7. Reconnects and ordinary History opens never upgrade.

I also made Chromium reject the lock request. The previous fallback upgraded the database while another tab still held the lock. A refusal now stops the open. A browser with no Web Locks retains its single-tab warning. Retrying from recovery replaces the previous error.

I repeated both selection trials at 320 and 1,400 pixels and the rejected request at 1,400 pixels. All three left version 6 intact. I saved new words in the older editor, closed it and waited for the browser to release the lock. Reopening upgraded the world in place. Every document matched the last save, including in a second version 7 reader. The final `bun run check` passed TypeScript, Biome and 2,375 tests across 125 files.

### Reviewer task

Review the entire item against the mission and decisions. Verify selection from the recovery page and sidebar while an older writer holds the lock, including a rejected lock request and a second reader after upgrade. Reproduce the existing-pad snapshot retry, stale push and owner-first pull. Check both clients and the Worker for collisions, including both a stale deletion and successful creation after syncing a legacy deletion (2-66wq.3). Verify v6 writer protection, token-checked recovery, marker validation and mixed Git history. Check automatic context, failure paths and phone controls. Run `bun run check` in `app` and the Atelier checks. Record the verdict only. Leave merge, push and backlog decisions to the lead.

### Responses

- 1-lgc7.1: fixed in 46d20d691728ff5c9769e3f98ebd6fc045a51359
- 1-lgc7.2: fixed in 46d20d691728ff5c9769e3f98ebd6fc045a51359
- 3-6ofv.1: fixed in 2f9c220e9227841c8d8b8c77936ae25ae2440158

## Rulings

- Round 3: fix, by mcp:8a68f758-f2c4-4115-a4b8-de1ef162f891, 2026-12-20T10:18:39.124Z: Selecting a world can still disconnect an older writer. Protect every destination open, including selection from recovery and the sidebar, and prove the original writer can still save before upgrading.

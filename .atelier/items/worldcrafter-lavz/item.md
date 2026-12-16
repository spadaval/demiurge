---
schema: atelier.item
schema_version: 3
id: worldcrafter-lavz
title: Explore and recover a World through portable Git history, drafts and proposals
status: approved
mission: null
labels: []
priority: medium
blocked_by: []
implementers:
- fa9d64b4-d98b-4ef1-b6ed-7f343b1b5f44
ready: null
trivial: null
caused_by: null
created_at: 2026-12-16T17:45:06.712Z
---

## Goal

A writer can explore alternatives to a World, inspect a proposal and recover earlier work. Ordinary Git can read the same committed history without Demiurge or a server.

## Done when

- [x] Record automatic and named checkpoints of the existing working store as Git objects, with stable record paths, atomic head updates and no keys or UI state.
- [x] Fork, switch, compare and recover drafts in the web app. Track a proposal across revisions and adopt changes without losing intervening work.
- [x] Move history out of browser storage and back. Verify native Git interoperability, offline use, error handling and the existing suite.

## Scope

The local revision layer, workspace controls and portable Git workflow. Preserve the default IndexedDB world and JSON transfers. No hosted sync, automatic merge or remote credentials.

## Report

A writer can fork the World from any checkpoint, revise it, propose the result and compare the two versions. Adoption checks Main against the starting point and retains both histories. Restoring a checkpoint creates a new commit. Restoring an Activity entry recovers a previous draft list and proposal state while retaining subsequent activity.

The current World stays in IndexedDB. Version 6 adds a local operation journal and Git object storage. An atomic write checks both the journal position and the working copy. Checkouts run before editors open under the writer lock. Drafts share unchanged records. The Git bundle carries the reachable history of all current drafts, including archived ones. Imports are additive. Credentials, tabs and the local journal stay outside the bundle.

Type checking, lint and 2,123 tests passed. Tests cover upgrading a version 5 World, a failed checkout transaction, concurrent edits, recovery, and a round trip through native Git including a rejected invalid change. In Chromium I verified automatic and named checkpoints, draft switching, proposal comparison and adoption, offline undo and import, and a narrow viewport. The production build and Cloudflare dry run passed.

History remains local until exported. The Git workflow and import limits are in docs/rebuild/history.md. The app scans the World at checkpoint time and handles trusted bundles in memory. There is no pruning, automatic merge or remote sync.

The first review caught an incorrect starting point on imported native Git branches. Import now walks Main's parents for the nearest shared commit. The comparison tells writers when Main diverged. A newer save during an automatic checkpoint leaves that work for the next interval. Genuine storage failures remain visible until a successful check. A blank label can no longer record a milestone or withdraw a proposal.

All 2,125 tests passed, including native Git adoption after a recovery snapshot, protection of an intervening edit, a concurrent save and blank submissions. I also tested in Chromium that the previous sidebar warning reproduced before the fix, a write collision now stays quiet, and a genuine failure appears and clears after recovery. Importing a native branch allowed adoption after an unchanged checkpoint and explained the conflict after I added a scene. The offline flow, production build and Cloudflare dry run passed.

The second review found that the first shared parent of an adoption could predate the adopted draft. Import now excludes shared commits that are ancestors of another shared commit. The regression test failed before this change and now passes both with and without a recovery checkpoint. In Chromium I adopted two consecutive native Git commits from one branch and verified the second edit in the reopened scene. All 2,126 tests, the production build, the offline recovery flow and the Cloudflare dry run passed.

### Responses

- 1-q69p.1: fixed in 629116db4ee231afe07261d0e9eb0b6dfc27a99f
- 1-q69p.2: fixed in 629116db4ee231afe07261d0e9eb0b6dfc27a99f
- 2-oodu.3: fixed in 187b6f6468d909648024122564aa0fc6c6dda277

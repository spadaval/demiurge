---
schema: atelier.item
schema_version: 3
id: worldcrafter-zcsu
title: Put sync live with Sumeet
status: building
mission: worldcrafter-ezlm
labels: []
priority: high
blocked_by:
- worldcrafter-avfl
implementers:
- thread:delegated-task:command%3Amcp%3A40368d1d-bfaf-4510-a961-c0472c6b3a45%3Adelegate-task%3A309b8857-b292-4389-8fae-922a310b6fa8
ready: null
trivial: null
caused_by: null
created_at: 2026-12-23T05:20:07.025Z
---

## Goal

Sync works on https://demiurge.spadaval.com, and Sumeet has carried a world from laptop to phone and back.

## Done when

- [ ] Sumeet has agreed to each change in the Cloudflare account before it is made: the D1 database, the Access application for the site, and where their IDs go.
- [ ] How the schema reaches the database, now and at later deploys, is written down and tried. A deploy with an older or missing schema fails safely.
- [ ] The database is bound to the `demiurge` Worker (`env.ink`) only, the API answers only signed-in requests, and the site still opens and works offline.
- [ ] `SyncWorld` has been confirmed to hold no data, and its class and binding are deleted from both Workers in `app/wrangler.jsonc`.
- [ ] The guarded push has been tried against the real D1 with two pushes at once.
- [ ] The CPU time and rows of real pushes and pulls are recorded and fit the plan the account is on.
- [ ] A test world has synced between two real devices, then one of Sumeet's.
- [ ] `docs/rebuild/sync.md` says how to turn sync off for everyone, and how to restore a world from the server's log. Both have been tried on the test world.
- [ ] A revision on the server that a device's build refuses (a record `checkStoredRecord` rejects, seen in worldcrafter-jy7w's review) no longer stops that world syncing for good without a word: the device says which revision and why, and `docs/rebuild/sync.md` says how such a revision is repaired or passed over. Tried on the real database.
- [ ] A script in `app/scripts/` rebuilds a world's records from the server's log and compares them with the server's `records` rows (decision 4), and has been run on the real database.

## Scope

Needs Sumeet for the account, sign-in and the phone. In: the setup and fixing what it shows. This may run before worldcrafter-qzzq, worldcrafter-m2op and worldcrafter-9xrl, because the writing is what needs a real phone. Tell Sumeet beforehand which of them is missing. The mission closes only once the finished ones have been tried on the deployed site too. Out: a move to demiurge.ink (worldcrafter-v61k).

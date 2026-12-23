---
schema: atelier.item
schema_version: 3
id: worldcrafter-g3nh
title: Stop a version switch bringing back a request or agent session the world deleted
status: open
mission: null
labels: []
priority: medium
blocked_by: []
implementers: []
ready: null
trivial: null
caused_by: null
created_at: 2026-12-23T11:58:07.799Z
---

## Goal

Taken from deferred finding worldcrafter-psh6/1-woje.2, in .atelier/items/worldcrafter-psh6/reviews/1-woje.md:

> Finding 2: Useful: A switch can bring back a request or session this world already deleted
> Recommendation: defer
>
> `installCheckout` keeps the live `requests` and `agentRecords` stores and then `putLive`s each record from the checkpoint whose key is missing (`getAllKeys` only). A tombstone is not a live key, so a request or session that was deleted here and still exists in the destination checkpoint is written back and its tombstone cleared.
>
> Requests are almost never deleted in the app today, and decision 4 is about not dropping them on a switch. Consulting tombstones (or recording the resurrection as a link on the checkout) can wait until something actually deletes these records in normal use.

## Ready for review

- [ ] After a request or an agent session is deleted, switching to another version and back does not bring it back, with a test on memory and IndexedDB.
- [ ] Requests and sessions that were not deleted still survive every switch.
- [ ] `cd app && bun run check` passes.

## Scope

In: switching versions in `app/src/storage/` and its tests. Out: syncing requests and sessions (worldcrafter-qzzq).

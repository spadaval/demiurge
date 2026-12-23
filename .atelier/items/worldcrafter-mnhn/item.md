---
schema: atelier.item
schema_version: 3
id: worldcrafter-mnhn
title: Remove Git, document snapshots and the old checkpoint machinery
status: open
mission: worldcrafter-cele
labels: []
priority: high
blocked_by:
- worldcrafter-0e3x
implementers: []
ready: null
trivial: null
caused_by: null
created_at: 2026-12-23T03:00:51.527Z
---

## Goal

One system keeps the past, so there is one thing to understand, test and back up. Every new kind of record no longer has to prove it survives Git.

## Done when

- [ ] Opening a world removes its Git objects, Recovery list and document snapshots, as decision 7 says. A fixture world made by the build that was live before the mission keeps every current record, every change the log recorded and every version the log recorded, compared record by record before and after. Removal that fails or stops halfway leaves a world that opens and saves, and finishes on the next open.
- [ ] `isomorphic-git`, `buffer`, the build workaround for them in `app/vite.config.ts`, the repository, bundle and Git code are gone. Nothing reads Git objects.
- [ ] Documents no longer write snapshots. The promises they made still hold and are tested against the log: select-all and delete can be recovered after a save, accepting AI text and repair on load can be reversed, and a document replaced by sync can be brought back (`app/src/sync/client.ts`, with worldcrafter-zvj0 updated to match). World files that contain snapshots still open, and their snapshots are not brought in.
- [ ] The guard against opening another world's storage still works.
- [ ] Every test outside `src/history/` that used Git to show its records survive now shows it with versions and a world file with history. The report lists them.
- [ ] The regeneration archive's code is gone. Its records stay in storage untouched, unless Sumeet has said to delete them (decision 7).
- [ ] `retention.ts` and its thinning rule are gone. worldcrafter-3z9j's lead has been told that worldcrafter-ey04 has nothing left to do, and drops it.
- [ ] Docs describe one history. `docs/rebuild/history.md` replaces the Git page, and no living doc still tells anyone to use bundles or snapshots.
- [ ] The report says how many lines and how many kB of the built app went.
- [ ] `cd app && bun run check` passes.

## Scope

In: removal, and moving test coverage. Out: new features.

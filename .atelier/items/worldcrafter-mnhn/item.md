---
schema: atelier.item
schema_version: 3
id: worldcrafter-mnhn
title: Remove Git, document snapshots and the old checkpoint machinery
status: building
mission: worldcrafter-cele
labels: []
priority: high
blocked_by:
- worldcrafter-0e3x
implementers:
- thread:delegated-task:command%3Amcp%3A31e28896-dc37-4481-b49c-86397fd85774%3Adelegate-task%3A4f685b99-de66-4f20-98d2-b29edb009022
ready: null
trivial: null
caused_by: null
created_at: 2026-12-23T03:00:51.527Z
---

## Goal

One system keeps the past, so there is one thing to understand, test and back up. Every new kind of record no longer has to prove it survives Git.

## Done when

- [ ] Opening a world as its writer removes the old data `architecture.md` lists under "Old Git data": Git objects, snapshots and their content, the Recovery list, `refs` and `working`. A read-only tab removes nothing, with a test. A fixture world made by the build that was live before the mission keeps every current record, every change the log recorded and every version the log recorded with its name, archive state and proposal note, compared before and after. That holds for a world that goes straight from the live build, or from worldcrafter-psh6's, to this one. Removal that fails or stops halfway leaves a world that opens and saves, and finishes on the next open.
- [ ] `isomorphic-git`, `buffer`, the build workaround for them in `app/vite.config.ts`, the repository, bundle and Git code are gone. Nothing reads Git objects.
- [ ] Documents no longer write snapshots. The promises they made still hold and are tested against the log: select-all and delete can be recovered after a save, accepting AI text and repair on load can be reversed, and a document replaced by sync can be brought back (agree with worldcrafter-ezlm's lead what remains of this once sync sends the log). World files that contain snapshots still open, and their snapshots are not brought in.
- [ ] The guard against opening another world's storage still works.
- [ ] Every test outside `src/history/` that used Git to show its records survive now shows it with versions and a world file with history. The report lists them.
- [ ] Nothing writes archived regenerations any more: the `ai_provenance_archived` records and `replaces.content` that `app/src/generate/generator.ts` writes on regenerating and on accepting. The replaced text already stored is deleted with the old data, in the writer's tab, as decision 7 says, and **Earlier regenerations** leaves the writing tools. A record is deleted whole only if nothing else reads it; one that still says which request wrote accepted text keeps that. Passage alternatives and worldcrafter-2zwj's alternatives are untouched, with a test.
- [ ] `retention.ts` and its thinning rule are gone. worldcrafter-3z9j's lead has been told that worldcrafter-ey04 has nothing left to do, and drops it.
- [ ] Docs describe one history. `docs/rebuild/history.md` replaces the Git page, and no living doc still tells anyone to use bundles or snapshots.
- [ ] The report says how many lines and how many kB of the built app went.
- [ ] `cd app && bun run check` passes.

## Scope

In: removal, and moving test coverage. Out: new features.

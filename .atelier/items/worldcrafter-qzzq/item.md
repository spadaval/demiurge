---
schema: atelier.item
schema_version: 3
id: worldcrafter-qzzq
title: Sync the requests and agent sessions behind the text
status: approved
mission: worldcrafter-ezlm
labels: []
priority: high
blocked_by:
- worldcrafter-avfl
implementers:
- thread:delegated-task:command%3Amcp%3A31ef2ea2-690a-4e2c-840c-9612726d3da6%3Adelegate-task%3A47b51efa-36af-41da-81e3-624a60708802
ready: null
trivial: null
caused_by: null
created_at: 2026-12-23T05:20:04.503Z
---

## Goal

On either device the writer can see what was sent to the model for a passage, and carry on a discussion started on the other.

## Done when

- [x] First, the size of the requests and sessions in a simulated heavy year with realistic context is measured, compressed, and recorded in `docs/rebuild/sync.md`. If the server total would pass 300 MB, stop and bring Sumeet the figures with choices, such as a bucket for request bodies, fetching only on demand, or a paid plan.
- [x] Stored requests and agent sessions reach every device, after the writing they explain and without delaying it.
- [x] Two devices that carry on one discussion while apart lose no message and no agent step from either, and never write the same session (decision 10).
- [x] A link whose target hasn't arrived says which device it is on. After a full sync no link leads nowhere.
- [x] `cd app && bun run check` passes.

## Scope

The lead completes this list once worldcrafter-avfl has landed. Out: thinning or deleting old requests.

## Report

**What was sent to a model on one device can now be opened on any other.** The requests and agent sessions go to the R2 bucket `demiurge-requests` (Sumeet's choice), and D1 keeps the list. The first Done when line stopped at 1,118 MB a heavy year in D1. In the bucket it is about 840 MB, of 10 GB free.

How it works is in `docs/rebuild/sync.md`, "Requests and sessions". The parts that decide the rest:

- **After the writing, and apart from it.** A sync is done before the first of these is sent. If the bucket is missing, full or slow, writing goes on syncing, and Settings, Worlds says that some requests are still to go.
- **Opening fetches.** The log already names every request and session on every device, so a device keeps no copy of the server's list. It asks the server when the writer opens one.
- **Decision 10.** What is fetched is shown and never stored. A device's own collections hold only what it wrote, so it can't go on with another device's session. The server files each under the device that sent it.
- **When it can't be shown** the page says why. If it hasn't been sent yet, it names the device that has it, such as "Chrome on Android". For that each device tells the server its browser and system.

Before the push: apply `app/migrations/0003_bodies.sql`. Until then writing goes on syncing, and only the requests and sessions wait on their devices.

New: `REQUESTS_OFF` turns off only this part. `bun scripts/sync-live.ts <site> bodies` tries the bucket on the live site.

Tests: `app/src/sync/bodies.test.ts` (both storage kinds, over the Worker's code), `app/src/worker/bodies.test.ts`, and additions to `app/src/app/sync.test.ts` and `app/src/talk/combined.test.ts`. `check:sync` now sends a request from one Chrome and reads it in the other. By hand, bodies of up to 20 MB came back the same through R2 and D1 in `workerd`.

Known limits:

- A page of a story tree keeps one request. If two devices each wrote the same page, each shows its own.
- After a browser profile is copied, both copies can go on with the sessions they share. No message is lost and the server keeps both, but a third device shows only the copy sent last.
- Suggested changes to the World are still accepted or declined only on the device that made them. No page on another device lists them.
- A backup has only the requests of the device it is made on.
- Opening one turn of a long discussion fetches its whole session, about 1 MB for 30 model calls. Nothing fetched is kept, so it is fetched again next time.
- Not tried on the live site, or on a phone.

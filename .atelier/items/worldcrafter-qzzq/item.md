---
schema: atelier.item
schema_version: 3
id: worldcrafter-qzzq
title: Sync the requests and agent sessions behind the text
status: building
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
- [ ] Stored requests and agent sessions reach every device, after the writing they explain and without delaying it.
- [ ] Two devices that carry on one discussion while apart lose no message and no agent step from either, and never write the same session (decision 10).
- [ ] A link whose target hasn't arrived says which device it is on. After a full sync no link leads nowhere.
- [ ] `cd app && bun run check` passes.

## Scope

The lead completes this list once worldcrafter-avfl has landed. Out: thinning or deleting old requests.

## Report

**Stopped after the first Done when line. Sumeet has to choose where requests and sessions are kept.** A simulated heavy year of them takes 1,118 MB on the server, compressed one record at a time, or 293 MB if repeated text is sent once. The log and records add 112 MB. Both totals (1,230 and 405 MB) pass the 300 MB this item stops at. The figures and what they assume are in `docs/rebuild/sync.md`, "What requests and sessions would cost".

Built: `bun run measure:requests` (`app/scripts/measure-requests.ts`). No sync code, no migration.

The choices:

1. **A bucket (Cloudflare R2) for the bodies, with D1 keeping only the list.** The free allowance is 10 GB a month. It needs a bucket and a binding, so a change to the account.
2. **A paid plan.** D1 then allows 10 GB a database, with 5 GB included. The bodies can stay in D1.
3. **Send repeated text once.** It stays free, but passes the 300 MB line and leaves about 95 MB of D1's 500 MB in the first heavy year. It needs a format of its own, and a record can only be read with those before it.
4. **Send fewer kinds.** Sessions alone are 77 MB a year and show what was said and which context was sent. The exact request of each step, and requests for prose, would stay on the device that made them.

Fetching only on demand makes a new device's download smaller. It doesn't make the server's copy smaller, so it goes with any of these and replaces none.

Found on the way, and true whichever is chosen:

- **A discussion started on one device can't be continued on another today.** Sending there answers `no_session` (`take` in `app/src/talk/talk.ts`). `rejoin` starts a new session only when both devices replied. Decision 10 wants one here too, and that needs no stored session to arrive.
- **Not every agent record belongs to one device.** A proposal can be accepted or declined on either, so its record needs a rule for when both did.

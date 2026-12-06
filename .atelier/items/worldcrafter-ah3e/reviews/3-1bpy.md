---
schema: atelier.review
schema_version: 3
round: 3
commit: 84eedf68278fc9994decbf1b34935c28d74ef61b
reviewers:
- thread:delegated-task:command%3Amcp%3A85181fc9-393e-4fad-819d-b5becfe835e0%3Adelegate-task%3A0ab64b5d-2090-4383-9d44-4b7444f2985b
model: gpt-6.1-sol
verdict: changes
created_at: 2026-12-06T19:25:29.488139604Z
---

## Summary

Checked the carried finding and the commits since round 2, including the connection seal, its use by import, and the new overlap regressions. The ordinary command/import overlap is fixed on both adapters. The 24 focused world-file and connection tests pass, and `cd app && bun run check` passes with 1967 tests, no type errors and no lint errors.

Also exercised import against a write already awaiting failure recovery. The reconnect retry bypasses the seal and can overwrite a successful import, so the carried finding remains open. Reproduced through app services with a simulated storage failure on both adapters, then independently with an aborted fake-IndexedDB transaction and a real reopen of the same database. No application code was changed. Browser navigation and layout were not checked; unchanged requirements and size remain as earlier rounds judged them.

## Finding 1: Critical: import can overwrite work after checking a stale empty world
Recommendation: fix now
Was: 2-1uyf.1
Response: fixed in 153dda7bf9c6e1018c48c776ba075843c1d07c3c
Now: kept

The **World File → Import JSON…** Done when line still fails when an overlapping writer's transaction aborts and the connection retries it. `app/src/workspace/connection.ts:106-108` chooses writable or refusing storage only when `run` is first called. If that call precedes the seal, `live` retains the unrestricted callback, and `connection.ts:95-97` retries it directly after reconnect without checking the seal again. Import can finish between the first attempt and that retry.

Reproduction through `createAppServices`: seed a fresh target, prepare a file with premise `Imported premise`, and start `services.bible.execute({ type: "setPremise", premise: "Writer premise" })`. At the command's first write transaction, abort that IndexedDB transaction and start `services.worldFile.import(file)`. The harness calls the actual `IDBTransaction.abort()` on fake IndexedDB; it adds no sleep and does not replace the storage adapter. The connection reopens the same database once. Import and command both report success, reload is requested once, and the final stored premise is `Writer premise`. A separate simulated-failure harness gives the same result on memory storage and IndexedDB. The reload callback is injected so pending work can settle; actual navigation was not tested.

Keep the seal effective when an ordinary operation is retried, by checking its write permission at each execution rather than retaining the pre-seal unrestricted callback. The holder's import must keep its own permission. Add a regression that aborts a pending pre-seal writer transaction, allows import to proceed, and checks that the recovered writer either finishes before import's eligibility check or is refused, with the final records and reload behavior asserted. This remains Critical because a successful import can lose file contents, and it needs another review because failure recovery is part of the coordination fix.

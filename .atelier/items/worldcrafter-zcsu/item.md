---
schema: atelier.item
schema_version: 3
id: worldcrafter-zcsu
title: Prepare the repository to put sync live
status: in_review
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

Merging and pushing this turns sync on for https://demiurge.spadaval.com, and the lead has the commands to check it, turn it off and repair a world. The live trial with Sumeet moved to worldcrafter-3ajr.

## Done when

- [x] `SyncWorld` has been confirmed to hold no data, and its class and binding are deleted from both Workers in `app/wrangler.jsonc`. The lead counted 0 objects in all three namespaces on 2026-12-24.
- [x] `app/wrangler.jsonc` binds the existing database, with its ID, to `env.ink` only, and a test holds it to that. `wrangler deploy --dry-run` accepts both Workers.
- [x] `docs/rebuild/sync.md` has the ordered steps to apply the schema, deploy and verify, tried with `--local`. With an older or missing schema the Worker refuses the API and still serves the app, with a test.
- [x] A device that refuses a revision says which one and why, with a test, and the docs say how it is repaired or passed over.
- [x] Scripts in `app/scripts/` compare a world's records with its log, restore a world from it, try two pushes at once and measure a push and a pull. Each has a test and has run against D1 in Cloudflare's local runtime.
- [x] Sync can be turned off for everyone without a push, with a test, and the docs say how.

## Scope

In: code, configuration, scripts and docs. Out: anything that reaches the Cloudflare account or the live site, and real devices (worldcrafter-3ajr).

## Report

The repository side is done. Nothing was run against the Cloudflare account or the live site, and nothing is pushed.

**What merging and pushing does to the live site, in order**

1. The build that deploys `master` uploads the new Worker for `demiurge`. If Cloudflare refuses the upload, the old version stays live.
2. The same upload deletes the empty Durable Object class `SyncWorld`. After that Cloudflare won't roll back to an earlier version, so going back means a revert and a push. By Wrangler 4.177.0's code a plain revert deploys, and only makes the empty class again.
3. The site gets the `demiurge` database and the Access settings. Somebody signed in then sees Settings, Sync. Nobody's world is sent until they turn it on.
4. If the schema isn't applied, sync and accounts answer 503 and the app carries on locally.

**What the lead runs before the push** (commands in `docs/rebuild/sync.md`, "Deploying")

- Look up in the account how a push deploys: nothing in the repository says. The `demiurge` build has to run `wrangler deploy --env ink`. As I understand Cloudflare's rules, `wrangler versions upload` is refused while a Durable Object class is being deleted. Check too that the build's token may bind D1, and whether the old `worldcrafter` Worker is still deployed by a push.
- `bunx wrangler d1 migrations apply demiurge --env ink --remote`. It should run before the push. Running it later is safe, and sync stays off until then.

**What the lead runs after it**: the site checks in "Deploying", then `sync-live.ts race` and `measure` with `wrangler tail` for CPU time, `sync-server.ts check` on an export, and on a test world the turn-off, the restore and a refused revision.

**What changed**

- `SYNC_OFF`, a Worker secret, turns sync off for everyone within one command, and later deploys keep it.
- The Worker compares the database's applied migrations with the one it needs. Tests hold that name to `app/migrations/`, and `wrangler.jsonc` to one database, with its ID, on `env.ink` only.
- A device that refuses a revision says which one, which record and why. `sync-live.ts mend` adds a revision with a good record, and every device then gets past the bad one with its unsent writing.
- `sync-server.ts` rebuilds worlds from an export of the database, compares them with `records`, and writes a world at any revision as an importable file.
- Every sync answer has an `x-sync-rows` header with the rows D1 read and wrote.

**Checked here**: `bun run check` (5,667 tests), `bun run build` and `bun run check:sync` pass. `wrangler deploy --dry-run` accepts both Workers and lists the database for `env.ink` only. I applied the migrations with `--local` and ran both scripts against that database in Cloudflare's local runtime: 10 races each had one winner, and one save's push read 7 rows and wrote 7.

**Unproven, and left to worldcrafter-3ajr**

- Dry runs don't contact the account, so the class deletion, the database ID, the Access values and the build's permissions are untested.
- No real D1, Access sign-in, CPU time or real device has been tried. The `cf-access-token` header and `cpuTime` in `wrangler tail` come from my knowledge of Cloudflare, not from a run.
- The `SyncWorld` line is ticked on the lead's count of 0 objects in each namespace on 2026-12-24.
- A bundle that can't be read at all can't be mended by a later revision. The way out is a restore as a new world.
- Trial worlds stay on the server until the documented SQL deletes them.

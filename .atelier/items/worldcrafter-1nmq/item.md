---
schema: atelier.item
schema_version: 3
id: worldcrafter-1nmq
title: Sync model settings and API keys, so a second device needs no setup
status: changes_requested
mission: worldcrafter-ezlm
labels: []
priority: high
blocked_by: []
implementers:
- thread:delegated-task:command%3Amcp%3A5f3a7303-3677-4d04-89be-cafb891929a7%3Adelegate-task%3A83c90105-6aeb-4b8f-920b-5e6649351e1e
ready: null
trivial: null
caused_by: null
created_at: 2026-12-24T18:24:28.662Z
---

## Goal

A world opened on a second device has no models: providers, API keys, and each role's model and sampler are kept per world in the browser (`app/src/generate/providers.ts`), outside what sync carries. The writer sets everything up again on each device. Sumeet decided on 2026-12-24 that these sync, API keys included.

## Done when

- [x] With sync on, a world's providers, API keys, and each role's models, guidance and samplers reach every device that opens it. A second device can generate without any setup.
- [x] A change on one device reaches the other. When both changed them while apart, one whole set wins and both devices end with the same one. No key or provider is half-merged.
- [x] A world that doesn't sync sends nothing, and behaves as before. Turning sync on sends the settings the device already has.
- [x] The backup export still holds no provider connection or key, and its sentence stays true.
- [x] The sentence shown before sync is turned on (`consent` in `sync-words.ts`) says that model connections and keys are stored in the account too.
- [x] `app/scripts/sync-server.ts` and `sync-live.ts` don't print a key: where they would show this record, they show that it is there and how long it is.
- [x] `docs/rebuild/sync.md` says where the keys are kept on the server (plain text in the database, behind the sign-in), and that anyone added to the site's sign-in list has an account of their own and sees only their own worlds' keys.
- [x] `bun run check`, `bun run build` and `bun run check:sync` pass.

## Scope

In: how the settings are stored on the device, if they have to move into the world's records to sync, with existing settings carried over so nobody loses their setup. Out: encrypting keys, the inference proxy, settings shared between worlds, and the Cloudflare account.

## Report

- **A second device needs no setup.** Providers, API keys, each role's models, guidance and samplers, and the agent's instructions and step limit are now one record of a synced world. The change log, push, pull and combining already carry it. `combine/`, the Worker and the migrations are unchanged.
- **Each device still reads its own copy in `localStorage`.** `app/src/generate/shared-settings.ts` writes a local change to the record before a sync and takes over what the record says after it. A world that never synced keeps no settings in its records or its history. The one new thing it has is a `:changed` mark beside the settings in `localStorage`.
- **The record is an agent record** under the prefix of the story's identity markers. An annotation would have listed a conflict that shows the key. Agent records already take one device's whole record with no conflict, and undo and restoring skip them.
- **Existing settings go up** when sync is turned on, also for a world that is closed. For a world that already syncs they go up after its next successful sync, if the server has none.
- **No change goes unmarked.** What another device said takes the place of settings not marked as changed here. `app/src/generate/settings-keys.ts` is the only code that writes them, and it marks and writes in one step. A test fails if other code names these keys. This covers defaults saved from a talk page, which also start a sync now.
- **The API key field** says that the key is in the account too, in a world that syncs or did.
- **Reversed on purpose:** the test that no key is ever sent now says that turning sync on sends them.
- **Checked:** `bun run check` (5,703 tests), `bun run build`, and `bun run check:sync`, which now also waits for the laptop's key and models on the second browser. `trial-sweep.ts` wasn't run, since `combine/` didn't change. Not tried on the live site.

Known limits:

- If two devices of a synced world were both set up before this build, the first to sync gives its settings and the other's are replaced, its key included. The app doesn't show the replaced ones.
- When both changed settings while apart, the losing set is only in the change log. Nothing in the app shows it.
- Earlier keys stay in the log, here and on the server, after a key is replaced.
- A tab still running an older build doesn't know the record: a backup exported there would hold the keys. Reloading fixes it.
- A read-only tab shows new settings after a reload.
- If turning sync on is refused by the server, the record stays in that world's local storage. It isn't sent, and no backup has it.

### Responses

- 1-yzag.1: fixed in 175b52285d59d846736626eb40bd4d71e493e74b

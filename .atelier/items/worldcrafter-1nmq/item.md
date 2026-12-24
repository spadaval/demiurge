---
schema: atelier.item
schema_version: 3
id: worldcrafter-1nmq
title: Sync model settings and API keys, so a second device needs no setup
status: building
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

- [ ] With sync on, a world's providers, API keys, and each role's models, guidance and samplers reach every device that opens it. A second device can generate without any setup.
- [ ] A change on one device reaches the other. When both changed them while apart, one whole set wins and both devices end with the same one. No key or provider is half-merged.
- [ ] A world that doesn't sync sends nothing, and behaves as before. Turning sync on sends the settings the device already has.
- [ ] The backup export still holds no provider connection or key, and its sentence stays true.
- [ ] The sentence shown before sync is turned on (`consent` in `sync-words.ts`) says that model connections and keys are stored in the account too.
- [ ] `app/scripts/sync-server.ts` and `sync-live.ts` don't print a key: where they would show this record, they show that it is there and how long it is.
- [ ] `docs/rebuild/sync.md` says where the keys are kept on the server (plain text in the database, behind the sign-in), and that anyone added to the site's sign-in list has an account of their own and sees only their own worlds' keys.
- [ ] `bun run check`, `bun run build` and `bun run check:sync` pass.

## Scope

In: how the settings are stored on the device, if they have to move into the world's records to sync, with existing settings carried over so nobody loses their setup. Out: encrypting keys, the inference proxy, settings shared between worlds, and the Cloudflare account.

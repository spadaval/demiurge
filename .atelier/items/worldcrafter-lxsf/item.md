---
schema: atelier.item
schema_version: 3
id: worldcrafter-lxsf
title: Put account, sync and backups in one Settings page that lists every world
status: building
mission: worldcrafter-ezlm
labels: []
priority: high
blocked_by: []
implementers:
- thread:delegated-task:command%3Amcp%3A7475b1fb-a9e9-447f-8002-63afbd04f314%3Adelegate-task%3Ab25c6915-40c5-42e7-b4e7-69d3ff5a56c8
ready: null
trivial: null
caused_by: null
created_at: 2026-12-24T17:26:44.101Z
---

## Goal

Sumeet synced a world on the live site on 2026-12-24, opened Settings, and found the sync parts "weird and messy and segmented for no reason". Three sections hold one subject: Account (who is signed in), Sync (this world only) and World file (a name he could not read). He also asked why Sync shows only the open world.

A writer has one question there: where do my worlds live, and how do I get them out? One section answers it.

## Done when

- [ ] Settings has two sections, Models and one that replaces World file, Sync and Account. Its name says what it holds in a word or two a writer would use ("Worlds" unless something reads better). Old links to `section=file`, `sync` and `account` open it.
- [ ] That section shows, top to bottom: who is signed in with the way in or out (only where the site has accounts); every world, both on this device and on the server, each with where it lives (this device only, synced, on the server only) and the open one marked; then the manuscript download and the backup export and import for the open world.
- [ ] The open world's row carries what Sync had: its state, Sync now, turning sync on and off, and what stops it. Another world's row has a way to open it. Nothing a writer could do before is lost, and a site without sync still shows the worlds on this device and the files.
- [ ] Conflicts of the open world still show, under its row or directly below the list, and settle as before.
- [ ] The words follow `sync-words.ts` and `DESIGN.md`. No row repeats in a sentence what its label already says.
- [ ] `bun run check`, `bun run build`, `bun run check:settings` and `bun run check:sync` pass. Screenshots of the section are in the item's folder: signed out, signed in with one synced and one unsynced world, with a conflict, and at 390x844.

## Scope

In: `app/src/app/settings*.tsx`, `sync-settings.tsx`, `account-settings.tsx`, their CSS, words and tests, and what the list needs from `world-management.ts`. Out: the world chooser, the sync protocol, the Worker, and anything in the Cloudflare account. worldcrafter-xbn5 changes a few lines of `settings.css`; keep clear of the role rows.

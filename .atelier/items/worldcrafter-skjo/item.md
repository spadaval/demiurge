---
schema: atelier.item
schema_version: 3
id: worldcrafter-skjo
title: Read active scene prose once in telling order without exposing hidden or disputed writing
status: in_review
mission: worldcrafter-ey1n
labels: []
priority: medium
blocked_by: []
implementers:
- thread:delegated-task:command%3Amcp%3A7960a222-e7f7-499c-85ab-7539b12d4900%3Adelegate-task%3Ab399de8c-2a37-4e83-a6f0-d08b1774144a
ready: null
trivial: null
caused_by: null
created_at: 2026-12-21T18:42:28.534Z
---

## Goal

Give search, counts and download the same view of saved manuscript ownership and order. A reader refreshing while the writer moves or removes a scene must see a coherent version. A broken link must never masquerade as an empty plan.

## Ready for review

- [x] Test memory and IndexedDB on books and chapters with repeated titles, a planned scene between written scenes, direct book membership and unassigned writing. Assert the exact active scene and document identities before and after a move, Trash and restore. Use telling order even when IDs, timestamps or container runs disagree.
- [x] Distinguish valid empty and unlinked scenes from a missing linked document, invalid content, an unreadable snapshot and a reserved ID. Test duplicate claims across two scenes, scene and article, active and hidden owners, Scratchpad ID and purpose. Withhold disputed text from every result, including apparent loose writing. Identify affected active owners without exposing hidden content.
- [x] Return classified pages and problems for Find from that same read alongside the ordered scenes. Verify books, chapters, Wiki folders, active articles with authored and validated legacy aliases and genuinely loose drafts. An article-only problem must not spoil a complete manuscript. Flag a scene suppressed by another owner's Trash without revealing the hidden owner.
- [x] Add populated WorldEntry fixtures on both adapters before and after migration and JSON restore. Keep a scene with a scene entry and a migrated article with a compatible entry exactly once each. Reserve unlinked and unmigrated claims against loose draft classification. Withhold conflicts in both directions, unknown kinds and reserved IDs. Exercise a real scene and place collision through prepareWiki. The lighthouse fixtures alone have no entries.
- [x] Exercise a read across a held atomic write, failed read, reconnect and successful reread with two worlds reusing IDs. Keep story and document data from the same read. Verify no writes or schema changes. Do not load revision histories, saved requests or discussion transcripts just to find the manuscript.
- [x] Document the ownership and failure contract and test it against the legacy world fixture. Preserve model-facing scene queries and exact JSON and Git backup behavior.
- [x] Run `bun run check` in app.

## Scope

The storage read and typed selection, fixtures and contract. Work through StorageAdapter, including connected and read-only paths. Keep existing consumers and store formats compatible. No new durable index, editor sessions, repair writes, UI or model work. The workspace item owns overlaying live writing.

## Report

Search, counts and manuscript download can now share one saved ownership view without revealing removed, reserved or disputed bodies. `StorageAdapter.readWriting()` reads current story records, documents and legacy entries together. Memory clones synchronously; IndexedDB uses one readonly transaction over those three stores. Connected and watched adapters forward the operation, including readers and whole-read retry after reconnect.

`readSavedWriting` in `app/src/manuscript/saved-view.ts` returns scenes in telling order, durable membership, classified Find pages and explicit problems. It checks all canonical owners before hiding Trash. Compatible legacy entries do not double-claim their scene or article; unowned entries reserve bodies, and migration markers alone do not. Validated legacy aliases accompany only their uniquely linked compatible article. Problems name affected active pages without listing hidden owners or returning unsafe text. Whole-read failures return no selection. Article and loose-draft problems leave otherwise complete manuscript work usable.

The populated fixture in `app/src/manuscript/fixtures/legacy-claims.ts` exercises all four confirmed baseline cases before and after `prepareWiki` and JSON restore on both adapters. The person keeps its entry and article. The scene keeps its compatible entry. The orphan scene entry remains reserved. The place entry on a scene gains an entity and remains disputed for both owners. All three Lighthouse fixtures have empty entries; they also have a missing `doc-lamp` article, so their manuscript is complete and Find is explicitly incomplete.

Validation:

- The targeted run passed 122 tests across the new saved-view and storage tests plus existing storage compatibility, story store, Wiki and connected-adapter tests. It includes the pinned Git bundle, exact JSON restore/export, and existing model-facing scene behavior.
- New tests cover repeated container titles, plans, direct and unassigned scenes, moves, Trash and restoration, disjoint runs, cross-kind and hidden-owner claims, reserved ID and purpose, malformed content and aliases, missing documents, legacy reservations, detached delayed reads, failures, reconnects and reader access in two worlds reusing IDs. A read started during an uncommitted IndexedDB write sees story, document and legacy ownership together. The narrow read leaves exact JSON and the Git working token unchanged and touches only the three intended stores.
- `TMPDIR=$HOME/.cache/demiurge-ncx2.Nc6vGpIY NODE_OPTIONS=--max-old-space-size=4096 bun run check` passed type checking, Biome (435 files, no fixes) and all 3,950 tests across 157 files, with zero failures. `git diff --check`, staged scope/diff inspection and `atelier check` also passed.

The contract and caller responsibilities are documented in `docs/rebuild/saved-writing.md`. The read still loads all current documents; it excludes histories, requests and transcripts. Tests use memory and fake-indexeddb. They do not establish real-browser scheduling, live sync or performance on a large world. Live overlays, obsolete-result rejection across workspace/version switches, reader refresh UI, generation eligibility and download settlement belong to later items. No model services, UI, servers, builds, schema changes, migration-on-read or backup format changes were introduced.

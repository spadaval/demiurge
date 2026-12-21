---
schema: atelier.item
schema_version: 3
id: worldcrafter-skjo
title: Read active scene prose once in telling order without exposing hidden or disputed writing
status: building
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

- [ ] Test memory and IndexedDB on books and chapters with repeated titles, a planned scene between written scenes, direct book membership and unassigned writing. Assert the exact active scene and document identities before and after a move, Trash and restore. Use telling order even when IDs, timestamps or container runs disagree.
- [ ] Distinguish valid empty and unlinked scenes from a missing linked document, invalid content, an unreadable snapshot and a reserved ID. Test duplicate claims across two scenes, scene and article, active and hidden owners, Scratchpad ID and purpose. Withhold disputed text from every result, including apparent loose writing. Identify affected active owners without exposing hidden content.
- [ ] Return classified pages and problems for Find from that same read alongside the ordered scenes. Verify books, chapters, Wiki folders, active articles with authored and validated legacy aliases and genuinely loose drafts. An article-only problem must not spoil a complete manuscript. Flag a scene suppressed by another owner's Trash without revealing the hidden owner.
- [ ] Add populated WorldEntry fixtures on both adapters before and after migration and JSON restore. Keep a scene with a scene entry and a migrated article with a compatible entry exactly once each. Reserve unlinked and unmigrated claims against loose draft classification. Withhold conflicts in both directions, unknown kinds and reserved IDs. Exercise a real scene and place collision through prepareWiki. The lighthouse fixtures alone have no entries.
- [ ] Exercise a read across a held atomic write, failed read, reconnect and successful reread with two worlds reusing IDs. Keep story and document data from the same read. Verify no writes or schema changes. Do not load revision histories, saved requests or discussion transcripts just to find the manuscript.
- [ ] Document the ownership and failure contract and test it against the legacy world fixture. Preserve model-facing scene queries and exact JSON and Git backup behavior.
- [ ] Run `bun run check` in app.

## Scope

The storage read and typed selection, fixtures and contract. Work through StorageAdapter, including connected and read-only paths. Keep existing consumers and store formats compatible. No new durable index, editor sessions, repair writes, UI or model work. The workspace item owns overlaying live writing.

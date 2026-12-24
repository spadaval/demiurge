---
schema: atelier.item
schema_version: 3
id: worldcrafter-zgie
title: Keep a deleted record's last contents, so a deletion merges like any other change
status: building
mission: worldcrafter-ezlm
labels: []
priority: high
blocked_by: []
implementers:
- thread:delegated-task:command%3Amcp%3A16588f61-e123-403a-8f69-a33488ee907a%3Adelegate-task%3A11314ea6-bed2-4722-97b3-675c3ee511c0
ready: null
trivial: null
caused_by: null
created_at: 2026-12-24T03:56:08.814Z
---

## Goal

A deletion on one device and an edit on another combine by the same rule as two edits, so sync no longer has to work out from the log what a deleted record said. Today a deleted record has no row on the server or the device, and worldcrafter-tpzx needed `outlived`, decisions 13 to 15 and three review rounds to reconstruct it. Nearly every fault found in those rounds was a gap in that reconstruction.

## Done when

- [ ] A deleted record keeps its last contents with a deleted mark, on the server (`records` in `app/migrations/0001_worlds.sql`, the protocol) and in device sync state. The app never sees such a record: every reader outside sync behaves as it does today, with a test.
- [ ] The same holds for a part of a record that has its own identity in the merge (a paragraph, a passage alternative, a beat), or the item says why a mark on the whole record is enough. Finding `3-0mi6.5` of worldcrafter-tpzx is a named test: A types in a paragraph and deletes it, B edits it and syncs first, A syncs and undoes the deletion, and B's text is in place or listed.
- [ ] A dismissed conflict text is a record that says it was dismissed, not a missing row, and each listed text is known by the change it came from.
- [ ] `outlived`, the `syncOutlived` store's use, and the deletion special cases in `app/src/sync/combine/` are removed, not left beside the new path. The Report says how many lines went. `rebase` no longer needs the arrived entries in order unless the Report says why it still does.
- [ ] Redo doesn't put this device's text over another device's edit unlisted (finding `3-0mi6.4`, which involves no deletion): A edits and undoes without syncing, B edits and syncs, A syncs and redoes. B's text is in place or listed, whichever device syncs first, as a named test on memory and IndexedDB. The random run's `follow` check in `trial-checks.ts` fails on it before the fix.
- [ ] A passage both devices deleted doesn't come back without what one of them typed in it (finding `3-0mi6.6`), as a named test.
- [ ] Deleted records are kept forever in this item. Clearing them is out.
- [ ] `DB_VERSION` goes up by one if device storage changes shape, with the upgrade tested from a version 14 fixture. No D1 database exists yet, so the migration file is edited in place.
- [ ] `decisions.md` gets one decision that replaces 13, 14 and 15 and the `outlived` parts of 12, and `architecture.md` and `docs/rebuild/sync.md` match the code.
- [ ] The random runs on the rule, memory and IndexedDB pass at about 10 minutes in total. Blocking failures are only these: writing lost or overwritten with nothing listed, and synced devices that differ. A dismissed conflict that returns is counted, not failed.
- [ ] `cd app && bun run check` passes.

## Scope

In: how sync holds deleted records and dismissed conflict texts, the merge rule's deletion and redo paths, and the server table and protocol for them.

Out: anything a writer can see, open editors and screens (worldcrafter-avfl), clearing old deleted records, and any change to `app/wrangler.jsonc` or the Cloudflare account. Nothing calls sync yet, so nothing here is reachable.

This is a prototype (Sumeet, 2026-12-23). Prefer the simple rule that lists a conflict too often over a clever one. If the simpler structure turns out not to remove the special cases, stop and tell the lead before building around it.

---
schema: atelier.review
schema_version: 3
round: 1
commit: b7ad92ef3d013fad0c0b3762038b606987141308
reviewers:
- thread:delegated-task:command%3Amcp%3A8892f929-2bcd-48c9-831f-f222283badbb%3Adelegate-task%3Areview-worldcrafter-bdt3-r1
model: null
verdict: conditional
created_at: 2026-12-25T23:27:42.712Z
---

## Summary

- Complexity is medium. The name appears across the dialog, sidebar, history, sync notices and backups, and both storage adapters share the edit rule.
- Value is high. The next three items depend on one name for a worldline and one label for the default.
- Risk of merging is medium. Writers see these names when replacing or merging work. The changes preserve stored names, IDs and keys.

I checked the diff from master through `b7ad92ef3d01` against the five criteria, including the wording notes on the three related items. In fake IndexedDB I tried creating Prime, Main and a mixed-case, padded Main, then created Alternate and tried renaming it to Prime. All four refusals used the same open connection. The list displayed Prime and Alternate while storage held Main and Alternate.

`bun run check` passed type checking, lint and all 6,130 tests. `bun run check:versions` passed against the existing build, including switching, restoring, merging and undoing. The 5,000-change world opened in 115 ms. I relied on the implementer's build report.

## Finding 1: Critical: The backup description still calls a worldline a version

Recommendation: fix now

The fourth Done when line requires consistent terminology in `PRODUCT.md`. The Download manuscript paragraph at line 95 still promises “every version and their history” in a Settings backup. This describes whole worldlines, and the promise only holds when history is included. Match `docs/rebuild/history.md` under Backups by ending the paragraph with “A JSON backup from Settings can restore the world. With history included, it restores every worldline and its history.”

## Finding 2: Useful: An existing worldline named Prime looks like the default in a merge

Recommendation: defer

I passed the stored pairs `main/Main` and `fork/Prime` to `displayWorldlineName`. Both return Prime. In `app/src/app/versions-dialog.tsx` the merge question at line 371 then asks to bring changes from “Prime” into “Prime”. New names are protected and the older worldline can be renamed, so this affects only existing collisions. When revisiting the selector, distinguish the default in the list and questions when names collide, keeping the stored names intact.

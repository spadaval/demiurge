---
schema: atelier.item
schema_version: 3
id: worldcrafter-kd6e
title: Keep newer summaries and prevent duplicate facts when applying Bookkeeping suggestions
status: building
mission: worldcrafter-b62u
labels: []
priority: medium
blocked_by:
- worldcrafter-g7yj
implementers:
- thread:delegated-task:command%3Amcp%3A1c1e364e-b63b-448b-bef2-7d8761273f65%3Adelegate-task%3Aedf6849f-3e33-429a-b84e-02c1c8e8d646
ready: null
trivial: null
caused_by: null
created_at: 2026-12-21T10:58:02.007Z
---

## Goal

Apply one reviewed change to its original target once. In the current app an old article review can overwrite a newer saved summary. Preparing the same accepted fact or discrepancy again allocates a second ID.

## Ready for review

- [ ] Build each immutable plan from the Bookkeeping suggestion’s typed StoryCommand. Cover updateScene, setArticleMetadata, addFact and addOpenQuestion without passing them through the staged tool parser. Verify the generic proposal allowlist and the tools offered by Scratchpad Process both stay unchanged.

- [ ] Use the shared story proposal field, identity and effect checks for a single suggestion. Bind the exact command and its references to the review. Test a scene and each article family, inferred facts and discrepancies. Keep independent suggestions separately actionable. Refusing or dismissing writes nothing.
- [ ] Test the newer summary before Apply and while queued, including an unfinished field draft. Refuse changed prose, equal-text alternative switches, detached or recreated owners, stale subjects, Trash, Scratchpad and stale callbacks at the write boundary. Keep notes and unrelated edits intact.
- [ ] Exercise memory and IndexedDB, a connection reopening mid-write, double Apply, failed writes, lost acknowledgements and retry. Verify one stored effect at most, active views refreshed, no silent retargeting, and visible recovery with the writer’s newer text preserved.
- [ ] Cover the app action through a simulated review. Keep automatic review off by default and bounded when enabled. Check existing saved Process reviews and tool restrictions. Update the proposal documentation and product guidance.
- [ ] Use one active story snapshot for the subject, queries and suggestions. Test an edit during inference. Keep removed material out of further sends. Before writing, compare the identity markers for the source, targets, linked records and their Trash records. Remove and restore an owner or reference without changing its fields. Refuse the old review even if no intermediate refresh observed removal. An unrelated removal must not invalidate the review.
- [ ] Run `bun run check` in app.

## Scope

From Bookkeeping review and the live editor through the story writer. Keep existing commands, explicit per-suggestion approval and local storage formats. No broader model tools or new background inference.

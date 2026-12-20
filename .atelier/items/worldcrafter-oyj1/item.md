---
schema: atelier.item
schema_version: 3
id: worldcrafter-oyj1
title: Restore scenes, articles and loose documents with their prose and references
status: building
mission: worldcrafter-o2wm
labels: []
priority: medium
blocked_by:
- worldcrafter-vuq8
implementers:
- thread:delegated-task:command%3Amcp%3A38ab21ea-325e-404d-93cf-3df792442ee4%3Adelegate-task%3Aecea2353-d72e-4a2e-bade-66fbb48de37c
ready: null
trivial: null
caused_by: null
created_at: 2026-12-20T05:03:39.772Z
---

## Goal

Trash and restore scenes, articles and loose documents through typed commands without destroying graph references or prose.

## Done when

- [ ] Route existing writer-facing removal through Trash. Cover the Wiki delete action, CLI and agent removals of scenes and articles (removeScene, removeActor, removeObject and removeEntity wherever exposed). Exercise those entry points and restore the original IDs, prose and inbound references. Do not call withoutRefs or delete the owned document.
- [ ] Reserve removed identities, suspend continuity warnings for removed targets and exclude legacy fallback matches. Refuse removal if the open document cannot flush and close.
- [ ] Test repeated operations, failure rollback, linked and open documents, container moves, restore order, persistence, old backups and history.
- [ ] Verify removed records stay out of drafts, active manuscript selection, context, generation and agent tools. Ensure backup still contains them.
- [ ] Test activeStory across queries, agent reads, disclosure and continuity. Validate loose document ownership in the serialized store operation and guard workspace open and restore paths.

## Scope

No purge or Trash page. Provide the active selection contract for later search, counts and export.

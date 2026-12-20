---
schema: atelier.item
schema_version: 3
id: worldcrafter-oyj1
title: Restore scenes, articles and loose documents with their prose and references
status: changes_requested
mission: worldcrafter-o2wm
labels: []
priority: medium
blocked_by:
- worldcrafter-vuq8
implementers:
- thread:delegated-task:command%3Amcp%3A38ab21ea-325e-404d-93cf-3df792442ee4%3Adelegate-task%3Aecea2353-d72e-4a2e-bade-66fbb48de37c
- mcp:8a68f758-f2c4-4115-a4b8-de1ef162f891
ready: null
trivial: null
caused_by: null
created_at: 2026-12-20T05:03:39.772Z
---

## Goal

Trash and restore scenes, articles and loose documents through typed commands without destroying graph references or prose.

## Done when

- [x] Route existing writer-facing removal through Trash. Cover the Wiki delete action, CLI and agent removals of scenes and articles (removeScene, removeActor, removeObject and removeEntity wherever exposed). Exercise those entry points and restore the original IDs, prose and inbound references. Do not call withoutRefs or delete the owned document.
- [x] Reserve removed identities, suspend continuity warnings for removed targets and exclude legacy fallback matches. Refuse removal if the open document cannot flush and close.
- [x] Test repeated operations, failure rollback, linked and open documents, container moves, restore order, persistence, old backups and history.
- [x] Verify removed records stay out of drafts, active manuscript selection, context, generation and agent tools. Ensure backup still contains them.
- [x] Test activeStory across queries, agent reads, disclosure and continuity. Validate loose document ownership in the serialized store operation and guard workspace open and restore paths.

## Scope

No purge or Trash page. Provide the active selection contract for later search, counts and export.

## Report

Removal now preserves the canonical story, its prose and inbound references. A separate Trash record reserves scene, article and loose-document identities and their owned prose. Existing Wiki deletion, CLI remove-scene/remove-actor/remove-object and every agent scene/article removal use that contract. Restore commands remove the marker instead of replaying an old snapshot, so unrelated edits and container moves survive. Writer-facing move positions map back into the canonical sequence while removed scenes keep their identities and membership. Explicit prose unlinking remains separate. PRODUCT.md and DESIGN.md describe the behavior; no Trash page or purge operation was added.

`activeStory` supplies the read contract for queries, Wiki trees, manuscript selection, disclosure, continuity, mentions, agent context and bookkeeping. Saving or applying commands to that projection is refused. Removed prose stays out of Drafts and legacy context. Malformed bibles refuse generation instead of falling through to legacy entries. Legacy scene disclosure is recalculated when its revealing scene is removed. Assembled prose requests and their revisions retain the Trash selection and refuse to send after it changes.

Loose ownership is checked inside the serialized store operation, including compound commands, against scene/article ownership, legacy entries and the Scratchpad. App removal flushes pending first prose and loaded editors, checks closing, and reopens saved document tabs if the removal write fails. Open, delayed-open and held-session save paths recheck the marker, including prose attached to an already removed owner by a later sync. The full canonical graph, documents and markers remain in JSON backups and Git history.

Validation:
- `bun run check` in app passed: TypeScript, Biome, and all 2,397 tests across 126 files. A separate final TypeScript check covers the final command-wrapper refactor.
- The targeted story/manuscript run passed 607 tests, and the targeted context/generation/Trash run passed 48 tests. It covers both memory and IndexedDB, Lighthouse Mara knowledge and scene links, original prose/IDs, restore order, repeated actions, failed saves and closes, failed removal rollback, pending article prose and session opens, held-session saves, ownership races, container moves, legacy Watcher aliases after import, malformed bibles, old-format inputs and Git history.
- CLI subprocess tests cover remove/add under an old scene ID, hidden Markdown until restore, and actor/object inbound links. Wiki component tests exercise its real delete action. Existing tests were changed to assert canonical retention separately from active visibility.
- `git diff --cached --check`, `atelier check --staged`, and `atelier check` passed. Only the intended item, product/design docs, implementation and regression tests are staged.

Limits: there is no new layout or responsive control; the existing Wiki confirmation and outcome carry the new wording. Phone-width visual judgment remains with the lead/owner because no browser or dev server was started. These tests do not establish live cross-device sync, recovery after a device wipe, or behavior in an already-running older build. Use the updated app for worlds containing Trash.

Exact reviewer task: In a fresh reviewer thread on worldcrafter-oyj1, run `atelier review worldcrafter-oyj1`. Review every Done when line and the canonical-versus-active contract. Reproduce Mara deletion/restoration through the Wiki and agent tools; check knowledge, scene/viewpoint links, owned prose, Drafts and stale routes; test failed flush/close and removal rollback; delayed opens and held sessions; loose ownership after a queued link; remove/add of an old CLI scene ID; legacy Watcher context after backup import and an invalid bible; cached/revised generation requests; and unrelated edits/container moves while records are in Trash. Run `bun run check` in app and `atelier check`, then record findings and the Atelier verdict. Do not merge, push, deploy, purge, delegate or close backlog items. The mission lead owns landing.

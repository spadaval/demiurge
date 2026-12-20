---
schema: atelier.review
schema_version: 3
round: 2
commit: d652d7b0cc814b282b693e28543ecb14001f8b77
reviewers:
- thread:delegated-task:command%3Amcp%3A38ab21ea-325e-404d-93cf-3df792442ee4%3Adelegate-task%3Af41ef715-f72e-47e7-96ba-538af1346e7c
model: null
verdict: approve
created_at: 2026-12-20T09:14:39.374Z
---

## Summary

Reviewed the round-2 changes (`2eb82ad...d652d7b0cc814b282b693e28543ecb14001f8b77`, 22 files) and the full branch diff (`master...d652d7b0cc814b282b693e28543ecb14001f8b77`, 37 files) against the three Done when items in `.atelier/items/worldcrafter-uqj7/item.md`, `.atelier/missions/worldcrafter-o2wm/decisions.md`, `PRODUCT.md`, `DESIGN.md`, and `docs/rebuild/authored-metadata.md`.

Verified locally:
- Ran `bun run check` in `app`: `tsc --noEmit`, Biome (`350` files), and `2,303` tests across `123` files all passed with 0 failures.
- Ran `atelier check`: all records read and validated cleanly.
- Verified pinned compatibility fixtures (`app/src/storage/fixtures/` and `app/src/story/fixtures/lighthouse.story.json` / `lighthouse.documents.json`) are unchanged from `master`.
- Audited and reproduced with `bun -e`:
  - Authored article aliases in editor mention marking (`entryNames` in `app/src/app/world.ts`) and Sources prose suggestions (`listWikiArticles` / `detectProseSuggestions` in `app/src/app/sources-model.ts`) across actors, objects, and entities, including case-insensitive deduplication, articles without documents, and self-link exclusion.
  - Narrowing of `CraftMetadata` to `Book` (`app/src/story/containers.ts`) and rejection of book craft fields on chapters (`app/src/story/story.ts`), also closing round-1 deferred Finding 2.
  - Separation of `worldMetadata` from the legacy `story` record (`app/src/story/store.ts`), rejection of unknown/shadowing keys and duplicate `worldMetadata` records, and independent offline sync for premise, world defaults, and child records (`app/src/story/authoring.ts`, `app/src/sync/client.test.ts`).
  - No-op plan saves and order-only `moveScene` / `moveBook` / `moveChapter` edits (`app/src/story/containers.ts`, `app/src/story/containers.test.ts`), confirming unchanged saves write nothing and order-only moves write only `sceneOrder` without manufacturing anchors or rewriting unaffected records.

Not verified: live browser/Chromium interaction, service workers, or physical devices (relying on the unit/integration tests and in-process Worker sync tests for local review).

## Finding 1: Important: Authored article aliases are ignored by editor mention marking and prose-link suggestions despite `PRODUCT.md`
Recommendation: fix now
Was: 1-bico.1
Response: fixed in bc2c1dde898a2d962761ed746c5df746cce15c39
Now: fixed

Verified in `app/src/app/world.ts` (`entryNames`), `app/src/app/sources-model.ts` (`listWikiArticles`), `app/src/app/world.test.ts`, and via direct `bun -e` reproduction: actors, objects, and entities now match authored aliases alongside legacy and extracted aliases with case-insensitive deduplication, documentless article handling, and self-link exclusion, and the stale comment in `app/src/app/world.ts` is updated.

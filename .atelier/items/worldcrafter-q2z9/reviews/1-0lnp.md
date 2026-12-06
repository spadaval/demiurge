---
schema: atelier.review
schema_version: 3
round: 1
commit: 2ba6e4113695b669f16f9e9867a113b4a0f90005
reviewers:
- thread:delegated-task:command%3Amcp%3A1f01d204-3690-4028-bc95-6806a52de49b%3Adelegate-task%3Af71266d7-dd8a-45d6-abd1-53697ecd1987
model: gpt-6.1-sol
verdict: changes
created_at: 2026-12-06T19:29:06.638284709Z
---

## Summary

- Complexity: medium. The seed and docs are small, but removing `worldIndex` also changes the shared mention source and tab breadcrumbs.
- Value: high. A demo using the same Wiki and scene records as real worlds is needed to validate the unified model.
- Risk of merging: medium. The shared mention change affects existing worlds; the change is reversible and does not delete their stored records.

Reviewed `git diff master...2ba6e4113695b669f16f9e9867a113b4a0f90005`, the three Done when lines, and the Report. Traced the seed through `prepareWiki`, `executeStoryCommand`, `addArticleDocument`, manuscript projection, and generation's bible-context assembly. Checked the removed service's consumers and the documents against the storage and migration code. The seed uses unified scenes and articles, seeds the starter folders, and writes no legacy outline, timeline, or world entries. The documentation establishes the World/Story boundary and removes the undecided note. The scope is worth its value; no smaller outcome is needed.

Ran `cd app && bun run check`: typecheck and Biome passed; 1,925 tests passed, zero failed. Also ran an in-memory reproduction using a legacy person entry with alias `Ardelia`, a stored outline scene, `prepareWiki`, and `loadStory`: the alias matched with the previous mention input but not with the new one; the legacy scene did not become a bible scene. No source files were changed for these checks. I did not inspect browser rendering, push, or deploy.

## Finding 1: Important: Preserve existing aliases when switching mentions to Wiki records
Recommendation: fix now

`app/src/app/world.ts:73-88` now supplies only each record's `name` to the matcher. The removed implementation supplied the title and every stored `facts.aliases` value. This loses working mention marks in existing worlds after their entries become Wiki articles, not just the demo's fixture aliases. For example, a legacy person with title `Ardelia Vane` and alias `Ardelia` still has that alias in storage after `prepareWiki`, but `mentions("Ardelia stood.", entryNames(story))` now returns `[]`; the previous input returns the expected span for the same live article. The changed layer test removes the old expectations rather than protecting that behavior.

Keep the bible authoritative for which articles exist and what they are named, while preserving recognition of aliases already stored for migrated articles. Add a regression that starts with a legacy entry and alias, prepares the Wiki, and verifies that the alias still marks the surviving article. The future recognition item can add its broader annotation and indexing features; it does not preserve this behavior in the current change.

## Finding 2: Important: PRODUCT.md claims an outline migration that does not exist
Recommendation: fix now

`PRODUCT.md:69` says that legacy world entries and the outline are read once to move an older world into the bible. Only the world-entry migration exists. `prepareWiki` explicitly skips scene entries, and `loadStory` assembles `storyRecords`; neither converts an outline's scenes, order, books, or chapters. `app/src/time/store.ts` still reads the legacy outline for chronology and generation. In the in-memory reproduction, a stored outline containing one scene remains present after preparation while `loadStory(...).scenes` is empty.

Correct the sentence to distinguish the one-time world-entry migration from the retained legacy outline/timeline readers. Do not add an outline migration to this item merely to satisfy the sentence. The documentation should describe the behavior implemented here.

## Finding 3: Useful: Kesh's demo labels still treat an existing article as absent
Recommendation: defer

`app/src/demo/ninefold.ts:324-337` says Kesh has no article and offers “Add as a person,” while the same seed files his actor record into People and the new test expects that article there. His record lacks prose, not an article. The speaker fixture at line 237 also keeps `entryId: null`, so `SpeakersPanel` still labels him “not in the world yet.” This contradiction existed against the earlier bible too, so it is non-blocking, but the revised wording does not resolve it. Use an actually absent person for the discovery fixture, or distinguish an existing article with unwritten prose and make the speaker presentation agree.

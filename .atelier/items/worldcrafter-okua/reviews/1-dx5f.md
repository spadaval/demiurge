---
schema: atelier.review
schema_version: 3
round: 1
commit: 90a1e65a99844b6af585c4db85362f93754e8349
reviewers:
- thread:delegated-task:command%3Amcp%3A0751c46a-40ef-4673-8e58-1588015482fa%3Adelegate-task%3A61d00f3a-12fa-43f6-abbb-038e14548b12
model: gpt-6.1-sol
verdict: conditional
created_at: 2026-12-06T18:41:26.261589089Z
---

## Summary

Complexity: high. The change adds an 824-line recursive tree with several forms, asynchronous writes, and actions across folders, actors, objects and entities.

Value: high. The mission needs writers to create and organize the Wiki in real worlds.

Risk of merging it: high. These controls change persistent records, and one valid folder choice silently files an article somewhere else.

I read the complete application diff at 90a1e65a99844b6af585c4db85362f93754e8349 and followed the folder query, story commands, bible refresh and edit-report paths. I checked every Done when line against that code and the app tests. `cd app && bun run check` passed: type check, Biome and 1,889 tests, with zero failures. The existing tests cover starter folders, creation, nested filing, rename, refused moves, reload, folder deletion, retained article prose, and failed storage writes.

I also ran temporary app tests outside the checkout. All ten offered article kinds could be created, renamed and moved to the top level. Deleting an actor with a membership displayed the membership in “Also removed” and removed it from storage. Two additional cases failed: selecting a folder with ID `default` or `*default` and creating a person stored `folderId: "starter-people"` instead of the chosen folder. The reproducer is `/tmp/worldcrafter-okua-review/extra.test.tsx`, with results in `/tmp/worldcrafter-okua-review-extra.log`.

The Report correctly identifies that the inspector currently has no remove control. The use of `bible.edit` for deletion is a reasonable adaptation: it runs the same `executeStoryCommand` and supplies the existing removal report. The prose document remains stored. The remaining scope is worth building; no shrink is needed.

I did not open a browser or verify visual layout. Fold-state persistence and the stacked sidebar are outside this item's scope.

## Finding 1: Important: Valid folder IDs are mistaken for the new article's default-folder choice
Recommendation: fix now

In `app/src/app/wiki-tree.tsx:194`, `createArticle` treats the string `"default"` as the instruction to omit `folderId`. But `FolderChoice` at line 751 also permits any folder ID as a string. The form has a second collision at lines 753 and 775: a folder whose ID is `"*default"` is decoded as the default-folder option. Both IDs are accepted by `addFolder`, including through the agent's existing command path.

Reproduced in a fresh non-demo world for each ID: execute `addFolder` with that ID, name `Other` and `parentId: null`; select `Other` in the tree; choose `+ Article`; enter `Mara`; submit. The UI starts with `Other` selected, but the stored actor is filed in `starter-people`. The writer's explicit destination is silently ignored. This also affects choosing either folder in the new article's destination select.

Keep the default choice distinct from arbitrary folder IDs through both the select's option values and the submitted command. For example, use a discriminated choice and encode actual folder option values separately from the default option. Do not reserve these IDs or rename existing folders.

Acceptance for conditional approval: add an app regression test parameterized over `default` and `*default` that creates each folder through `bible.execute`, selects it, creates a person through the tree, and asserts the stored actor's `folderId` equals that folder ID. Both explicit destinations must work, while the existing no-selection place test must still file in Places and the top-level choice must still omit the folder. `app`'s `bun run check`, which Atelier's merge check runs, must pass with these tests included. This is one mechanical correction to choice encoding and needs no change to the item's Goal, Done when or Scope.

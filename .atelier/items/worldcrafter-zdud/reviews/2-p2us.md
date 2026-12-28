---
schema: atelier.review
schema_version: 3
round: 2
commit: 0bc87609b56947f8e34640276da88a755a60c933
reviewers:
- thread:delegated-task:command%3Amcp%3Ac908d537-c5af-4507-87ad-9b2645309bff%3Adelegate-task%3A85c0aed5-4783-49b0-b28f-0444d13f5de9
model: null
verdict: approve
created_at: 2026-12-28T11:45:40.721Z
---

## Summary

Reviewed round 2 commit `ba3ec3d2` (34 files) and audited the full `StoryView`/`SceneView` type boundary, all scene-writing paths, intra-scene contradiction ordering, and beat `reliesOn` visibility.

**Checked:**
- Read the full diff of `ba3ec3d2` across `app/src/story/`, `app/src/context/`, `app/src/layers/`, `app/src/app/`, and `docs/rebuild/story-model.md`, plus the new tests (`scene-writes.test.ts`, `sources.app.test.tsx`, `event-editor.app.test.tsx`, `scene-links.test.ts`, `beat-contradictions.test.ts`, `unified-context.test.tsx`).
- Audited every caller of `storyWithBeatLinks`, `effectiveSceneLinks`, `storyWithOwnLinks`, `canonicalStory`, `sceneOfDocument`, `eventRow`, `eventRows`, `scenesTouching`, and every `setScene*` writer across `app/src/` and `app/scripts/`, including `sources-model.ts` / `scene-details.tsx`, `event-editor.tsx`, `story/write.ts`, and a fourth writer path in `app/src/app/article-page.tsx` (`InManuscript` and `LinkScene`, which display beat-included `entityBacklinks` scenes but look up the stored `Scene` from `useInspector().story.scenes` before calling `linkArticleCommand` or `unlinkArticleCommands`). Confirmed `SceneView` and `StoryView` cannot be assigned to `Scene` or `Story`, and the only two production `as Story` casts (`story/scene-links.ts:169` and `story/trash.ts:21`) are guarded by `withoutLinks` and `sources` WeakMaps populated by `projectionOf`.
- Ran a targeted reproduction script verifying: (1) `sceneOfDocument` + `linkArticleCommand`/`unlinkArticleCommands` leaves beat-only links off the stored `Scene`; (2) `storyContradictions` (on both raw `Story` and `storyWithBeatLinks(story)`) reports `set_up_late` for a beat relying on a secret known by a scene actor, a beat-only object, or an actor in the scene cast before a later beat reveals them; and (3) `beatView` forwards beat-level `reliesOn` into `projectScene`, `sceneEvidence`, and `gatherWorldContext` (`linkedToScene: true` only on that beat) while concealing its words and omitting concealed articles when a later beat reveals them.
- Ran `cd app && bun run check`: `tsc --noEmit`, `biome check` (861 files), and `bun test` (6,776 pass, 1 skip, 0 fail across 280 files).
- Ran `cd app && bun scripts/eval-coauthor.ts --measure-only`: 14,293 chars combined (14,301 serialized), under the 16,500 ceiling.
- Ran `cd app && bun run build` (`built in 1.02s`) and `cd app && bun run check:regenerate` (`PASS`).

**Could not check:** Did not re-run `check:co-author`, `check:script`, or `sync-builds-trial.ts` (round 2 did not change Co-author tools, script sandbox, or sync wire/storage formats).

All round 1 findings (including deferred `1-ykjl.3`) are resolved with no new blocking issues.

## Finding 1: Important: Linking or unlinking an article in Scene Details copies beat links onto the stored Scene record
Recommendation: fix now
Was: 1-ykjl.1
Response: fixed in ba3ec3d20775f6d897db59b1b0128e7410f20ca8
Now: fixed

## Finding 2: Important: Intra-scene set_up_late check misses beat reliesOn when an actor in the scene knows the secret
Recommendation: fix now
Was: 1-ykjl.2
Response: fixed in ba3ec3d20775f6d897db59b1b0128e7410f20ca8
Now: fixed

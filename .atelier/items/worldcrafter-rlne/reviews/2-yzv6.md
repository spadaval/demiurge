---
schema: atelier.review
schema_version: 3
round: 2
commit: 39a894f0bd0da65740efa129b57f5f81d4632e9e
reviewers:
- thread:delegated-task:command%3Amcp%3A38ab21ea-325e-404d-93cf-3df792442ee4%3Adelegate-task%3A07648d20-e65a-483d-97c6-e83e0ad658e6
model: gemini-4-neon
verdict: approve
created_at: 2026-12-20T07:26:42.711Z
---

## Summary

Reviewed the full submitted diff (`master...39a894f0bd0da65740efa129b57f5f81d4632e9e`, 25 files), focusing on the round-2 fixes in `a11d4a46bcf93a213665303fbcfc1d745f7574f2` and verifying the complete change against every Done when line in `.atelier/items/worldcrafter-rlne/item.md` and `.atelier/missions/worldcrafter-o2wm/decisions.md`.

Verified locally:
- Ran `bun run check` in `app`: `tsc --noEmit`, Biome (`344` files), and `2,259` tests across `121` files all passed.
- Verified all three round-1 findings (`1-5gie.1`, `1-5gie.2`, `1-5gie.3`) are fixed both in code and via direct `bun -e` reproductions and new regression tests in `app/src/story/containers.test.ts`.
- Verified the round-1 deferred inspector packaging fix (`app/src/app/inspector.tsx:2685-2700`, `app/src/app/inspector.test.tsx:770-780`) and the new read-only `list book` / `list chapter` query across CLI and agent (`app/src/story/queries.ts:603-625`, `app/scripts/story.ts:1845`, `app/src/story/tools.ts:1093`).
- Audited v1/v2 read and write boundaries (`story.ts`, `store.ts`, `wiki.ts`), unsupported/mixed record rejection, empty placement and `removeSceneFromManuscript` anchor repair (`containers.ts`), atomic moves and `addSceneWithDocument`, CLI/agent registration, demo data, manuscript/rail IDs, compatibility fixtures, and docs (`PRODUCT.md`, `DESIGN.md`, `docs/rebuild/manuscript-containers.md`, `docs/rebuild/history.md`, `docs/rebuild/story-model.md`).

Not verified: live browser interaction, live cross-device sync, or post-wipe recovery (local synthetic review only).

## Finding 1: Important: `moveChapter` stores a foreign scene ID as `beforeSceneId` at the end of a book or inside an empty book
Recommendation: fix now
Was: 1-5gie.1
Response: fixed in a11d4a46bcf93a213665303fbcfc1d745f7574f2
Now: fixed

Verified in `app/src/story/containers.ts:345-352`: book-scoped `moveChapter` now omits `beforeSceneId` whenever `right?.bookId !== command.bookId`, covering both end-of-book placement and empty destination books. Confirmed via regression test (`containers.test.ts:829-860`) and direct `bun -e` reproduction: `e_end` has no `beforeSceneId` and stays at book end after moving `c2` to index `0`.

## Finding 2: Important: `storyFromRecords` fails to load partial-sync v2 stories when scenes with `bookId`/`chapterId` arrive before `story` and container records
Recommendation: fix now
Was: 1-5gie.2
Response: fixed in a11d4a46bcf93a213665303fbcfc1d745f7574f2
Now: fixed

Verified in `app/src/story/store.ts:289-307`: `storyFromRecords` now infers `STORY_VERSION` when `meta?.version` is absent and any `book`, `chapter`, or scene carrying `bookId`/`chapterId` is present, and gates `books`/`chapters` consistently on `version === 1`. Explicit `version: 1` and mixed v1/v2 records still fail validation. Confirmed via `containers.test.ts:862-901` and direct `bun -e` checks (scene-first partial sync, `meta` without `version`, explicit v1 rejection, and mixed v1/v2 rejection).

## Finding 3: Important: `removeScene` leaves stale `beforeSceneId` anchors on empty containers, moving them to the end of the story or book
Recommendation: fix now
Was: 1-5gie.3
Response: fixed in a11d4a46bcf93a213665303fbcfc1d745f7574f2
Now: fixed

Verified in `app/src/story/containers.ts:398-456` and `app/src/story/commands.ts:947`: `removeSceneFromManuscript` re-anchors empty containers whose `beforeSceneId === id` and containers losing their last scene to the surviving boundary within the same parent, and preserves sibling order via pre-removal ranks whenever boundaries merge. Confirmed via `containers.test.ts:903-975` and direct `bun -e` reproduction.

## Finding 4: Useful: Moving a populated chapter out of its book leaves empty siblings in the old book with a stale foreign `beforeSceneId`
Recommendation: defer
Dropped by mcp:8a68f758-f2c4-4115-a4b8-de1ef162f891: Fixed in f2f88a9 and verified in 3-e00j. When a scene leaves its book, empty chapters keep an anchor in the original book or stay at its end.

In `app/src/story/containers.ts:359-382`, `moveChapter` updates the moved chapter and its scenes without re-anchoring empty chapters remaining in the source book whose `beforeSceneId` pointed to one of the moved scenes. Because `containerPosition` (`containers.ts:149-156`) ignores anchors with `s.bookId !== parent`, an empty chapter placed before the moved chapter falls to the end of the source book while retaining the now-foreign `beforeSceneId`. If that scene is later deleted from an index before the source book, `removeSceneFromManuscript` (`containers.ts:410`) clamps `Math.min(index, containerPosition(...))` down to `index` and can jump the empty chapter back to the start of the source book.

Reproduced against `39a894f0bd0d`: in book `b1` with `["e_start", "c1" (s0), "c2" (s1)]`, moving `c1` to root at index `0` leaves `e_start.beforeSceneId === "s0"` and moves `e_start` to `["c2", "e_start"]`; subsequently removing `s0` flips `b1` back to `["e_start", "c2"]`.

Deferred because no scenes, memberships, disclosure, or Done when guarantees are broken, and it only arises when a populated chapter leaves a book that has an empty sibling anchored to it; safe to clean up alongside follow-up planning/move work.

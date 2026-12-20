---
schema: atelier.review
schema_version: 3
round: 1
commit: ca69954cc5a7e13940173499fd41868adc9dddef
reviewers:
- thread:delegated-task:command%3Amcp%3A38ab21ea-325e-404d-93cf-3df792442ee4%3Adelegate-task%3A76c0dffb-527a-4df2-b9c9-45f551dc2f83
model: gemini-4-neon
verdict: changes
created_at: 2026-12-20T07:14:34.948Z
---

## Summary

Reviewed the full submitted diff (`master...ca69954cc5a7e13940173499fd41868adc9dddef`, 23 files) against all five Done when items in `.atelier/items/worldcrafter-rlne/item.md`, the agreed design in `.atelier/missions/worldcrafter-o2wm/decisions.md`, and surrounding callers (`wiki.ts`, `world-file.ts`, `history/bundle.ts`, `history/git.ts`, `history/repository.ts`, `app/services.ts`, `app/import-mode.tsx`, `app/world-management.ts`, `story/edit-report.ts`).

Verified locally:
- Ran `bun run check` in `app`: `tsc --noEmit`, Biome (`344` files), and `2,254` tests across `121` files all passed.
- Verified v1-to-v2 pure reads, atomic writer preparation with `prepareWiki`, direct saves, CLI/agent registration, demo data, pinned compatibility fixtures, old/new checkpoints and Git bundles, and unsupported/mixed record rejection.
- Reproduced three edge-case bugs directly against the submitted code using `bun -e` (details in Findings 1–3).

Not verified: live browser interaction, live cross-device sync, or post-wipe recovery (out of scope for local synthetic review).

### Sizing

- **Complexity:** high — introduces Story v2 durable containers, v1→v2 contiguous-run migration, empty-container placement semantics, and shared CLI/agent/store command contracts that downstream items (`worldcrafter-1p7u`, `worldcrafter-uqj7`, `worldcrafter-oyj1`) must keep.
- **Value:** high — the mission outcome requires durable book/chapter identity, empty containers, and stable telling order/disclosure across migrations and edits.
- **Risk of merging it:** medium — schema migration and container placement affect every world load and edit; silent misplacement of empty containers or partial-sync load failures would surface to writers in normal use, though all three issues found below are small, localized fixes.

The scope is proportionate to the outcome: planning UI stays in `worldcrafter-1p7u`, authored timestamps stay in `worldcrafter-uqj7`, and `CliCommandType` stays intact for `worldcrafter-ao75`. No shrink or reject finding is warranted.

## Finding 1: Important: `moveChapter` stores a foreign scene ID as `beforeSceneId` at the end of a book or inside an empty book

Recommendation: fix now

In `app/src/story/containers.ts:345-351`, `applyContainerCommand` sets `beforeSceneId` unconditionally to `rest[command.index]?.id`:

```ts
const anchor = rest[command.index]?.id;
const { beforeSceneId: _anchor, ...withoutAnchor } = found;
const placed = {
  ...withoutAnchor,
  ...(anchor === undefined ? {} : { beforeSceneId: anchor }),
  order: command.order ?? found.order,
};
```

When `command.type === "moveChapter"` with a non-null `bookId` places a chapter at the end of a populated book (`command.index === last + 1`, where `rest[command.index]` belongs to the next book or the root) or reorders an empty chapter inside an empty book, `beforeSceneId` is saved with a scene ID outside `command.bookId`. That only appears to place the chapter at the book's end while that scene stays outside the book. If that scene (or its chapter) is later moved into `command.bookId`, `containerPosition` (`containers.ts:149-157`) matches `s.id === container.beforeSceneId && s.bookId === parent` and teleports the empty end chapter to before the moved scene.

Reproduced against the submitted code:
1. Book `b1` has chapter `c1` with scene `s1` (index `0`); book `b2` has chapter `c2` with scene `s2` (index `1`).
2. Add empty chapter `e_end` in `b1` and run `moveChapter({ id: "e_end", bookId: "b1", index: 1 })`. `e_end.beforeSceneId` is stored as `"s2"`, and `containersInOrder(story, "chapter", "b1")` is `["c1", "e_end"]`.
3. Run `moveChapter({ id: "c2", bookId: "b1", index: 0 })` to move `c2` to the start of `b1`. `e_end` teleports to position `0`, giving `["e_end", "c2", "c1"]` instead of `["c2", "c1", "e_end"]`.

Fix: for `moveChapter` with `command.bookId !== null`, only set `beforeSceneId` when `rest[command.index]?.bookId === command.bookId`; otherwise omit `beforeSceneId` so end-of-book placement stays an explicit end anchor. Add a regression test covering an empty chapter placed at the end of a book followed by moving a subsequent chapter into that book (and moving three empty chapters around populated siblings in a populated book).

## Finding 2: Important: `storyFromRecords` fails to load partial-sync v2 stories when scenes with `bookId`/`chapterId` arrive before `story` and container records

Recommendation: fix now

In `app/src/story/store.ts:288-300`, when the `story` singleton has not arrived yet (`meta === null`), `storyFromRecords` infers `version: 1` whenever there are no `book` or `chapter` records yet:

```ts
version:
  meta?.version ??
  (all("book").length || all("chapter").length ? STORY_VERSION : 1),
...
...(meta?.version === 1 ||
(meta === null && !all("book").length && !all("chapter").length)
  ? {}
  : { books: all("book"), chapters: all("chapter") }),
```

If sync delivers v2 `scene` records carrying `bookId` or `chapterId` before the `story`, `book`, and `chapter` records arrive, `storyFromRecords` passes `version: 1` to `storyFromJson`, which rejects the story with `"scene membership does not match the story version"`. (Similarly, if `meta` is an object missing `version`, line 289 defaults `version` to `1` while line 297 still attaches `books`/`chapters` because `meta !== null`, failing with `"v1 stories cannot contain durable containers"`.)

Reproduced against the submitted code:
- Calling `storyFromRecords` with a single v2 `scene` record (`bookId: "late-book"`, `chapterId: "late-chapter"`) and no `story`/`book`/`chapter` records returns `Err({ kind: "invalid_story", message: "scene membership does not match the story version" })`.

The existing partial-sync test in `app/src/story/containers.test.ts:698-708` only tests `parseStory(serializeStory(partial))` (which includes `version: 2`), so it does not cover `storyFromRecords` without the `story` record, even though `store.ts:231-234` and `decisions.md` require partial-sync arrivals to load while retaining dangling parent IDs.

Fix: when `meta === null`, infer `STORY_VERSION` if any `book` record, `chapter` record, or `scene` record with `bookId`/`chapterId` is present (mixed v1 `book`/`chapter` and v2 `bookId`/`chapterId` records will still be rejected by `checkStory`), and gate `books`/`chapters` consistently on `version === 1`. Add a `storyFromRecords` regression test for v2 scenes arriving before `story`/`book`/`chapter`.

## Finding 3: Important: `removeScene` leaves stale `beforeSceneId` anchors on empty containers, moving them to the end of the story or book

Recommendation: fix now

In `app/src/story/commands.ts:939-963`, `removeScene` cleans up `readerQuestions.opensAt`/`answeredAt` and other refs via `withoutRefs`, but does not update `beforeSceneId` on `story.books` or `story.chapters`. When the removed scene was the anchor for an empty book or empty chapter, `containerPosition` (`app/src/story/containers.ts:149-163`) fails to find `beforeSceneId` in `story.scenes` and falls back to the end of the book or the end of the story.

Reproduced against the submitted code:
1. Story has book `b1` (chapter `c1` with scenes `x1`, `x2`), book `b2` (`x3`), empty book `prologue` at index `0` (`beforeSceneId: "x1"`), and empty chapter `intro` in `b1` at index `0` (`beforeSceneId: "x1"`).
   - `containersInOrder(story, "book")` is `["prologue", "b1", "b2"]`.
   - `containersInOrder(story, "chapter", "b1")` is `["intro", "c1"]`.
2. Run `removeScene({ id: "x1" })`.
   - `containersInOrder(story, "book")` becomes `["b1", "b2", "prologue"]`.
   - `containersInOrder(story, "chapter", "b1")` becomes `["c1", "intro"]`.

Deleting the first scene of a chapter or book is a normal writing edit and should not silently teleport empty containers placed ahead of it to the end of the manuscript or book.

Fix: in `removeScene`, re-anchor any book or root chapter whose `beforeSceneId === id` to the next remaining scene after the removed scene's index (or omit `beforeSceneId` if it was the last scene), and re-anchor any book-scoped chapter whose `beforeSceneId === id` to the next remaining scene in the same book after the removed scene's index (or omit `beforeSceneId` if none remains in that book). Add a regression test for deleting an anchored scene.

## Finding 4: Useful: Inspector `Packaging` row renders a leading separator or blank value for unnamed or late-arriving containers

Recommendation: defer
Dropped by mcp:8a68f758-f2c4-4115-a4b8-de1ef162f891: Fixed in a11d4a4 and verified in 2-yzv6. The inspector distinguishes unavailable containers from blank titles.

In `app/src/app/inspector.tsx:2688-2700`, `recordFields` formats a scene's packaging with:

```tsx
[
  story.books.find((b) => b.id === s.bookId)?.title,
  story.chapters.find((c) => c.id === s.chapterId)?.title,
]
  .filter((title) => title !== undefined)
  .join(" › ")
```

Because v2 explicitly permits blank container titles (`""`) and late-arriving parent records (`find(...)` returning `undefined`), an unnamed book with a titled chapter renders `" › Ashore"`, and a scene with only an unnamed or late-arriving parent renders an empty string instead of `"Untitled"` or a placeholder. Safe to defer to `worldcrafter-1p7u` when container display/planning UI is built.

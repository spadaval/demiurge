---
schema: atelier.review
schema_version: 3
round: 2
commit: aa31ad62b1907c7358fb0852a913e43ddde98c23
reviewers:
- thread:delegated-task:command%3Amcp%3A8067ad24-24d6-46c2-859b-e8045ad0d0a8%3Adelegate-task%3Af4c161ab-e091-48d6-ad2f-422963b707f6
model: null
verdict: changes
created_at: 2026-12-21T08:41:35.713Z
---

## Summary

Reviewed the round 1 follow-up (`9eb8d39148cf0e79ff40fc40adb9fa9cdb8e00be`) and the full diff `master...aa31ad62b1907c7358fb0852a913e43ddde98c23` across `app/src/app/` (`talk.ts`, `topics.tsx`, `anchored-talk.tsx`, `work-guards.ts`, `main.tsx`, `styles.css`, and app/style tests), `app/src/talk/` (`scope.ts`, `talk.ts`, `retry.test.ts`), `DESIGN.md`, `PRODUCT.md`, and `docs/rebuild/talk-pages.md`, plus `app/src/app/services.ts` and `app/src/app/bible.ts`.

Verified locally:
- `NODE_OPTIONS=--max-old-space-size=4096 bun run -- tsc --noEmit` and `bun run -- biome check` (400 files) passed in `app/`.
- `bun test src/app/topics.app.test.tsx src/app/anchored-talk.app.test.tsx src/app/topics.styles.test.ts src/app/work-guards.app.test.tsx src/talk/retry.test.ts src/app/sidebar.app.test.tsx src/app/panes.app.test.tsx` passed (334 tests, 2,807 assertions).
- `git diff --check master...aa31ad62b1907c7358fb0852a913e43ddde98c23` and `atelier check` passed.
- Direct reproduction script against `createAppTalk` with `lighthouse.story.json` confirmed Finding 3.

Carried findings `1-tgzd.1` and `1-tgzd.2` are fixed: `useTalkOpener.show` opens the scene's Talk route without overwriting an existing passage draft, `TalkPage` reads live `bible.state` and guards composer creation against `problem`/`invalid`, `anchor()` uses accurate conflict copy when a scene scope collides with a passage scope, and `anchored-talk.app.test.tsx` now tests stale passage anchors, reload recovery without leaking passage state, Trash removal/restoration, and failed story-read retry. The delayed-read rename protection (`renames` revision watermark in `refresh()`/`turn()` and `previous` view check in `open()`) holds against delayed topic, ledger, and reply reads.

Could not check: real Chromium rendered layout and touch interaction at 320/860/1400px, native browser `beforeunload` prompts, live LLM providers, or physical touch devices.

## Finding 1: Important: Clicking Talk on a scene with an open passage draft replaces it or raises a false passage-conflict error
Recommendation: fix now
Was: 1-tgzd.1
Response: fixed in 9eb8d39148cf0e79ff40fc40adb9fa9cdb8e00be
Now: fixed

## Finding 2: Important: Done when proof for hosted passage drafts omits stale-anchor and reload tests
Recommendation: fix now
Was: 1-tgzd.2
Response: fixed in 9eb8d39148cf0e79ff40fc40adb9fa9cdb8e00be
Now: fixed

## Finding 3: Important: Closing a topic right after editing its title fails with a false error, and successful rename or close leaves the blocked-close error visible

Recommendation: fix now

In `app/src/app/talk.ts:712-743`, `setStatus` now blocks closing a topic whenever `draft?.renaming` is true, while neither `rename` nor `setStatus` clears `errors` on success:

```ts
    async rename(id, title) {
      const renamed = await topicEdits.track(talk.rename(id, title));
      if (renamed.isErr()) return fail(id, renamed.error);
      ...
      if (unsent.get().get(id)?.title === title)
        setUnsent(id, { title: "", renaming: false });
    },
    async setStatus(id, status) {
      const draft = unsent.get().get(id);
      if (
        status !== "open" &&
        (draft?.renaming || draft?.text || nextEdited(nextTurns.get().get(id)))
      ) {
        setIn(
          errors,
          id,
          "Finish the title and send or clear unfinished discussion edits before closing this topic.",
        );
        return;
      }
      const set = await topicEdits.track(talk.setStatus(id, status));
      if (set.isErr()) fail(id, set.error);
      await Promise.all([open(id), refresh()]);
    },
```

This causes two misleading failures in normal use on `.topic-title-row`:

1. **Renaming and immediately clicking Resolve or Archive:** When the writer edits the title input to a valid new name and clicks **Resolve** or **Archive** right next to it, `mousedown` triggers `blur` → `talk.rename(id, title)` (an async storage write), and `click` triggers `talk.setStatus(id, status)`. Whenever `click` runs before `talk.rename` finishes (always on touch taps where `blur` and `click` dispatch synchronously in one turn, and on fast desktop clicks against IndexedDB), `setStatus` sees `draft?.renaming === true`, refuses to close the topic, and displays `"Finish the title and send or clear unfinished discussion edits before closing this topic."`. Milliseconds later `talk.rename` commits the title and clears `renaming: false`, leaving the topic still open with a false error claiming the title is unfinished.
2. **Stale error banner after recovery and close:** Even after the writer resolves a blocked close (for example, the exact flow in `app/src/app/topics.app.test.tsx:1583-1610`: failed empty rename → click Resolve/Archive → type `"New name"` → blur → click Archive), neither `rename` nor `setStatus` clears `errors.get().get(id)`. The red alert `"Finish the title and send or clear unfinished discussion edits before closing this topic."` stays displayed on the already-archived/resolved topic until manually dismissed.

Reproduced directly against `createAppTalk` with `lighthouse.story.json`:
- After `rename(id, "")` → `setStatus(id, "resolved")` → `rename(id, "New name")` → `setStatus(id, "archived")`, the topic reached `status: "archived"` while `errors.get().get(id)` still held `"Finish the title and send or clear unfinished discussion edits before closing this topic."`.
- With `unsent` set to `{ title: "Edited title", renaming: true }`, starting `rename(id, "Edited title")` and immediately invoking `setStatus(id, "resolved")` ended with `title: "Edited title"`, `status: "open"`, `renaming: false`, and `errors.get().get(id)` set to `"Finish the title and send or clear unfinished discussion edits before closing this topic."`.

Track per-topic in-flight rename promises so `setStatus` awaits any pending rename on `id` before checking `draft?.renaming` (still blocking if the rename failed or if newer edits remain in `unsent`), and clear `errors` for `id` when `rename` or `setStatus` succeeds. Cover both cases in `app/src/app/topics.app.test.tsx`.

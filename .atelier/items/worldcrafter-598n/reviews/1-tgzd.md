---
schema: atelier.review
schema_version: 3
round: 1
commit: dd0897bff02060004e3fb749a8e980e0ca67a8f5
reviewers:
- thread:delegated-task:command%3Amcp%3A8067ad24-24d6-46c2-859b-e8045ad0d0a8%3Adelegate-task%3Ab34d1835-73fa-4722-b0d8-76c681e930ea
model: null
verdict: changes
created_at: 2026-12-21T08:22:33.694Z
---

## Summary

Reviewed the full diff `master...dd0897bff02060004e3fb749a8e980e0ca67a8f5` across `app/src/app/` (`talk.ts`, `topics.tsx`, `anchored-talk.tsx`, `work-guards.ts`, `main.tsx`, `styles.css`, and app/style tests), `app/src/talk/` (`scope.ts`, `talk.ts`, `retry.test.ts`), `DESIGN.md`, and `PRODUCT.md`, plus surrounding callers in `app/src/app/shell.tsx`, `app/src/app/beside.tsx`, `app/src/app/tab-routes.ts`, `app/src/app/gloss.tsx`, and `app/src/workspace/tabs.ts`.

Verified locally:
- `NODE_OPTIONS=--max-old-space-size=4096 bun run -- tsc --noEmit` and `bun run -- biome check` (400 files) passed in `app/`.
- `bun test src/app/topics.app.test.tsx src/app/anchored-talk.app.test.tsx src/app/topics.styles.test.ts src/app/work-guards.app.test.tsx src/talk/retry.test.ts src/app/sidebar.app.test.tsx src/app/panes.app.test.tsx` passed (326 tests, 2,751 assertions).
- `git diff --check master...dd0897bff02060004e3fb749a8e980e0ca67a8f5` and `atelier check` passed.
- Direct reproduction scripts against `createAppTalk` and `preventDeparture` with `lighthouse.story.json` confirmed Findings 1 and 3.

Could not check: real Chromium rendered layout at 320/860/1400px, native browser `beforeunload` prompts, live LLM providers, or physical touch devices.

### Size

- **Complexity:** medium — moves unsent drafts off `/topic/<id>` onto per-subject in-memory composers on `TalkPage`, adds `composers`/`missing`/`readErrors` stores and `onStored` handoff in `app/src/app/talk.ts`, shares inline rename state through `unsent`, updates empty-session topic-prompt refresh in `app/src/talk/talk.ts`, and wires browser `beforeunload` to `work-guards.ts`.
- **Value:** high — eliminates the dead `"New topic"` tabs after reload (`worldcrafter-c3b8`) and removes the upfront title gate so writers can ask immediately and rename inline.
- **Risk of merging it:** medium — touches Talk routing, tab lifecycle, departure guards, and first-turn request preparation in normal flows, though failures are visible and reversible without corrupting stored topics.

The overall architecture is clean and well scoped; the change is worth merging once the two `fix now` findings below are resolved.

## Finding 1: Important: Clicking Talk on a scene with an open passage draft replaces it or raises a false passage-conflict error

Recommendation: fix now

In `app/src/app/anchored-talk.tsx:116-120`, `useTalkOpener.show` calls `talk.anchor(targetScope(target))` unconditionally whenever `on.length === 0 && !talk.readOnly`:

```ts
if (on.length === 0 && !talk.readOnly) talk.anchor(targetScope(target));
openBeside(talkTab(targetText(target)), same);
```

Because passage drafts are now hosted on the scene's Talk route (`sheet:talk/scene:<id>`), clicking **Talk** in a scene's head row while that scene has no stored topics yet and already has an open passage draft passes `{ kind: "scene", scene }` to `talk.anchor()` (`app/src/app/talk.ts:543-566`), which collides with the existing `{ kind: "passage", ... }` composer:

1. **Dirty passage draft:** When the writer has typed into the passage composer (or edited its next-turn request) and later clicks **Talk** on the scene sheet to return to or focus the scene's Talk sheet, `talk.anchor()` sees `sameScope(existing, scope) === false` and sets `errors` on the draft to `"Your unfinished discussion still uses the first selection. Send it or choose Discard discussion draft, then select the other passage again."` — showing a false red alert about selecting another passage when the writer only clicked **Talk**.
2. **Untouched passage draft:** When the writer selected a passage, clicked **Talk about selection**, and then clicked **Talk** on the scene sheet before typing, `talk.anchor()` calls `this.discardDraft(id)` and silently discards the passage draft and its quote, replacing it with a whole-scene draft.
3. Similarly, `useTalkOpener.show` does not check `talk.problem.get()`, so if loading topics failed (`on.length === 0`), clicking **Talk** still creates an in-memory draft even if the scene has stored topics. And in `app/src/app/talk.ts:559`, the conflict notice assumes both the existing draft and the new request are passage selections, which also reads oddly when a writer has a dirty whole-scene draft and clicks **Talk about selection** (or has a dirty passage draft and clicks **New topic**).

Reproduced against `createAppTalk` with `lighthouse.story.json`:
- With a typed passage draft on `storm-night`, calling `app.anchor({ kind: "scene", scene: "storm-night" })` set `app.errors.get().get(id)` to `"Your unfinished discussion still uses the first selection. Send it or choose Discard discussion draft, then select the other passage again."`.
- With an untouched passage draft on `storm-night`, the same call removed the passage draft (`oldPassageLost: true`) and replaced it with `{ kind: "scene" }`.

`useTalkOpener.show` should not call `talk.anchor(targetScope(target))` when a composer already exists for `targetText(target)` or when `talk.problem.get()` is set (`TalkPage` already auto-opens a scene composer when `!composer && on.length === 0 && !problem && !invalid`), and `anchor()`'s conflict message should stay accurate when either the existing draft or the incoming scope is the whole scene.

## Finding 2: Important: Done when proof for hosted passage drafts omits stale-anchor and reload tests

Recommendation: fix now

Done when line 4 states:

> Host a passage draft in memory on its scene discussion sheet. Test a second selection while typing, stale anchors, open beside and reload. Reuse the worldcrafter-70wn guard. Never put an unsent passage ID or text into a saved link.

The diff does not include tests for **stale anchors** or **reload** on a hosted passage draft:
- `app/src/app/anchored-talk.app.test.tsx` tests a second selection while typing with explicit discard (`lines 797-842`) and open beside with a held first save (`lines 853-900`). Its only `.topic-stale` assertion is a pre-existing line (`line 444`) checking that an *unstale* stored topic has no stale notice.
- `app/src/app/topics.app.test.tsx:1450-1474` tests browser reload only for a World Talk draft on `/talk`, not for a passage draft hosted on `/talk?about=scene:...`.
- `app/src/talk/retry.test.ts` tests stale passage anchors only at the storage/service layer (`createTalk`), not through the hosted in-memory passage composer on `TalkPage`.

Add app-level tests in `app/src/app/anchored-talk.app.test.tsx` exercising:
1. A hosted passage draft whose scene prose changes before Send (stale anchor): Send refuses without storing a topic, keeps the unsent question in the composer, surfaces the refusal/stale recovery guidance, and allows explicit discard.
2. Reloading while a passage draft is open on its scene's Talk sheet: the saved tabs restore `/talk?about=scene:...` cleanly with no passage quote, anchor, draft ID, or unsent text surviving reload and no dead topic link.

## Finding 3: Useful: Resolving or archiving a topic after a failed inline rename leaves renaming: true blocking departure with no visible input

Recommendation: defer
Dropped by mcp:8a68f758-f2c4-4115-a4b8-de1ef162f891: Fixed in 9eb8d39 and d715c95. A refused rename keeps its field and blocks closing. Resolve and Archive wait for a valid save, recheck newer drafts and clear obsolete warnings. Verified by 3-nbu6 and twelve Chromium cases across three widths.

Because `TopicSheet` (`app/src/app/topics.tsx:744-769`) now stores inline rename state in `talk.unsent` with `renaming: true` and `preventDeparture()` / `protectBrowserUnload()` (`app/src/app/work-guards.ts:64-89`) checks `draft.renaming`, closing a topic while a rename failed leaves `renaming: true` stranded without a visible control:

1. On an open topic, the writer clears the title field (`unsent` becomes `{ title: "", renaming: true }`) or hits a rename save error, then clicks **Resolve** or **Archive**.
2. Blur triggers `talk.rename(id, "")`, which fails with `no_title` and leaves `unsent.renaming === true`. Click triggers `talk.setStatus(id, "resolved")`, which succeeds.
3. `TopicSheet` replaces `<TopicTitleField>` with `<h1>{topic.title}</h1>` (`open === false`), hiding the failed rename completely, while `talk.unsent.get().get(id)` still holds `{ title: "", renaming: true }`.
4. `preventDeparture()` and `protectBrowserUnload()` now block version switches, world departure, and reload (`"Send or clear unsent Talk drafts before leaving this world."`) even after closing the topic tab, until the writer reopens the topic and blurs its title again.

Reproduced directly against `createAppTalk` + `preventDeparture`: after `rename(id, "")` failed and `setStatus(id, "resolved")` succeeded, `unsent` remained `{ title: "", text: "", renaming: true }` and `preventDeparture` returned `"Send or clear unsent Talk drafts before leaving this world."`. Clearing `{ title: "", renaming: false }` in `setStatus` when transitioning out of `"open"` (or ignoring `renaming` for closed topics) avoids this trap.

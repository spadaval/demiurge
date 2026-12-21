---
schema: atelier.review
schema_version: 3
round: 3
commit: 2f8fcb9becbb024b87bb63fca75db7020c4d2636
reviewers:
- thread:delegated-task:command%3Amcp%3Ad39b8539-8112-4d5d-a7c3-26bbc93ea14f%3Adelegate-task%3Afec9f202-e049-4e63-a3a2-d2a34aa6aa20
model: null
verdict: approve
created_at: 2026-12-21T08:53:01.614Z
---

## Summary

Reviewed the round 2 follow-up (`d715c95cc009c77e2bb946e52b5a5521400b8279`) and audited the change across `app/src/app/talk.ts`, `app/src/app/topics.tsx`, `app/src/app/anchored-talk.tsx`, `app/src/app/work-guards.ts`, `app/src/app/pending-edits.ts`, `app/src/talk/scope.ts`, `app/src/talk/talk.ts`, `app/src/app/topics.app.test.tsx`, `DESIGN.md`, `PRODUCT.md`, and `docs/rebuild/talk-pages.md`.

Verified locally:
- `git diff --check master...2f8fcb9becbb024b87bb63fca75db7020c4d2636` and `atelier check` passed.
- `NODE_OPTIONS=--max-old-space-size=4096 bun run -- tsc --noEmit` and `bun run -- biome check` (400 files) passed in `app/`.
- `bun test src/app/topics.app.test.tsx src/app/anchored-talk.app.test.tsx src/app/topics.styles.test.ts src/app/work-guards.app.test.tsx src/talk/retry.test.ts src/app/sidebar.app.test.tsx src/app/panes.app.test.tsx` passed (337 tests, 2,833 assertions).

Carried finding `2-h3wi.3` is fixed:
- `rename()` tracks the active per-topic title save in `savingTitles`, and `setStatus()` holds `topicEdits` across the wait, status write, and reload (`open` + `refresh`), so the departure and unload guards cover the entire sequence with no gap.
- On `status !== "open"`, `setStatus()` awaits any in-flight title save on that topic, stops without overwriting the specific rename error if it failed, and re-checks for any newer in-flight rename, `draft?.renaming`, `draft?.text`, or edited next-turn request before closing.
- `editProblem()` tracks warnings owned by title/status edits and clears them on a successful rename or status change without dismissing an unrelated turn or request error that arrived meanwhile.
- `app/src/app/topics.app.test.tsx` covers both Resolve and Archive waiting on a held blur-triggered title write, rejected blank titles and storage errors, newer title edits during the wait, and clearing the warning on recovery and close.

Could not check: real Chromium rendered layout and touch interaction at 320/860/1400px, native browser `beforeunload` prompts, live LLM providers, or physical touch devices.

## Finding 1: Important: Closing a topic right after editing its title fails with a false error, and successful rename or close leaves the blocked-close error visible
Recommendation: fix now
Was: 2-h3wi.3
Response: fixed in d715c95cc009c77e2bb946e52b5a5521400b8279
Now: fixed

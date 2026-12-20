---
schema: atelier.review
schema_version: 3
round: 2
commit: eeadbdd9cffc1204c1dd8b85498fccb03601c3c8
reviewers:
- thread:delegated-task:command%3Amcp%3Ab439809a-7274-4712-ad9d-da53e2a457a5%3Adelegate-task%3A0392544f-725b-4e72-b890-6007137ea564
model: null
verdict: approve
created_at: 2026-12-20T02:08:48.301Z
---

## Summary

I reviewed the round 2 delta (`git diff 885772e..eeadbdd9cffc1204c1dd8b85498fccb03601c3c8`) and the full change (`git diff master...eeadbdd9cffc1204c1dd8b85498fccb03601c3c8`) across `app/src/app/wiki-tree.tsx`, `app/src/app/wiki-tree.app.test.tsx`, `app/src/app/rail.tsx`, `app/src/app/styles.css`, and `DESIGN.md`, alongside `app/src/app/bible.ts`, `app/src/app/drag.ts`, and `app/src/story/store.ts`.

I ran `bun run check` in `app/` (`tsc --noEmit`, `biome check` across 326 files, and `bun test` with 2,172 passing tests and 0 failures) and executed an additional happy-dom verification script against the rendered app covering:
- moving an article into a folded folder (unfolds destination and focuses the moved article),
- creating a folder inside a folded folder via the top toolbar (unfolds destination and focuses the new folder),
- unchanged article rename (restores focus immediately and does not steal focus on a subsequent unrelated bible write),
- changed folder rename (focuses the renamed row after refresh),
- deleting a nested folder and a top-level article (focuses the parent folder and `.wiki-toolbar button` respectively),
- cancelling a form opened from an empty folder (returns focus to the empty folder button).

I did not run a live Chromium or physical touch-device pass myself; visual and coarse-pointer CSS checks are from inspecting the rules and computed behavior.

Round 1's fix-now finding (`1-6cnb.1`) is cleanly fixed in `342befacbfc8752c0e24be09f716511b505fc224`, and both deferred findings from round 1 were addressed cleanly as well. No new issues found.

## Finding 1: Important: Submitting an unchanged rename drops focus and steals focus on the next unrelated bible write
Recommendation: fix now
Was: 1-6cnb.1
Response: fixed in 342befacbfc8752c0e24be09f716511b505fc224
Now: fixed

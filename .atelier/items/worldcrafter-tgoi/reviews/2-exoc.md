---
schema: atelier.review
schema_version: 3
round: 2
commit: 1dae657f9bc73de11dafc4bd656f41bdcf4b050a
reviewers:
- thread:delegated-task:command%3Amcp%3A674a57ca-84dd-4a9b-88d3-999d044a6555%3Adelegate-task%3Aa83147d0-0ce4-4395-baed-5b0590bb88c4
model: gpt-6.1-sol
verdict: approve
created_at: 2026-12-06T21:56:54.467968927Z
---

## Summary

The unlink regression is fixed. I found no new blocking problem in the revision and approve it.

This round checks the open finding and the changes from `eb9ba4e` to `1dae657`, including the ownership changes in `article.tsx` and `article-drafts.ts`, the two added app regressions and the updated Report. The earlier round's sizing and judgments on unchanged work stand.

`cd app && bun run check` passed: TypeScript, Biome and 2,022 tests, with no failures. This includes both new unlink regressions, the focused slow-storage first-save test, moving or leaving the sheet during the first save, and read-only recovery. The unlink tests check that later writing creates a new linked document, leaves the detached document unchanged and releases the old session.

I also ran two temporary app tests at `/tmp/demiurge-review-tgoi-round2.test.tsx`, outside the repository. Both pass. Relinking an article after its first save to another document hides the detached editor while the new session loads, then shows and edits the newly linked document without changing the old one. Unlinking while the first document's session is still loading shows a fresh draft; after both saves finish, each document holds its own writing, no unsaved work remains and the detached session is released.

`bun run build` passed. Against that rebuilt app, `bun run check:first-prose` passed at 1280px and 1440px: all 288 characters and the paragraph break reached both the editor and the one stored document. `bun run measure:layers` passed with 0 px prose movement in all three layouts; the slowest toggles were 16.1, 15.9 and 16.4 ms.

I did not repeat the earlier round's baseline reproduction on `6c0f69e`, the uncommitted synthetic-IME experiment or an OS input method. Their code and claims were not changed by this revision. The previously deferred reopening race remains tracked as `worldcrafter-m0mw`. No implementation files were changed during this review.

## Finding 1: Important: Reset the draft when an open article loses its document
Recommendation: fix now
Was: 1-y621.1
Response: fixed in 8e817ddfd1f9e6475fbc8243856cb80e798de4ca
Now: fixed

`WritableProse` now tracks the document link it is showing. It keeps the draft editor only when that link becomes the document created by the same draft; unlinking selects a fresh article draft, and another link selects that document's pending draft or loaded session. The session-id guard prevents a stale hold from displaying the detached document during a link change, and the editor key remounts Plate when the editor actually changes. Stored drafts wait by document id, so a later article draft cannot reuse the detached document's pending editor. The previous visibility hold is released when the shown draft changes.

The two committed regressions cover both cases from the finding and pass, including subsequent typing, the new link and stored prose, the unchanged detached document and release of its session. The additional delayed-load and relink checks above also pass. The initial handoff still retains the focused editor, as verified by the slow-storage test and the browser script.

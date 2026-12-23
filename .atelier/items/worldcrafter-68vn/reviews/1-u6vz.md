---
schema: atelier.review
schema_version: 3
round: 1
commit: 2941e97f76badc1b32930e164f6f4267e5273ffb
reviewers:
- thread:delegated-task:command%3Amcp%3A28bfa12b-340d-439e-ba80-39dae36492ba%3Adelegate-task%3Aa0ffb52c-2e6a-4e17-8914-887a83b5f140
- thread:delegated-task:command%3Amcp%3A28bfa12b-340d-439e-ba80-39dae36492ba%3Adelegate-task%3A26ce6232-58b5-4210-a359-e8616e704dc1
model: grok-4.6
verdict: approve
created_at: 2026-12-23T07:05:18.126Z
---

## Summary

- **Complexity:** medium. The stored tree is unchanged (an idea is still a node with no text). The new moving parts are the in-memory suggestions, the one list under the page, and how the outline treats an unwritten idea as not a fork.
- **Value:** high. The box mixed noting an idea with paying for a page, and Continue / Another way / Write it myself were three modes of one button. Sumeet asked for them to be separated on 2026-12-23.
- **Risk of merging it:** medium. It reaches every story tree. Failures show (toast, failed idea, Try again). A revert reads everything this writes. Suggestions are never stored.

The value is worth the rest. No `Shrink:` or `Reject:` finding.

Read `2941e97f` against `master`: `story-tree-next.tsx`, `story-trees.ts` (`addIdea`, `writeDraft`, `suggest`, `keep`, `regenerate`), `path.ts` (`isIdea`, `waysFrom`, `versionsOf`, `newestNode`), `outline.ts`, `request.ts` (`buildIdeasRequest`, `readIdeas`), `story-tree-page.tsx`, `story-tree-outline.tsx`, `story-tree-sent.tsx`, `chrome.ts`, `story-tree-trial.ts`, `DESIGN.md`, `PRODUCT.md`, `docs/rebuild/story-trees.md`, and the trial steps in `worldcrafter-n5hu/notes.md`. Confirmed `worldcrafter:<world>:tree-prompt` is no longer read, and Continue / Another way / Write it myself / the Instructions dialog are gone from the tree page.

Checked each Done-when line against that code and against `story-trees.app.test.tsx`, `path.test.ts`, `outline.test.ts`, and `request.test.ts`. Reproduced the ones that could fail in tests: Enter saves and keeps the field; Ctrl+Enter writes; a failed save puts the words back; Write fills the idea in place; Suggest uses the Brainstorm profile and stores nothing; Keep / Suggest others / leaving the page; no-model links to Settings (`section=ideas` and `section=writing`); versions of one idea vs two different ideas; guidance from Settings in the request and in What was sent.

Ran `cd app && bun test src/trees/path.test.ts src/trees/outline.test.ts src/trees/request.test.ts src/app/story-trees.app.test.tsx src/trees/isolation.app.test.tsx`: 76 pass.

Did not run `bun run check`, `bun run check:story-trees`, or the four-way Chrome process-group trial. This host is the T3 Code server; those need a full app build and headless Chrome. Read `chrome.ts`: on exit, SIGINT, SIGTERM and SIGHUP it SIGKILLs the process group and removes the 170 MB profile. How good the suggestions are is for Sumeet, as the report says.

## Finding 1: Useful: Write leaves the typed idea in the field until the node exists
Recommendation: defer
Dropped by dfb4ff46-665c-48b4-90b6-a58dcbe4805c: Fixed before the merge: Save and Keep do nothing while Write is storing an idea.

`addIdea` empties the field at once so a second Save cannot duplicate it, and puts the words back if the save fails. `writeDraft` keeps them until `addAndGo` succeeds, so that Without a model they stay (the test at "without a Writing model the words stay"). While `ask` is still saving the path and building the request, Save is still available on those same words. That Save creates a second node with the same idea; `waysFrom` then lists the pair as one way. `addIdea` already restores on failure, so Write can empty first and restore the same way.

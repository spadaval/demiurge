---
schema: atelier.review
schema_version: 3
round: 1
commit: e0295e664db7edd5abc311a48a903f6ac6a67c31
reviewers:
- thread:delegated-task:command%3Amcp%3A925ca4c1-eafc-4f2b-9bb9-72323e7c425e%3Adelegate-task%3A524b5603-bff6-4a80-83e0-fbff3ec9db81
model: grok-4.6
verdict: changes
created_at: 2026-12-21T11:00:39.716Z
---

## Summary

- Complexity: high. The mission adds a shared write-boundary contract for single Bookkeeping suggestions, an in-memory document-tool lifetime, request-record display fields, word-level comparison, and a new scene knowledge surface, across seven items.
- Value: high. The owner asked for this as Mission 4 of the 19 December authoring brief. Applying an older suggestion already overwrites a newer saved summary, and leaving a tab drops work under review.
- Risk of merging it: medium. The overwrite and tab-loss bugs are cheap to see once tests exist. Agreeing the plan as written still lets the first item expand Process's mutation list, or lets the shared-lifetime enabler ship a Write & revise-only store that Bookkeeping cannot use.

The value is worth the work once those two contracts are named on the items that start first. I would not shrink or reject the mission: the Outcome matches §5 of the authoring brief, kd6e is the right walking skeleton, and uiqt/bp3y can start in parallel.

Checked `git show e0295e664db7:.atelier/missions/worldcrafter-b62u/mission.md` and `decisions.md`, and the seven items at that commit. Against this tree I read `app/src/agent/proposal-plan.ts` (`PROPOSAL_MUTATIONS`, `planProposal`, `checkGuards`), `app/src/agent/proposals.ts` (`PROPOSAL_TOOLS`), `app/src/agent/bookkeeping.ts` (`prepareSuggestionCommand`, `mintFreshId`), `app/src/app/bookkeeping.tsx` (prose fingerprint only), `app/src/app/document-tools.tsx`, `app/src/app/writing-tools.tsx:427`, `app/src/app/article.tsx` and `pages.tsx` (toolbar mount), `app/src/context/builder.ts:433-441` (scene links stored as `pinned`), `app/src/app/generation.ts:397` (`pins: []`), `app/src/generate/context-viewer.tsx:290-305`, `app/src/context/requests.ts` (`REQUEST_RECORD_VERSION = 3`, `parseCard`), `app/src/story/learning.ts:301-326` (`viewpointGap`), `app/src/app/work-guards.ts`, `app/src/app/inspector.tsx` (`StartSceneProse`), `PRODUCT.md`, and `docs/shaping/demiurge-ia-authoring-rework.md` §5. The Why's observations hold in that code.

I did not run `bun run check` (a plan review changes no code). I did not repeat the planner's Chromium trials; the jumps, pin label and overwrite path are visible in source. I formed this assessment before opening `.atelier/missions/worldcrafter-b62u/reviews/1-eivb.md`. That file was still the empty round-1 template (no findings, no verdict), so it did not change this review.

## Finding 1: Important: Sharing the proposal planner as written cannot cover Bookkeeping without changing Process's tools

Recommendation: fix now

kd6e's first Done-when says to use the shared story proposal field, identity and effect checks for a scene summary, each article family, inferred facts and discrepancies. Bookkeeping's live commands are `updateScene`, `setArticleMetadata`, `addFact` and `addOpenQuestion` (`app/src/agent/bookkeeping.ts` `summaryCommandForSubject` and `prepareSuggestionCommand`).

`proposal-plan.ts` lines 16–17 still say bookkeeping needs its own review effects before it can join this contract. `PROPOSAL_MUTATIONS` includes `addFact` and `updateActor`, and omits `setArticleMetadata`, `updateScene` and `addOpenQuestion`. `proposalCommand` rejects those three. `PROPOSAL_TOOLS` is `STORY_TOOLS` filtered by that same list (`proposals.ts:74–76`), and Process offers `PROPOSAL_TOOLS` when `spec.offered` is absent (`proposals.ts:535–536`).

An implementer who "uses the shared planner" by adding the three mutations therefore offers scene-summary and discrepancy tools to Scratchpad Process. An implementer who only runs `planProposal` on today's allow-list cannot bind article or scene summaries, which is the overwrite the Why names (`prepareSuggestionCommand` checks that the target still exists, not that `summary` is unchanged, and `bookkeeping.tsx` only fingerprints prose).

Record the fork on kd6e (and in `decisions.md` §1): extend `proposalCommand` / `effects` / `checkGuards` for those three commands while keeping Process's offered list as it is on master; or build a single-command plan from the stored `StoryCommand` with those helpers and never pass the new names through `PROPOSAL_TOOLS`. Keep Apply on the ordinary story write, with the guard check inside that write, not only in React before `bible.edit`.

## Finding 2: Important: 6i2j can pass without a lifetime Bookkeeping can attach to

Recommendation: fix now

Mission Scope and `decisions.md` §2 say 6i2j carries writing previews and supplies the shared in-memory lifetime and departure guards, keyed by world, version and document. gs2x is blocked by 6i2j and kd6e, and its Goal is to retain pending Bookkeeping suggestions on that lifetime.

6i2j's Goal and Ready-for-review lines are Write & revise only: selected action, direction, Insert after passage, Keep as alternative, no second send. Nothing requires that another document tool can attach unfinished work to the same store, survive unmount, stay isolated across worlds, and not start a request on remount.

Today Write & revise drafts live in `writing-tools.tsx` component state ("Drafts stay here while this page is open") and Bookkeeping reviews live in `bookkeeping.tsx` `useState`. An implementer can lift only the writing map, tick every 6i2j box, and leave gs2x to invent a second lifetime with a second set of checkout and reload guards.

Add a Done-when on 6i2j that an unfinished Bookkeeping review, or an opaque pending document-tool payload, can attach to that same lifetime without sending on remount. gs2x can still own suggestion rows, stale refusal and evidence. Keep 6i2j's "no cross-reload persistence of unsent work".

## Finding 3: Important: At this point on a planned scene has no DocumentTools session

Recommendation: fix now

bp3y and mission success criterion 5 require a planned scene with no document. Planned scenes open the bible record (`inspector.tsx` `StartSceneProse`, `container-page.tsx` SceneItem) and have no `DocumentSession` until Start writing. `DocumentTools` returns null without a writable session (`document-tools.tsx:27–28`).

An implementer who hangs At this point on DocumentTools, Night Edition, or the prose sheet will ship a written-scene check and fail the planned-scene line. The item never says the control lives on the scene record (inspector and plan sheet) as well as on written prose, independent of a document session.

Name that home on bp3y. Keep it compact and on-demand; leave density to the owner.

## Finding 4: Useful: z2ab waits on tab persistence it does not need

Recommendation: defer

z2ab compares story proposals (already on master from ygt7), Bookkeeping summaries (kd6e) and Write & revise rewrites (6i2j). It is blocked only by gs2x. Word comparison can run on an in-session review; gs2x only keeps that review after a tab close.

Block z2ab on kd6e and 6i2j, or leave gs2x as an extra if comparison after return is part of the first delivery. This does not block agreeing the rest.

## Finding 5: Useful: gs2x and z2ab freeze checklists against unlanded shapes

Recommendation: defer

The planner role leaves later items that build on unlanded work with Goal and what they owe the Outcome, and lets the lead write the detailed checklist once kd6e and 6i2j exist. gs2x and z2ab already list remount, opt-in review, compared bytes and Process-set preservation against a lifetime and plan shape that are not on master.

Keep the Goals. After kd6e and 6i2j land, the lead should rewrite those Ready-for-review lines against the code, so implementers are not scored on a guessed API.

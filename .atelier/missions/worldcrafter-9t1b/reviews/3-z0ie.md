---
schema: atelier.review
schema_version: 3
round: 3
commit: 670379354fa7fe234be2b76a023b151ca03a110d
reviewers:
- thread:delegated-task:command%3Amcp%3A40866210-54b1-4b01-8435-57570b77d9c4%3Adelegate-task%3A532e6246-8f57-4fa2-b13f-d8570098109e
model: null
verdict: changes
created_at: 2026-12-25T02:50:32.705Z
---

## Summary

- **Complexity:** medium. The amendment splits per-message subjects into their own item (`worldcrafter-9gxz`), replaces the Trash-stops-conversation rule (decision 8), writes `worldcrafter-2tw1`'s Ready-for-review checklist, and collects four deferred tool findings into `worldcrafter-00g1`.
- **Value:** high. Isolating the mixed-build talk-record shape in `worldcrafter-9gxz` keeps the `pi-durable` walking skeleton focused, and replacing the Trash-blocking rule unblocks multi-step editing conversations like removing a character and updating their scenes.
- **Risk of merging it:** medium. This merges a plan amendment, not code, but two gaps in the amended contracts can send `worldcrafter-2tw1` and `worldcrafter-9gxz` down paths that either still block conversations on Trash or stall sync on today's build.

The split into `worldcrafter-9gxz`, `worldcrafter-00g1`, and the rest of `worldcrafter-2tw1`'s checklist are sound and consistent with the agreed plan and codebase. The verdict is `changes` for two fix-now findings in the amended parts: an unspecified Trash-subject edge case (and missing check of the Trash notice) in decision 8 / `worldcrafter-2tw1`, and an uncovered `Topic.pending` validation seam (plus post-`2tw1` baseline drift) in `architecture.md` / `worldcrafter-9gxz`.

What I checked on `backlog/coauthor-2tw1` (`c84bbb1a..67037935`):

- `.atelier/missions/worldcrafter-9t1b/` (`mission.md`, `decisions.md`, `architecture.md`, `notes.md`, and round-2 review `2-jrqt.md`).
- Changed and new items: `worldcrafter-2tw1`, `worldcrafter-9gxz`, `worldcrafter-f31n`, `worldcrafter-00g1`, and the deferred findings in `worldcrafter-ref9/reviews/1-8qak.md` and `worldcrafter-saek/reviews/1-47ds.md`.
- Live codebase at `c84bbb1a`: `app/src/storage/discussion-version.ts`, `app/src/storage/world-file.ts`, `app/src/storage/change-log.ts`, `app/src/sync/client.ts`, `app/src/sync/bodies.ts`, `app/src/sync/combine/talk.ts`, `app/src/sync/combine/loads.ts`, `app/src/talk/records.ts`, `app/src/talk/scope.ts`, `app/src/talk/talk.ts`, `app/src/agent/scope.ts`, `app/src/agent/context.ts`, `app/src/agent/records.ts`, `app/src/story/trash.ts`, `app/src/app/topics.tsx`, `app/package.json`, and `docs/rebuild/talk-pages.md` / `sync.md`.

What I could not check: runtime behavior of `pi-durable` 1.11.0 (not yet installed in `app/package.json`).

## Finding 1: Important: Decision 8 does not cover a conversation whose own subject is in Trash, and `worldcrafter-2tw1` skips checking the Trash notice

Recommendation: fix now

Decision 8 (`decisions.md`) and `worldcrafter-2tw1` Ready for review bullet 6 say: "Moving something to Trash, by the co-author or by the writer, no longer ends or blocks a conversation (decision 8)." Two gaps remain in that contract:

1. **A conversation's own subject in Trash still fails context assembly.** Today, `endsTurnAfterEdit` and `toolSources`/`packet.sources` are not the only checks that block on Trash. Both `safeContext` (`app/src/talk/talk.ts:940, 950-964`) and `buildContextPacket` (`app/src/agent/context.ts:119-120`, via `scopeProblem(activeStory(story), scope)`) return `invalid_scope` whenever the topic's own subject (a scene, record, chapter, or a passage's scene) is in Trash. In the very scenario decision 8 motivates — a writer on Mara's page (today's record talk page, or a pinned Discuss conversation under `worldcrafter-f31n`) asking the co-author to "remove Mara and fix her scenes", or moving a scene to Trash and sending a follow-up message in that conversation — removing `endsTurnAfterEdit` and `toolSources` still leaves the next message (or retry) blocked by `buildContextPacket`. Decide and state in decision 8 what happens when a conversation's own subject (or quoted passage's scene) is in Trash: e.g., fall back to a short context note saying the subject is in Trash so the conversation can continue (and still mention it in the next message), or explicitly narrow decision 8 if a pinned conversation on a trashed subject stays blocked until restored.
2. **The next-message Trash notice has no Ready-for-review check.** Decision 8 commits to: "The next message says what has gone to Trash since the last one, so the co-author doesn't go on as if it were there." Bullet 6 of `worldcrafter-2tw1` only asks for a test that removes a person and updates their scenes in one turn, which does not prove that a subsequent message actually reports items moved to Trash since the previous turn (in particular when the writer moves something to Trash between turns).

Update decision 8 to state the rule for a trashed conversation subject/passage, and update `worldcrafter-2tw1`'s Ready-for-review bullet 6 to test both the in-turn removal and a follow-up message after the writer moves something to Trash.

## Finding 2: Important: `architecture.md` and `worldcrafter-9gxz` miss `Topic.pending`'s scope check on today's build, and `9gxz` tests post-`2tw1` `master`

Recommendation: fix now

`worldcrafter-9gxz` is split out specifically to settle the per-message subject shape against today's build (`c84bbb1a`), pointing to `architecture.md` ("Conversations and sync") for what today's build lets through. Checking today's build shows two gaps in that contract and its proof:

1. **`Topic.pending.context.packet.scope` is strictly validated on every pull.** In `app/src/storage/discussion-version.ts:50-56` (called by `checkStoredRecord` in `app/src/sync/client.ts:237`) and `app/src/talk/records.ts:331-333` (`readTopic`, called during combining in `app/src/sync/combine/loads.ts:78`), today's build checks `data.pending.context.packet.scope` whenever `topic.pending` is present:
   - `agentScopeProblem(scope, topic.version)` rejects `chapter` and `scratchpad` on any `version: 1` topic.
   - `scratchpadScopeMismatch(topic.scope, pending.context.packet.scope)` rejects a `scratchpad` pending scope on *any* non-`scratchpad` topic (even `version: 2`).
   Decision 4 requires a following conversation (a `world` topic) to send messages about chapters and the Scratchpad ("The Scratchpad's text goes to the model only in a message whose box shows the Scratchpad when it is sent"). If `worldcrafter-2tw1` keeps `Topic.pending` and `worldcrafter-9gxz` puts the message's subject in `Topic.pending.context.packet.scope`, syncing while a chapter or Scratchpad turn is in-flight or stopped (`Stop` / `model_error`) will fail today's build with `invalid_record` ("invalid pending context scope") and halt sync. `architecture.md` should call out this `Topic.pending` seam (either `Topic.pending` is not written with a differing `context.packet.scope` — e.g. dropped once `pi-durable` owns pending turn recovery, or kept out of `Topic.pending` — so `discussionVersionProblem` never trips).
2. **`worldcrafter-9gxz` bullet 5 checks "`master` as it was before this item", not today's build, and does not cover `chapter`/`scratchpad` subjects.** Because `worldcrafter-9gxz` is `blocked_by: worldcrafter-2tw1`, `master` immediately before `9gxz` will already include `worldcrafter-2tw1`. If `2tw1` changes `discussion-version.ts` or `talk/records.ts`, testing only against post-`2tw1` `master` would miss a break against today's pre-`2tw1` build (required by Criterion 6 and `architecture.md`). Pin bullet 5 to today's pre-`2tw1` build (`c84bbb1a`, or both pre-`2tw1` and pre-`9gxz` `master`), and include `chapter` and `scratchpad` message subjects on a `world` topic (including an unfinished/pending turn if `Topic.pending` is still written) in the mixed-build sync check.

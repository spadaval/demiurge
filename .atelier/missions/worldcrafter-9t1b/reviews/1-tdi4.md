---
schema: atelier.review
schema_version: 3
round: 1
commit: ee9c7eb6067d74a3d4d33cb2c3c18d5697c7a50e
reviewers:
- thread:delegated-task:command%3Amcp%3A402ff25c-d40a-4d59-adb5-fd808f953926%3Adelegate-task%3A9096a5d4-5c07-46fd-acb0-14a3041d5e04
model: claude-fable-5-2
verdict: changes
created_at: 2026-12-24T19:45:08.495Z
---

## Summary

The plan is sound in direction and order, and one part of it is out of date: what it says about syncing conversations was written before worldcrafter-qzzq merged, and the rules that merge set are the hardest constraint on worldcrafter-2tw1. That is the one finding to fix before the plan is agreed. The other three can wait for the lead.

I read `mission.md`, `decisions.md`, `architecture.md`, `tools-draft.txt` and the six items at `ee9c7eb6`, and checked the plan's facts against master `0afd5f56`. I did not read the other round-1 review, `1-4ute.md`, before or after writing this.

What holds:

- There are three agent loops and no fourth: `runner.ts`, `proposals.ts` and `bookkeeping.ts` are the only code that runs a model with tools. The story CLI (`app/scripts/story.ts`) does not import `STORY_TOOLS`, so replacing the tools does not touch it.
- `pi-agent-core` and `pi-ai` are at 1.10.0 in `app/package.json`, and `pi-durable` 1.11.0 is the published latest.
- The rules the plan retires are where it says: "The prose never moves" in `DESIGN.md` line 221 and the `still` check in `app/scripts/shots.ts`, and the one-subject rule in `app/src/talk/talk.ts`.
- The order follows the dependencies, and the three items that share `shell.tsx`, `services.ts` and `shots.ts` run one after another.
- Leaving the Ready for review lists of the four later items to the lead is what the planner's guide asks for. worldcrafter-ref9, which starts first, has a checkable list.
- Authority matches what Sumeet decided on 2026-12-24 about approval and the two screens.

What I could not check: the draft on `draft/six-tools` and its token counts, the `pi-durable` trial in Chrome, and the 132 ms trial of a rebuilt moment. None of them is in the reviewed commit.

**Complexity: high.** It replaces the agent's tools, its runtime and where its conversations are stored, deletes two loops, and rebuilds three surfaces.

**Value: high.** Sumeet asked for it after using the app, every part is on a path he uses daily, and the Outcome needs all six items.

**Risk of merging it: medium.** Each item deploys to the live site, where a synced world now exists. A broken sidebar shows and reverts easily. The conversation format is the exception, because other devices and the server hold it too (Finding 1).

The value is worth the cost, and I found nothing to shrink.

## Finding 1: Important: The plan treats session sync as unbuilt, and it landed with rules worldcrafter-2tw1 must keep

Recommendation: fix now

Decision 3 and the Goal of worldcrafter-2tw1 say worldcrafter-qzzq "is building" sync for sessions, and leave the shape to be agreed with that mission's lead. worldcrafter-qzzq merged at `781321ae` on 2026-12-24 at 13:56. The plan was read at `c837dae0`, 32 minutes earlier, and its branch does not hold the merge. `architecture.md` does not mention `app/src/sync/` at all.

What is on master now, and what it means for the plan:

- **A session never leaves the device that wrote it** (`docs/rebuild/sync.md`, "Requests and sessions"; `docs/rebuild/talk-pages.md` line 104). Sessions are agent records, sent as bodies to the R2 bucket and fetched read-only when opened. Topics and messages are talk records, and sync through the log. A reply on another device starts a new session from the topic's messages, without the tool results. So if `pi-durable`'s store becomes the conversation, a conversation begun on the desktop cannot be gone on with on the Fold. The Outcome names those two devices, and its conversation "follows the writer". The plan has to say which it means.
- **Conversations cannot go into ordinary world records.** `sync.md` measures a heavy year of sessions at 422 MB against 4 MB for the whole world, which is why they are in the bucket. Decision 3's "kept in the world's records" reads as if they could.
- **Compaction meets the combining rule.** `app/src/sync/combine/talk.ts` keeps both devices' messages because "a message is said once and is never edited". Criterion 5 needs what the writer sees to stay whole after compaction, so the messages shown have to stay in talk records and the compacted copy somewhere else. A change to that rule needs the trial sweeps `AGENTS.md` names.
- **The format is fenced in four places.** Topic and session versions, world JSON v6, IndexedDB v9 and the Worker's own validation all check scopes (`talk-pages.md` line 98). A conversation with a subject for each message (decision 4) changes all four, and every syncing device needs the new build before it syncs.
- **Criterion 6 has no check.** "Sync as mission worldcrafter-ezlm has them sync" pointed at a design not yet written. A backup, by `sync.md`, holds only the sessions of the device that made it, which the criterion's "travel in a backup with history" should say.

What to change: Bring the branch up to master. Rewrite decision 3 and the Goal of worldcrafter-2tw1 from what `sync.md` and `talk-pages.md` now say. Add to `architecture.md` the two stores, the device rule, `combine/talk.ts` and the four version fences as known hard parts. Make criterion 6 name its check, for example `bun run check:sync` with a conversation started on one profile and read, then replied to, on the other. Say in the Outcome or under "Not proven" whether a conversation can be gone on with on the other device, or starts a new session there as it does today.

## Finding 2: Useful: worldcrafter-f31n waits on Sumeet twice, and the plan schedules neither

Recommendation: defer

Decision 6 says the Fold's inner viewport "has to be measured on the phone" before the layout is settled. Only Sumeet has the phone. Authority lists what to ask him and does not list this, and the item is not marked as waiting on him.

The sidebar is also the mission's largest question of taste, and "whether it looks right" is his to judge at the end. worldcrafter-qltf, worldcrafter-kdz0 and worldcrafter-swgq all build on its frame before he is asked. The planner's guide asks for a rough spike with the human when an interface is unclear until seen.

What to change: Ask Sumeet for the measurement now, by having him open a page on the live site that prints `window.innerWidth` and `innerHeight`, and record the figure in decision 6. Have the lead show him the sidebar on both screens when worldcrafter-f31n lands, before the next three items start.

## Finding 3: Useful: Criterion 7 has parts no item names

Recommendation: defer

worldcrafter-qltf "owes" criterion 7, and removes Process's staged review and the bookkeeping review's question. Two other parts sit elsewhere:

- `runner.ts` has a third approval step: `approveMutations` stops a discussion's turn before any edit (line 927). It is off by default, and no item says it goes.
- The test that takes back a turn of many records after later writing belongs with the Undo that worldcrafter-f31n builds, or with the single history change that worldcrafter-ref9 makes.

What to change: When the lead writes the later lists, put the removal of `approveMutations` in worldcrafter-2tw1, which replaces the runner, and the Undo test in worldcrafter-f31n.

## Finding 4: Useful: The plan points at code that is only on a local branch

Recommendation: defer

`tools-draft.txt` sends the reader to `app/src/story/write-schema.ts` "for the shape". That file is not at the reviewed commit or on master. Decision 1 gives figures from `draft/six-tools` (5,700 tokens, the changes to the draft), and worldcrafter-ref9 does not say whether it reworks that branch or writes fresh. Whoever starts worldcrafter-ref9 from the record alone will not know the draft exists, and nobody has reviewed it.

`AGENTS.md` also describes `bun run shots` as failing "if something opening moves the prose". The Scope of worldcrafter-f31n names `DESIGN.md` and `talk-pages.md` for that rule's removal, and not `AGENTS.md`.

What to change: Say in worldcrafter-ref9 that the draft is on `draft/six-tools`, what it showed, and whether the item starts from its code. Its review covers all of that code either way. Add `AGENTS.md` to the files worldcrafter-f31n updates.

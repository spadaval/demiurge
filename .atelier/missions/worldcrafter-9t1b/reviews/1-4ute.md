---
schema: atelier.review
schema_version: 3
round: 1
commit: e1c48c9342a0ee4cb51dfc77465338c6ac6e7671
reviewers:
- thread:delegated-task:command%3Amcp%3A402ff25c-d40a-4d59-adb5-fd808f953926%3Adelegate-task%3Afaf85429-820d-4adc-aa29-2ecdcfedae67
model: claude-fable-5-2
verdict: changes
created_at: 2026-12-24T19:45:07.173Z
---

## Summary

- **Complexity:** high. The mission replaces three agent loops with one on a new experimental runtime, changes how conversations are stored (which already sync on the live site), and rebuilds four surfaces: the sidebar, Process, history and the version selector.
- **Value:** high. Sumeet asked for it on 2026-12-24 after using the app, and each part answers something he said that morning. Discussions, Process and Versions are paths in current use.
- **Risk of merging it:** medium. This merge adds only a plan. The work it starts deletes shipped features and changes a synced format, but each item lands on `master` separately and can be reverted, and Authority already keeps deleting saved conversations or history for Sumeet.

The value is worth the cost, and the order is right: tools first on the agent that exists, then a walking skeleton that looks like today's Discussions, then the pages. Leaving the later items' checklists to the lead is what the planner guide asks for. No `Shrink:` or `Reject:` finding. The verdict is `changes` for two things: the plan treats session sync as unbuilt when it is live, and Sumeet first judges the new interface after everything is built on it.

What I read: `mission.md`, `decisions.md`, `architecture.md`, `tools-draft.txt` and the six items at `e1c48c93`. I checked the plan's claims against master `0afd5f56`:

- `app/src/story/tools.ts`, `app/src/agent/` (`runner.ts`, `bookkeeping.ts`, `profiles.ts`, `prose-tools.ts`) and `app/src/talk/talk.ts` match what `architecture.md` says of them. The rule that ends a turn after the agent moves something to Trash is real (`talk.ts`, near line 940).
- `@earendil-works/pi-durable` exists on npm at 1.11.0 and depends on `pi-ai` 1.11.0. The app has `pi-ai` and `pi-agent-core` at 1.10.0, as the plan says, so worldcrafter-2tw1 includes that bump.
- `docs/rebuild/sync.md` ("Requests and sessions"), `docs/rebuild/history.md`, `docs/rebuild/talk-pages.md`, `docs/rebuild/story-agent.md`, `PRODUCT.md` and `DESIGN.md`, for what the mission overturns.
- `atelier show worldcrafter-ezlm`, and the open items worldcrafter-8agg, worldcrafter-9vtb, worldcrafter-76it and worldcrafter-7o4n, for overlap.

What I did not check: the token counts in decision 1, the `pi-durable` trial in decision 2 and the 132 ms trial in `architecture.md`. I did not read the `draft/six-tools` branch or run `bun run check`. This is a review of the plan.

I did not open the other round-1 reviewer's file, before or after this verdict.

## Finding 1: Important: The plan treats session sync as still being built, but it is live
Recommendation: fix now

Decision 3 and worldcrafter-2tw1 say worldcrafter-qzzq "is building sync for today's sessions", so the shape of a conversation can be agreed with that mission's lead before it is built. worldcrafter-qzzq merged at `781321ae` on 2026-12-24, half an hour after the `c837dae0` that `architecture.md` was read at. worldcrafter-p3ud ("Carry on a discussion on a device that didn't start it") is merged too. Sessions now sync on the live site, in a format the Worker and an R2 bucket hold.

That changes what worldcrafter-2tw1 has to do, and criterion 6 ("sync as mission worldcrafter-ezlm has them sync") does not cover it. `docs/rebuild/sync.md` fixes three things the new storage meets head on:

1. A session is one body, sent again whole each time it gains a step, and "each step holds the whole conversation so far". The cost figures there assume 4 discussions of 5 questions a day. A conversation that follows the writer for weeks and runs several times past the model's window (criterion 5) is a different size, and it would be uploaded again on every step.
2. Only the device that wrote a session can go on with it. A reply elsewhere starts a new session. `pi-durable`'s resume and compaction have to fit that rule or replace it.
3. Bodies written by today's build are already on the server, and a device on the old build can be syncing with one on the new. Criterion 6 says discussions from before can be read and carried on, but not that this holds for ones fetched from another device.

Correct decision 3 and worldcrafter-2tw1 to say sync of sessions is live. Then have worldcrafter-2tw1 owe these: old sessions from another device still open; two devices on different builds do not damage each other's conversations; and `bun run measure:requests` is run again for a long conversation, with the figures in `docs/rebuild/sync.md` updated. If the new shape needs a Worker or migration change, say so in the item, because a migration has to be applied before `master` is pushed.

## Finding 2: Important: Sumeet first judges the new interface after everything has been built on it
Recommendation: fix now

The mission's hardest question is taste: whether the sidebar is good to work with and looks designed on two screens. "For Sumeet to judge" puts that at the close. By then worldcrafter-qltf has deleted the staged review and both old loops, and worldcrafter-kdz0 and worldcrafter-swgq have been built in the sidebar's frame. If he dislikes the sidebar, four items are reworked. Nothing in the plan makes anyone wait for him between worldcrafter-f31n and what follows it: the items are blocked only by each other.

The planner guide asks for a spike, or a small mission, where the goal is unclear until seen. There is no `design.md` and no spike for the sidebar, and worldcrafter-f31n's checklist is written later by the lead. Sumeet's direction ("lean into" an assistant sidebar) settles the kind of interface, not this one.

Add one of these to Scope:

- A stop after worldcrafter-f31n lands. Sumeet uses the sidebar on the 4K window and the Fold, and says to go on, before worldcrafter-qltf deletes anything and before worldcrafter-kdz0 starts. This costs nothing to build.
- A rough sidebar on a `spike/` branch now, while worldcrafter-ref9 and worldcrafter-2tw1 are built. It can sit on today's Discussions agent, since worldcrafter-2tw1 keeps their look. He sees the layout days earlier, and the Fold gets measured as decision 6 needs.

The first is enough to approve. The second is better if the back-end items take long.

## Finding 3: Useful: worldcrafter-ref9 has no bar for "too hard", and does not name the models
Recommendation: defer

worldcrafter-ref9 is the one item with a full checklist, and it starts first. Its model line says "Real models that Sumeet uses" and "If one large `write` proves too hard for them, it is split by kind of record." Neither can be checked as written. A reviewer cannot tell which models count, or what result means the fallback in decision 1 is taken.

Name the models (the ones bound to the Agent role in Sumeet's settings, or the ones he gives credentials for), and give a bar: for example, the fallback is taken if any of them fails to finish a page within a set number of rounds, or has more than a set share of `write` calls refused after the tools were revised once.

## Finding 4: Useful: The plan does not say whether the co-author ever acts unasked
Recommendation: defer

Check scene has an opt-in "Auto on idle", with three runs and a 60-second cooldown (`app/src/app/bookkeeping.tsx`). Today that is harmless, because the review only stages suggestions in memory. worldcrafter-qltf turns the bookkeeping review into a message to the co-author whose result lands in the world. Kept as it is, Auto on idle would have the co-author open conversations and change records while the writer types, without being asked.

That may be what Sumeet wants: on 2026-12-23 he had bookkeeping data "applied directly" in worldcrafter-8agg. It is still a product decision that nobody has made for this mission. Put one line in worldcrafter-qltf's Goal: Auto on idle goes, or it stays and the item says how the writer sees what it did. The same line can say where discussions a model raised, and their count in the sidebar, live once Discussions is no longer a tab.

## Finding 5: Useful: worldcrafter-qltf can run beside worldcrafter-kdz0 and touches a file the plan calls shared
Recommendation: defer

`architecture.md` lists `app/src/app/services.ts` as shared by worldcrafter-f31n, worldcrafter-kdz0 and worldcrafter-swgq, which run in turn. worldcrafter-qltf is blocked only by worldcrafter-f31n, so it can run beside worldcrafter-kdz0. It deletes the proposal and bookkeeping wiring, and `services.ts` imports both. It will also touch `shell.tsx` if the review notices on World home go.

Add worldcrafter-qltf to the "Shared files" list, and either order it against worldcrafter-kdz0 or say that whichever lands second merges `master` first and has the merge reviewed.

## Finding 6: Useful: Several documents the mission overturns are in no item's scope
Recommendation: defer

worldcrafter-f31n's scope names `DESIGN.md` and `docs/rebuild/talk-pages.md`, and worldcrafter-ref9 names `docs/rebuild/story-agent.md`. These also describe what the mission removes or changes, and no item owns them:

- `PRODUCT.md`: "Discussions", "Reviewing what Process proposes", "Return to Check scene", "Versions", and "ordinary discussion tools and approval policy are unchanged".
- `docs/rebuild/history.md` and `docs/rebuild/sync.md`, for where history is shown and how conversations are kept.
- `AGENTS.md`: `bun run shots` is described as failing "if something opening moves the prose", which worldcrafter-f31n removes.

Give each item the documents for what it changes, in its scope or in the checklist the lead writes.

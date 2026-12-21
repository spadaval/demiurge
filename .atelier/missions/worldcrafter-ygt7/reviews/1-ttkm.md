---
schema: atelier.review
schema_version: 3
round: 1
commit: 9d62e9a1d2cc4f8e89d31243a4544c81c4e0d82b
reviewers:
- thread:delegated-task:command%3Amcp%3A96c5363e-8811-4f2e-bb8f-dd610e68bb7a%3Adelegate-task%3A495bb703-c486-4737-a8d0-d334e63e9db0
model: grok-4.6
verdict: changes
created_at: 2026-12-21T03:26:45.995Z
---

## Summary

I read `mission.md`, `decisions.md`, and the nine items assigned at 9d62e9a (`a8dl`, `70wn`, `t6ke`, `t0jq`, `cpz8`, `221a`, `598n`, `6fs0`, `owhi`) against the owner brief at `docs/shaping/demiurge-ia-authoring-rework.md` (Mission 3). I checked those claims against the tree on this branch: `app/src/agent/runner.ts` (`exclusive`, tool loop, `approveMutations`), `app/src/agent/records.ts` (`AGENT_RECORD_VERSION`, `readSession`, `listSessions`, `saveSession`), `app/src/agent/context.ts` (world/scene/record packets; no article prose, no chapter or Scratchpad scopes), `app/src/story/store.ts` (`saveNow` companion writes; `executeStoryCommand` has none), `app/src/story/tools.ts` (`executeStoryToolCall`), `app/src/story/commands.ts` (`addMembership` requires both actors), `app/src/talk/talk.ts` (`take` stores the message then `agent.send`), `app/src/talk/records.ts` and `app/src/talk/scope.ts` (world/scene/passage/record only), `app/src/talk/inbox.ts`, `app/src/app/history-control.tsx` `preventSwitch`, `app/src/app/services.ts` departure guard, `app/src/app/talk.ts` in-memory drafts, `app/src/app/topics.tsx` / `rail.tsx` World Talk and Continuity, `PRODUCT.md:56` (Process still future work), `DESIGN.md:391` (no Process or discussion controls on the Scratchpad), `docs/rebuild/story-agent.md:41`.

The Why holds. The two-write mutation gap, per-instance runner lock, Talk send-after-commit duplication, required title, missing article prose, and `preventSwitch` lagging the departure guard are all present. The Outcome matches shaping Mission 3. Enablers then a seeded review (`t0jq`) then Process (`cpz8`), with Discussions on a parallel track, is the right split. Ordinary Talk mutations stay direct until the owner says otherwise; Scratchpad Process always goes through review. That reservation is correct.

- **Complexity:** high. New pending-proposal persistence in agent records, a Process payload boundary, new Talk scopes, and runner atomicity, split across runner, store, Talk, Scratchpad, and the rail.
- **Value:** high. This is the owner’s 19 December capture-and-discuss path, plus interruption bugs on the current writing loop.
- **Risk of merging it:** medium. Failures show in review and Talk and revert through Git and Trash, but a pending set that an older tab can resume, or a version switch under an unguarded review, writes the wrong bible.

The Outcome is worth building. Two holes in the item contracts would let the mission ship Process and still replay a pending set on an old build, or accept one after a version switch.

I did not read `.atelier/missions/worldcrafter-ygt7/reviews/1-a44f.md` before this verdict. I did not run `bun run check` (a plan review changes no code).

## Finding 1: Important: t6ke can bump agent-record version or leave pending tools resumable, and either breaks a Success-criteria line
Recommendation: fix now

The second Success-criteria line, and `t6ke`’s third Done-when, require both: old fixtures stay readable, and older readers must not silently run pending calls.

Today `AGENT_RECORD_VERSION` is `1` (`records.ts:37`). `readSession` / `readStep` refuse any other version (`records.ts:225-226`, `264`). `listSessions` only loads `kind === "session"` (`records.ts:323-325`). The runner still executes unanswered mutation tools on resume (`runner.ts:717-761` → `executeStoryToolCall`). World-file import already accepts any agent `kind` string (`world-file.ts:409-417`).

`decisions.md` §2 says “version any incompatible representation so earlier code cannot run a proposal as an unanswered tool” and “Keep earlier files and checkpoints readable.” It does not choose a representation. Two implementations both look like they meet the wording and each fail one of the two promises:

- Bump `AGENT_RECORD_VERSION` on sessions or steps. Every existing Talk log becomes `invalid_agent_record`. A cached tab or a phone that has not reloaded cannot open current discussions. That fails “keep old fixtures readable.”
- Store the pending set as unanswered mutation calls on a version-1 session. An older build resumes it and applies the story. That is the a8dl failure again, and fails “older readers must not silently run pending calls.”

The case is a world with a pending Process set opened in an app from before this mission, or a new app opening today’s Talk sessions. That is normal use after an item lands.

Record the representation in `decisions.md` and in `t6ke` before that item starts:

- Existing session and step records stay version 1 and keep loading.
- A pending proposal is a distinct inert `agentRecords` kind (or a `next` value old readers already treat as invalid and stop on), never unanswered mutation tools on a v1 session.
- Ordinary `resume` / replay / import ignore that kind until a current reader validates it.

Mechanism details stay with `t6ke`; the two invariants cannot be left as a version-vs-kind choice.

## Finding 2: Important: t0jq is blocked by 70wn for Versions-during-acceptance, but 70wn never sees a pending proposal
Recommendation: fix now

`t0jq`’s second Done-when requires “switching worlds and Versions during acceptance.” It is blocked by `70wn`. `70wn`’s Goal and Done-when close today’s `preventSwitch` holes: generation, page fields, unsent Talk, pending discussion requests, generation before streaming. They do not mention a pending story proposal.

That lag is real. `preventSwitch` (`history-control.tsx:27-40`) checks `generating`, manuscript creation, `pendingPageFields`, title drafts, and unsent composer text. The world-departure guard (`services.ts:137-165`) also blocks `bible.edits.pending()`, `talk.hasPendingEdits()`, and edited next-turn requests. Neither list includes a staged proposal. After `70wn` lands as written, Versions can still check out under an open review, and Accept then runs `t6ke` against a different story.

That is a wrong result on the path `t0jq` exists to cover. Writers use Versions as a workspace control (`PRODUCT.md:62`).

Pick one and write it on the items:

- Extend `70wn` so Versions and world departure refuse checkout while a pending proposal exists, and allow it after accept, decline, or discard; or
- Drop `70wn` from `t0jq`’s `blocked_by` and put that guard in `t0jq` (and in `t6ke` if the record must exist before UI).

`70wn` can still land as the enabler for today’s missed request and bible edits. It cannot stand in for proposal checkout safety it does not name.

## Finding 3: Important: a8dl and t6ke share the runner tool loop with no discriminator for execute vs stage
Recommendation: fix now

After this mission, Process must collect linked commands, leave the live story untouched, and apply once on accept (`decisions.md` §2–3, `t6ke`, `cpz8`). Ordinary Talk still runs mutation tools immediately (`approveMutations` defaults to false, `runner.ts:382`; the owner reserved routing those through review).

The runner today has one path: each unanswered call hits `executeStoryToolCall` on the live adapter, which saves the bible, then `save()` writes the session (`runner.ts:746-762`, `tools.ts:1474-1496`). `a8dl` makes that live path one batch. `t6ke` is blocked by `a8dl` and owns “agent integration,” but neither item nor `decisions.md` says how a Process session is marked so that loop stages against a private copy instead of committing.

Order is `a8dl` then `t6ke`, so Process does not exist in between. The hole is the contract `a8dl` leaves behind: if `a8dl` treats every mutation tool as a live story write, `t6ke` has to unwind that loop. If Process reuses a normal `plan` session, a resumed Process run after `a8dl` and before `t6ke`’s discriminator lands is live mutation again.

Name in `decisions.md` and on `a8dl` / `t6ke`:

- Ordinary Talk and CLI sessions execute mutations (the `a8dl` batch).
- A Process / proposal session is identified by a stored flag the runner already persists (role, scope, or session field). Its tools validate and record commands against a private copy and write only the inert proposal record.
- `a8dl` does not execute tools for that flag; `t6ke` is the first writer that sets it.

Without the flag, the Success-criteria line “Verify no story change before acceptance” depends on `t6ke` inventing a seam `a8dl` may have closed.

## Finding 4: Useful: 6fs0 waits on Process for article prose and chapter scopes that do not need it
Recommendation: defer

The Why and the fifth Success-criteria line require article Talk to send linked prose, and chapter and Scratchpad subjects. `6fs0` is blocked by `598n` and `cpz8`. Article prose, chapter order, World/scene/passage scopes, and old links do not use the Process packet. Only “Reuse the reviewed payload boundaries of Process” for an explicit Scratchpad excerpt does.

`buildContextPacket` for a record is `showQuery` plus touches (`context.ts:253-269`). That is the omitted article prose in the baseline. It can land after `598n` without `cpz8`. Blocking the whole item on Process keeps that named bug behind the longest path.

Keep the item, and either drop `cpz8` from `blocked_by` with Scratchpad-excerpt Done-when lines waiting on `cpz8`, or split the excerpt work so article/chapter scopes can start with `598n`.

## Finding 5: Useful: 221a does not need a8dl, so Discussions wait on runner batching for a Talk-layer retry bug
Recommendation: defer

`221a` is the stored-then-failed send that `take` still does (`talk.ts:641-667`): commit the human message, then `agent.send`. Retrying `send` stores another copy. That is independent of story-log batching. `a8dl` is the two-write mutation gap and the per-instance `running` set (`runner.ts:335-348`).

`598n` and then `owhi` / `6fs0` wait on `221a`, which waits on `a8dl`. Discussions cannot start until runner atomicity lands. If the adapter-level session lock is the only shared piece, say that on `221a` and leave the duplication fix unblocked. Otherwise drop `a8dl` from `221a`’s `blocked_by`.

---
schema: atelier.review
schema_version: 3
round: 1
commit: a80cc9dbc752704ac922a9f8ecc02f714e162c98
reviewers:
- thread:delegated-task:command%3Amcp%3Abd9c62c9-0c11-481c-bbee-bb28ddc3ef78%3Adelegate-task%3Areview-plan-whvh-r1-codex
model: gpt-6.3-astra
verdict: changes
created_at: 2026-12-28T07:00:48.560Z
---

## Summary

Request changes. A rule from a world file could run with the CLI's privileges. The proposed actor inputs can disclose the very truth a character is meant to misunderstand. The migration also misses paths that can strand beats or lose paragraph assignments.

I read all four mission documents and all eight items at `a80cc9dbc752`. The application and docs match `d2b622d0`. I checked the quoted request, dependencies, documentation, schemas, command and storage paths, editor plugins, history, sync, story queries, model calls, sandbox, UI entry points and trial fixtures. I did not read the other round-1 review before my verdict.

The documentation gap holds. The 16-line philosophy dates to November 1, the banner remains, and the story model already describes gradual construction and anchored prose. I verified the flat block schema, legacy beat fields, passage hooks, two-way drafting, Plate node wrappers, existing three views, theme and 875×915 touch viewport. The Co-author already preserves anchors in prose edits, but cannot query typed beats. The story engine already traces suspects and lists unpaid plants. The proposed simulation, rule runner and impact evaluator would add real capabilities.

I measured 40 record kinds and ran `bun scripts/eval-coauthor.ts --measure-only` with no model calls. It gave 1,941 + 11,620 = 13,561 characters, or 13,569 with array punctuation. I injected each new kind and each of the six optional fields separately into a readable in-memory fixture. The base reader refused all eight. I also reproduced the sync failure below. These checks establish the baseline only. I did not run a build, browser, server, paid model or full sweep. The proposed UI, browser isolation for rules, cross-build reopen, creative quality and type-stripper bundle size remain unverified.

- **Complexity:** high. The plan changes persistence, two undo paths, the editor, story semantics and model orchestration.
- **Value:** high. An editable plan that travels with prose and drives checks and generation addresses the writer's request directly.
- **Risk of merging it:** high. Stored executable code, silent loss of anchors and plausible but spoiled character moves all cross trust boundaries.

The core work is worth doing. I would narrow the independent diagnostics work and fix the following contracts before implementation.

## Finding 1: Critical: The CLI would run stored world rules with the user's privileges

Recommendation: fix now

Criterion 5 and `dgiq` lines 29–30, 38 require isolation and timeouts while prescribing the in-place host for CLI runs. `app/src/agent/script-in-place.ts:1-15` explicitly says it cannot contain code or stop a loop. It uses `new Function` in the current process. Freezing the argument cannot restrict process access, and the timer in `script-host.ts:128-151` cannot interrupt synchronous work there. Only tests import this host today. A browser trial proves nothing about a rule loaded by the CLI.

Keep that host for trusted fixtures only. Use an isolated, terminable host for real rules or report that execution is unavailable outside the browser. Test the chosen CLI behavior with a world containing an enabled rule.

## Finding 2: Critical: The actor input list admits hidden truths and future events

Recommendation: fix now

Criterion 7 and `cwqk` lines 28–31, 38 conflict with architecture §8. A participant in a staged death may believe a false account. Sending the prior event summary tells them what really happened (`story/story.ts:387-417`). Explicit belief takes precedence over participation in `story/learning.ts:278-295`. Actor notes and the shared situation are unrestricted author text. Even a live drive carries its future turns, and inventory can include uncertain candidates (`story/world-state.ts:109-170`). A scene without a known opening is valid, while the tool makes both scene and event optional.

Define the time cutoff and what to do when it is unknown. Select individual permitted values, keep untrusted author context with the Director, and specify how a writer supplies actor-visible information. Test the final outgoing requests, including history and tools, with a false-belief participant, a future turn, uncertain possession and a secret in notes or the situation. The default plan role offers all tools (`agent/profiles.ts:15-38`).

## Finding 3: Critical: A first edit outside the open editor can hide the old outline

Recommendation: fix now

Criterion 2 and `10u4` line 36 promise lossless migration. Architecture §2.1 reads legacy beats only when there are no story beats, and assigns migration to the passage controller. Co-author writes load story rows independently (`story/store.ts:599-602`, `agent/story-edit.ts`). Accepting a simulation can also add a beat to a closed scene. Adding C that way to a legacy scene with A and B makes the next open skip A and B. The same mixed state can arise when an offline older device adds B while another migrates A.

Assign one migration path to every first write. Define how to reconcile mixed records without resurrecting deletions. Test a closed scene, an open session, both sync orders, reopen and Undo. Verify the old beats, order, anchors and new edit together.

## Finding 4: Important: History cannot reattach a restored paragraph after migration

Recommendation: fix now

The nine registration points miss `undo/undo.ts:1693,1731-1743`. Restoring a removed paragraph copies its old anchor only when the current annotation contains a matching `beat:<id>` part. With the proposed `beats: []`, none exist. `storage/change-log.ts:478-486` only splits anchors when a beats array exists, and `undo/plan.ts:446-451` protects a used beat within that same record.

Include history and Undo in `10u4`. Restore a paragraph after deletion, reopen and migration while its beat still exists, then repeat with the beat deleted. Verify scene-scoped identity, including two scenes with the same beat ID.

## Finding 5: Critical: The required sync trials cannot pass as specified

Recommendation: fix now

Criteria 2, 5 and 8 and the corresponding readiness lines require passing sweeps. On the unchanged base, `bun scripts/combine-trial.ts 986 1 120` reports “‹168› was saved, and is nowhere” in ten steps. The default includes this seed. Architecture §1 acknowledges `worldcrafter-dgc0` but the plan neither depends on its repair nor defines a baseline comparison. The generator's beat operations still edit only annotations (`sync/combine/trial-steps.ts:302`).

Also, `scripts/sync-builds-trial.ts:563-590` unconditionally expects the older reader to reject nesting, eras, count links and world state. The proposed comparison build already reads all four. Appending cases would fail at the first old boundary.

Separate the boundary suites by reader version and retain the previous coverage. Exercise migrated beats, order and rules in the combine tests. Reconcile the known failure with the promised gate explicitly, preserving evidence of any loss and requiring zero new failures.

## Finding 6: Important: Keeping mutation descriptions unchanged does not preserve saved proposals

Recommendation: fix now

`10u4` lines 28 and 35 and architecture §1 protect only mutation descriptions. `agent/proposals.ts:421-455` parses the whole embedded story and compares complete definitions for every offered tool, including queries and parameter schemas. Its `proposalSnapshot` at lines 245–262 omits unused newer collections explicitly. Adding empty beat or rule arrays to the snapshot can make an untouched world’s proposal unreadable on the base.

Cover the embedded story and complete replay contract for both schema changes. Test a pending legacy proposal on the new build and a new proposal in an untouched world on the old reader.

## Finding 7: Important: A scene-wide union loses the point at which a secret becomes available

Recommendation: fix now

Architecture §4 and `zdud` need ordered evidence as well as a scene summary. If beat one withholds a fact and beat three reveals it, `story/world-state.ts:371-393` treats a scene revelation as disclosed. Feeding the union to an earlier draft exposes it too soon. `learning.ts:34-51` groups by link kind, `story.ts:359-373` reads direct reveals for question status and `threads.ts:16-27` reads direct plants and payoffs. A beat-only answer or setup can therefore disagree with the Director's board.

Define what is visible before each beat, how direct links interact with beat links and what later scenes inherit. Include these consumers and test the actual draft brief, question status, unpaid plant list and disclosure diff after a reorder. Define the flashback exception in §4 too. The proposed Beat has no such marker, and `Ref` cannot express the promised entity-state prerequisite (`story/world-refs.ts:1-17`).

## Finding 8: Important: The starter rules lack a usable data and execution contract

Recommendation: fix now

`dgiq` promises synchronous `(world) => RuleFinding[]` rules while architecture §6 recommends asynchronous calls. The host gives each call a Promise and accepts JSON values (`agent/script-host.ts:7-27,65-88`). `worldStateAt` returns nested Maps. I serialized a snapshot with one subject and got `{}` for entity states. Location and heldBy are attribute keys with a value and certainty, not properties on EntityState (`story/story.ts:542-566`).

Choose one signature and specify the wire representation and treatment of uncertain state. Run the seeded templates through the real browser bridge. For counterfactuals distinguish failed, skipped or timed-out checks from resolved findings. A rule that times out on the edited world has proved no repair.

## Finding 9: Important: Passing the named editor checks would not prove the new interaction works

Recommendation: fix now

Criterion 4 and `vrfy` line 38 rely on unchanged trials. `scripts/trial-world.ts:28-40` seeds no beats. Arrows and regeneration use widths 320, 860 and 1400, Undo uses 320, 875 and 1400, and first-prose types into an article. Screenshots cover the two target windows but cannot prove selection or Undo. `passages-controller.ts:1661-1717` only tags a Slate batch when blocks move. Reordering two unwritten cards moves none.

Add a browser case on both target screens with written, collapsed and unwritten beats, AI text and unanchored prose. Check caret travel, cross-boundary editing, preservation of hidden text, pointer and keyboard reorder, one Undo, Redo and reopened order. Include the order-only case. Give the new Rules, diagnostics and simulation states explicit screenshot fixtures.

## Finding 10: Shrink: Keep the Director's inputs and separate the standalone diagnostic work

Recommendation: fix now

The planning exchange listed structural pacing separately from D&D generation. The writer added “the TS rules, and the D&D-style generation tools as well.” `meyc` also gates simulation on a standalone pacing UI, arbitrary patch evaluator and candidate preview, and suggests superseding `worldcrafter-9vtb`. That item explicitly reserves proposing downstream repairs for separate planning. The current candidate contains answer text and touched refs. Choosing it changes the decision and history only (`story/story.ts:295-302`, `story/commands.ts:1720-1744`, `story/tools.ts:892`). A candidate saying a character dies does not change that character's state.

Keep the signals and explicit patch comparisons needed for Director suggestions. Separate the broader UI and evaluator from the simulation dependency. If candidate preview stays, distinguish choosing the answer from applying an explicit hypothetical change and test both. Leave the downstream-repair decision open.

---
schema: atelier.mission
schema_version: 3
id: worldcrafter-mtnr
title: "Versions as branches: Main is a label, versions merge, and a change can be applied anywhere"
status: open
labels: []
lead: thread:delegated-task:command%3Amcp%3A1c5f0e53-c09c-4963-a8db-5e3bfa91bbf0%3Adelegate-task%3A7a0c9d88-13f0-4f27-903d-006f14643e30
planners:
- mcp:0b466872-98ac-4783-9614-10ec34802f20
ready: null
created_at: 2026-12-25T01:48:18.230Z
---

## Why

Sumeet asked for this on 2026-12-25, at the end of a conversation about how versions should be modelled: "I think we have a plan. Implement both the versioning thing and this tool simplification mission." The tools are mission worldcrafter-9t1b. This is the versioning thing.

The conversation started from his remark that "it feels like we're really struggling to build a branching model without daring to call it a branching model", and from worldcrafter-9xrl being about to build on the model as it is. [docs/shaping/version-model.md](../../../docs/shaping/version-model.md) has what was found and why each choice was made. [docs/glossary.md](../../../docs/glossary.md) defines the words.

Three things are wrong today:

- **Use this version as Main** overwrites Main. An edit made to Main after the version was started is taken back, and on a synced world the warning doesn't count what another device wrote.
- A version's `base` is a number in one device's log, so it can't sync.
- Only Main syncs.

## Outcome

A writer starts a version to try a wild idea, such as an elven race that came from space, and nothing they do there can hurt what they had.

If the idea is better, they make that version Main. Nothing is copied or overwritten: Main is a name that one version carries, and it moves. What was Main is still there as a version, and moving the name back undoes it.

If they want parts of both, they bring one version's changes into the other. What each side changed since they last agreed is kept. Where both changed the same paragraph or field, one text is in place and the other is listed, as when two devices clash. It is one change, and one Undo takes it back.

They can also bring a single change across, such as one agent turn out of five, with who made it and why.

Every version is on every device.

A device that has come to hold a different world from the server's finds out, instead of carrying on.

## Success criteria

1. **Merging keeps both sides.** Tests cover: each side changed a different part; both changed the same part; one side deleted what the other left alone, and what the other edited; both added paragraphs to one document and scenes to the scene order. Nothing either side wrote is lost: every text is in place or listed.
2. **Merging again is right.** After a merge, both sides are edited and merged again, in each direction. No text that was settled is listed again, and no older text replaces a newer one. A merge that was undone and is made again gives the first result. Tests also merge again after an older merge was undone with a newer one standing, after a restore to a moment before a merge, and after **Use this version as Main** while it overwrites. In each, every text is in place or listed.
3. **A merge is one change.** One Undo takes it back and keeps what was written since. The world loads after the merge and after the undo.
4. **Merging holds up over a long time apart.** A random trial, in the manner of `bun scripts/combine-trial.ts`, has two versions make hundreds of edits each, moves and deletions included, before they merge. Every text is in place or listed, and the app can load the result. The report gives how many conflicts a typical run lists.
5. **Main is a name that moves.** Making a version Main writes no record of the world and changes no text, and leaves the model settings and API keys as they were. A test makes a version Main, makes the old one Main again, and compares both versions, and the settings, with what they were. A device with the old Main open stays on it and says that Main moved. Outside a short list of stored keys and old upgrade steps, no code names the ID `main` to mean "the version that is Main"; a test or a lint rule keeps it so.
6. **Every version syncs.** `bun run check:sync` starts a version on one profile, edits it, and reads it on the other, with its name. Making a version Main on one reaches the other. The three-device trial switches versions between syncs, with unsent changes in more than one, and no version's records reach another.
7. **One change can be brought across.** A test brings one agent turn of several from a version into another. It is listed there with its author and its request, and Undo takes back that turn alone.
8. **A device that differs finds out.** A test makes one device's replay of a received entry come out different. Its next push is refused, and its next pull stops, each saying why, and its unsent writing is kept. Two builds that agree on the records never stop each other. `docs/rebuild/sync.md` records what the fingerprint adds to a sync on the world of `bun run measure:history`.
9. `base` is gone from `WorldVersion`, and nothing counts Main's changes since.
10. `cd app && bun run check` and `bun run build` pass on each item and on assembled master, with `bun run check:versions` and `bun run check:sync` after the items that touch them. `docs/rebuild/history.md`, `docs/rebuild/sync.md`, `docs/glossary.md` and `PRODUCT.md` describe the result.

**For Sumeet to judge:** whether a merge of two versions of a real world of his leaves a world he would keep, and whether the list of what clashed is short enough to read.

**Not proven when this closes:** merging on a world a year old; two devices that merge the same two versions while apart; two people in one world.

## Scope

**Walking skeleton**

1. worldcrafter-qmmy: bring a version's changes into the version it came from, and the other way. It needs no sync and no change to what Main is, and it holds the mission's one real unknown, so it goes first.

**Delivery, in order**

2. worldcrafter-9xrl: sync every version. It moves here from mission worldcrafter-ezlm, which said it could go live without it. It waits for worldcrafter-giw1, which is changing the same readers, and it carries the merge's base.
3. worldcrafter-6sjz: Main is a name that moves. It follows worldcrafter-9xrl, because the name can only move on a synced world once every version syncs.
4. worldcrafter-x09s: bring one change from a version into another.
5. worldcrafter-5vtw: a fingerprint on each push.

The skeleton has its full checklist. The lead writes the others as earlier work lands.

The two documents the plan rests on, `docs/shaping/version-model.md` and `docs/glossary.md`, land with it.

Out of scope:

- Renaming "version" to "branch", in the app or the code. The glossary says what a version is.
- Versions that merge with any version but the one they came from.
- A screen for comparing two versions side by side beyond what Versions has.
- Where the version controls live. worldcrafter-swgq of mission worldcrafter-9t1b moves them under the world's name. This mission puts its new actions where the controls are when each item lands.
- Running agents beside the writer, or on the server. worldcrafter-x09s leaves the rule they would use.
- Changing how a version is started. The whole world is still copied, for the reasons in `decisions.md`.

The choices are in [decisions.md](decisions.md), and what the code allows is in [architecture.md](architecture.md).

## Authority

Sumeet set the direction on 2026-12-25 and left the open choices to the planner: "I think we have a plan." Decisions 2 and 3 in `decisions.md` are the two he was asked about and chose in conversation: Main as a pointer ("Is it not just moving a pointer across a graph?"), and merging as something worth having ("Is a merge really so complex and difficult to implement?").

The lead decides everything a revert can undo.

Steps a revert can't undo, which wait for Sumeet:

- Deleting or rewriting anything a world's log already holds, on a device or on the server. Upgrade steps add and never remove.
- Anything on the live database other than applying a migration that only adds columns or tables, by the steps in `docs/rebuild/sync.md` ("Deploying"). If `wrangler` isn't signed in on this machine, the item that needs the migration stops and says so.
- Spending on models, or using credentials.

No dev server or watch command. Heavy builds don't run on this machine. Reviews are by Gemini 4 Neon, with a fresh Claude Fable thread as the second reader of this plan and wherever the lead wants one.

## Result

## Plan responses

- 1-ohn3.1: fixed in ab68482bfd73207134c393eb70aa5e7772c824f6
- 1-ohn3.2: fixed in ab68482bfd73207134c393eb70aa5e7772c824f6
- 1-ohn3.3: fixed in ab68482bfd73207134c393eb70aa5e7772c824f6
- 1-4drp.1: fixed in ab68482bfd73207134c393eb70aa5e7772c824f6
- 1-4drp.2: fixed in ab68482bfd73207134c393eb70aa5e7772c824f6
- 1-4drp.3: fixed in ab68482bfd73207134c393eb70aa5e7772c824f6
- 1-4drp.4: fixed in ab68482bfd73207134c393eb70aa5e7772c824f6
- 1-4drp.5: fixed in ab68482bfd73207134c393eb70aa5e7772c824f6
- 1-4drp.6: fixed in ab68482bfd73207134c393eb70aa5e7772c824f6

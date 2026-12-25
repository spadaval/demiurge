---
schema: atelier.item
schema_version: 3
id: worldcrafter-x09s
title: Bring one change from a version into another, with who made it and why
status: building
mission: worldcrafter-mtnr
labels: []
priority: high
blocked_by:
- worldcrafter-qmmy
implementers:
- thread:delegated-task:command%3Amcp%3A381ff07e-f53b-4441-9948-b2c383a9be56%3Adelegate-task%3Ae9e29874-0cee-4704-8e26-65251c0861ea
ready: null
trivial: null
caused_by: null
created_at: 2026-12-25T01:50:24.291Z
---

## Goal

A writer can take one change out of a version and bring it into another: one agent turn of five, with its author, its request and its own Undo. Decision 6 has the reasons. The same rule is what an agent working beside the writer would use to land its work, which this item doesn't build.

## Ready for review

- [ ] One change made in a version can be brought into the open version: one agent turn of several, whole, however many entries it has. The function that does it can be called without the dialog, since an agent landing its work would call it.
- [ ] In the target it is one new change with an ID of its own, the same author and request, and a link to the version and change it came from. History lists it with its author and request, and says where it came from.
- [ ] One Undo takes back that change alone and keeps what was written since. Undoing it leaves the source's change, its undo reports and its dismissed marks as they were, and the other way round.
- [ ] It is a merge of three states (decision 6): the source before the change, the source after it, and the target now, through the construction `mergeVersion` uses in `app/src/undo/merge.ts`. The change brought in wins a clash, and the target's text is listed with the conflicts sync and merges list.
- [ ] Tests cover: the change touches parts the target left alone; a part the target edited; a part the target deleted; paragraphs added where the target added others; scenes added to the scene order; a turn of several entries. In each, every text is in place or listed.
- [ ] Bringing the same change twice loses nothing and lists nothing twice.
- [ ] After a change was brought across, merging the two versions in each direction lists no text of that change again and loses none. A test covers it.
- [ ] The Report says, with the trial as evidence, whether bringing a change across leaves the pair's bases sure. Decision 4 puts a new kind of change in doubt until it is shown safe; undoing one follows the same answer.
- [ ] A change that can't be brought is refused with its reason, and nothing changes: a start, a switch of version, a merge, a restore or another whole-world change; a change whose state before it this device can't work out; and one whose result the app couldn't load (`combinedProblem`), as when it needs another change that wasn't brought.
- [ ] Prose an agent wrote in the change is marked as the agent's in the target too.
- [ ] Conversations follow `gainedTalk` as in a merge. Model settings, requests and agent sessions are untouched.
- [ ] The merge trial gains the step: it brings single changes across between merges, undoes some, and every text is in place or listed. A sweep of about 10 minutes is in the Report, with seeds, and a short run stays in `bun run check`.
- [ ] The action is where a version's changes can be seen while another version is open, by `DESIGN.md`. If no such list exists yet, the Versions dialog gets the smallest one that serves.
- [ ] `docs/rebuild/history.md`, `docs/glossary.md` and `PRODUCT.md` say what bringing one change across does.
- [ ] `cd app && bun run check`, `bun run build` and `bun run check:versions` pass.

## Scope

In: bringing one change across as a merge of three states (decision 6): the source before the change, after it, and the target now. In the target it is a new change with its own ID, the same author and request, and a link to where it came from.

Out: agents that run beside the writer or on a server, and bringing a change across that depends on another one not brought.

Read the mission's `notes.md` first: worldcrafter-qmmy took four review rounds, each of which found a text lost through a path the code had not listed. What it settled is in decision 4 and in `architecture.md` ("Where a base is kept"): one function decides (`doubtBases`, `listAgain`), every path calls it, and the trial's check must not excuse a text that was in place.

worldcrafter-kdz0 of mission worldcrafter-9t1b rebuilds the history screens and may be in progress. Keep the change to `app/src/app/versions-dialog.tsx` and the history pages small, and merge `master` in before submitting.

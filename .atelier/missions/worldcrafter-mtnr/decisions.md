# Version model decisions

Decided on 2026-12-25 in conversation with Sumeet where marked. The rest are the planner's, and the lead may change them with a reason. [docs/shaping/version-model.md](../../../docs/shaping/version-model.md) has the evidence, the outside systems and what was tried.

## 1. Which model?

**Decision:** a version-based model for versions, with the change log as the history inside each one. It is not a patch system.

- A version is a stored copy of the world where it started, and the entries made in it since.
- A merge compares three states.
- Inside a version, history is the ordered log of named changes that exists today.

Considered: version-based throughout, which is what Demiurge had with Git and left because one change couldn't be undone alone. And change-based throughout, as Pijul and Darcs are. That needs changes that apply in any order, which an entry rewritten on rebase can't be, and it has no "moment", which history and restore are built on. Mission worldcrafter-ezlm's decision 2 turned down the same cost.

## 2. What is Main?

**Sumeet:** a name on one version. Making a version Main moves the name.

Today Main is a version with the fixed ID `main`, and **Use this version as Main** writes every difference into it. Sumeet asked: "Is it not just moving a pointer across a graph? What's so irreversible about that?"

- Nothing is written to the world, so nothing is overwritten.
- What was Main stays as an ordinary version.
- Moving the name back undoes it.
- The name is one value for the whole world. If two devices move it while apart, the one that syncs second wins.

What it costs: about ten places read the ID `main` to mean Main (`docs/shaping/version-model.md`, "Main"). Each reads the name instead. The version whose ID is `main` keeps that ID.

Edits made to the old Main after the version was started stay on the old Main. To have them, the writer merges (decision 3).

Considered: keeping the overwrite, and making it a merge. Both keep Main's fixed ID and write a large change into it.

## 3. Do versions merge?

**Sumeet:** yes. Asked whether a merge was complex to build, the answer was no, and he included it in the plan.

A merge brings one version's changes into another. It takes three states: the **base**, which is what the two last had in common, and what each says now. It uses the rule sync has in `app/src/sync/combine/`. The version being brought in wins a clash, and the other text is listed as a conflict.

**It is separate from making a version Main.** One moves a name. The other changes a version's text, as one change with one Undo.

**A version merges only with the version it was started from,** in either direction. Any two versions would need a search for their common ancestor, and nobody has asked for it.

## 4. What is the base, and where is it kept?

**Decision:** a stored state. At first it is the copy made when the version was started. After each merge it is the state of the version that was brought in, as it was then. Undoing a merge goes back to the base before it.

It can't be a position in a log:

- An unsent entry is rewritten when it is rebased, so replaying to it later gives another state.
- `replayTo` reads one device's entries.
- The server keeps only the newest records.

Keeping only the first copy was tried and is wrong for a second merge: the version's older text replaces a newer edit on the other side, and a paragraph deleted there comes back unlisted. With the state at the first merge as the base, the same case came out right.

Considered: archiving a version once it has been merged, as Figma's Branching does, so that no second merge happens. It needs no second copy. It was the planner's first choice while merging meant "use as Main". With Main a name that moves, a version is merged because the writer wants to go on with both, so it has to live on.

`WorldVersion.base` goes. It is a `seq` in one device's log, and its only reader is the count in the dialog, which goes too.

## 5. Is a version still a full copy?

**Decision:** yes. A fork that named its parent entry and copied nothing would save about 4 MB a version at the end of a heavy year. It fails for the three reasons in decision 4, since the copy is the first base.

## 6. Can one change be brought across?

**Decision:** yes, as the last delivery item. An agent's turn is already stored as a list of parts with before and after. Bringing it across applies each part where the target still says what the change found, and lists the rest. It keeps its change ID, its author and its request.

Sumeet: "Agent edits can usually be represented as a single atomic patch. If we can slot this directly into the versioning system, that might end up being quite useful, yes?"

This is the rule an agent working beside the writer, or on a server, would use to land its work. Neither is in this mission.

## 7. What are they called?

**Decision:** versions, as now. "Branch" is what other systems call them, and the glossary says so. Renaming the app and the code is a separate choice with no effect on the model.

## 8. Is a device checked against the server?

**Decision:** yes, by a fingerprint of the agreed records on each push. Nothing compares a device's records with the server's today, and a fault in replay on one build would leave two devices different with no error. That is one of the two faults the prototype bar says block sync.

The other jobs of a content hash are done already: the server's revision names a state, and `device` and `seq` name an entry.

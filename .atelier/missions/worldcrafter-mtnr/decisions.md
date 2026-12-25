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

**Main is a role, not a version's name.** The app marks the version that is Main and shows each version under its own name. The first version is named "Main" today, so when the role first moves away from it, it is given another name, which the writer can change. The version that is Main can be renamed and can't be archived. The others can be both, the one whose ID is `main` included.

**A device stays on the version it has open.** When Main moves, a device writing in what was Main goes on writing there, and says that Main is now another version, with a way to switch. Nothing is switched for the writer. A tab on a build from before this goes on treating the version whose ID is `main` as Main. That version is still there, so it loses nothing, and it says so once it updates.

**Moving Main never changes the model settings or the API keys.** They are one record, copied into every version when it starts, so a version made Main holds an old copy. Where that record lives once Main can move is worldcrafter-6sjz's to settle: in the version whose ID is `main`, wherever the role is, or outside any version.

**Some places keep the ID `main` on purpose:** stored keys, such as the open tabs of `draftTabs`; upgrade step 13; and reading a backup from before the role existed, which takes the version with ID `main` as Main.

Considered: keeping the overwrite, and making it a merge. Both keep Main's fixed ID and write a large change into it.

## 3. Do versions merge?

**Sumeet:** yes. Asked whether a merge was complex to build, the answer was no, and he included it in the plan.

A merge brings one version's changes into another. It takes three states: the **base**, which is what the two last had in common, and what each says now. It uses the rule sync has in `app/src/sync/combine/`. The version being brought in wins a clash, and the other text is listed as a conflict.

**It is separate from making a version Main.** One moves a name. The other changes a version's text, as one change with one Undo.

**A version merges only with the version it was started from,** in either direction. Any two versions would need a search for their common ancestor, and nobody has asked for it. Two versions started from the same one are joined through it: the first into the one both came from, then that one into the second. That is also how a version reaches a new Main that was started beside it.

**A merge changes the version that is open.** Each direction is offered when its target is the open version. Storage writes only to the open version, and a merge into a version the writer isn't looking at would change it unseen.

## 4. What is the base, and where is it kept?

**Decision:** a stored state. At first it is the copy made when the version was started. After each merge it is the state of the version that was brought in, as it was then.

A version and the one it came from have one list of bases between them, oldest first, each with the merge that set it. The newest is the base. A base stops counting when the version that was changed no longer holds what its merge brought:

- **the merge is undone,** in whole or in part;
- **the changed version is restored** to a moment before the merge.

Then that base and every later one in the list are in doubt. The first plan was that they go and the one before them is the base again, on the belief that an older base can only list a text a second time. That belief was wrong, and the rule below replaced it.

**When a base is in doubt, the merge uses only what the bases agree on** (lead, 2026-12-25). Two earlier rules were each wrong, as the reviews and the implementer of worldcrafter-qmmy showed on real storage:

- *Keep the base* loses text when the version a merge changed is taken back to before it: what the merge brought then looks deleted on purpose, and the next merge the other way deletes it from the version that wrote it.
- *Drop the base and use the one before* loses text when the other version has already taken a change in. Delete a paragraph in Main, bring Main into the version, restore Main to before the deletion, and bring the version into Main: against the older base the deletion looks like the version's own, and the paragraph goes from both.

No single stored state is the right base for both. So:

- A base belongs to a pair, and it is **sure** only while both versions still stand on it. **An ordinary edit, and the undo of an ordinary change, leave it sure.** Every other change in either version puts in doubt the bases of every pair that version belongs to, as parent or as child, set after the moment the change reaches back to: a world restore, from this version's past or from another version; a document's restore; **Use this version as Main**; and the undo or redo of any of those or of a merge. Where that moment isn't known, or the change removes something the moment itself held, all of them are in doubt. A kind of change added later puts bases in doubt until someone shows it is safe. One function decides this, and every path calls it.
- A base in doubt **keeps its state.** The next merge takes as its base the newest sure base and every base in doubt after it, and uses a part only where all of them say the same. A part they differ on has no base: if both versions hold it and differ, the one brought in goes in place and the other is listed, and if only one holds it, it stays. Nothing is deleted on the word of a base in doubt.
- If the version's own start is in doubt, no part has a base.
- A merge that completes sets a new sure base, as before.

**As built by worldcrafter-qmmy** (`app/src/undo/bases.ts`, `agreed.ts`, `merge.ts`), the rule says more than the lines above:

- **Lists.** The order of paragraphs, scenes, beats and alternatives agrees on the items all the bases have and say alike, in the oldest base's order.
- **A record that can't be compared part by part** has a base only if all the bases say the same. Fields that mean nothing apart, as a scene's book and chapter, are one part. A passage's alternatives have a base only where the passage has.
- **A listed text** stays listed when one version settled it and the other still lists it, unless every base says the same of it.
- **A base's state is never deleted.** A later change can put the newest base in doubt, and the ones before it are then compared again.
- **A version started from a past moment** starts in doubt if its source has gone back since that moment.
- **What another device sends** puts the open version's bases in doubt unless all of it is ordinary edits, undone edits and merges.
- **No change that puts an older or another state in place** may leave a dismissed listing as the only record of a text. It lists the text again.
- **After Use this version as Main, the base is what Main then says,** with the listed texts both versions had settled.
- A version's details row marks each base `inDoubt`, and the version `startInDoubt`.

This is what Git does when two branches have more than one common ancestor: it merges the ancestors into one base, and what they disagree on is a conflict.

What it costs: more texts listed after a restore or a whole-world undo, a paragraph deleted on purpose can come back once, and the states of bases in doubt stay stored.

**Use this version as Main, while it still overwrites,** sets the base as a merge does, since afterwards the two versions agree. worldcrafter-6sjz removes the overwrite.

The list is kept with the version's details, which worldcrafter-9xrl syncs. If two devices merge the same pair while apart, the list of the one that syncs second stands. The other merge's text is in the version, and the next merge may list some of it again.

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

**Decision:** yes, as the last delivery item. It is a merge of three states too: the source version as it was before the change, as it was after it, and the target now. So it uses the rule of decision 3, lists what clashes, and handles lists of paragraphs and scenes as a merge does. Comparing each part's `before` with the target would refuse a new paragraph whenever the target had added any other.

In the target it is a new change with an ID of its own, the same author and request, and a link to the change it came from. Keeping the change ID was the first idea, and is wrong: undo's reports and the dismissed marks of an agent's edits are kept for the whole world under the change ID, so the same ID in two versions would write over each other.

Sumeet: "Agent edits can usually be represented as a single atomic patch. If we can slot this directly into the versioning system, that might end up being quite useful, yes?"

This is the rule an agent working beside the writer, or on a server, would use to land its work. Neither is in this mission.

## 7. What are they called?

**Decision:** versions, as now. "Branch" is what other systems call them, and the glossary says so. Renaming the app and the code is a separate choice with no effect on the model.

## 8. Is a device checked against the server?

**Decision:** yes, by a fingerprint of a version's agreed records. A push carries two: the records as it found them and as it leaves them. The server refuses a push whose first doesn't match what it holds for that version, so a device that has drifted stops when it pushes. A device that has applied a pull compares its own with the server's, so it stops when it pulls too.

The fingerprint is kept up as records change: a record's old hash out, its new one in. It costs by the size of a change and not of the world. That catches the fault this is for, a replay or a combination that comes out different on one device. It does not catch storage changed behind the app's back, which would take hashing the whole world, about 34 ms for a year's.

Nothing compares a device's records with the server's today, and a fault in replay on one build would leave two devices different with no error. That is one of the two faults the prototype bar says block sync.

The other jobs of a content hash are done already: the server's revision names a state, and `device` and `seq` name an entry.

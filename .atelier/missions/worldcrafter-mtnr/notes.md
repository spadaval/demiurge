# Lead's notes

## 2026-12-24: worldcrafter-qmmy, ruling after round 2

Round 1 was approved, and a second reader then reproduced a silent loss. Round 2 found two more (`2-uvvq.1`, `2-uvvq.2`). All three are the same fault: a merge base kept after one of the two versions stopped standing on it, each through a path the code had not listed.

Ruling: fix it, and not case by case. Decision 4 now says "When in doubt, a base goes": one function decides, every path that changes a version otherwise than by an ordinary edit calls it, and it drops unless the change is known to be safe. A repeated listing is a known limit; a kept base that doesn't hold is lost text.

The trial has to make the moves the reviewers made by hand: a version started from a version, a restore from another version, and a document's restore.

Finding `2-uvvq.3` (two loosenesses in the trial's conflict tracking) stays deferred.

## 2026-12-25: worldcrafter-qmmy, the rule of 2026-12-24 was wrong

The implementer built "when in doubt, a base goes" and showed on real storage that it loses a paragraph in four ordinary steps (delete in Main, bring Main into the version, restore Main, bring the version into Main). Decision 4 now says that a base in doubt keeps its state and the merge uses only what the bases agree on. The implementer proposed it and tried it in the trial's model; it is not proven over a sweep yet.

Ruling: build it in worldcrafter-qmmy. If the sweep on the built rule still finds a text that is neither in place nor listed after one more fix, the implementer stops and reports, and the lead decides between a narrower merge and a known limit.

## 2026-12-25: worldcrafter-qmmy, known limit and the ruling after round 3

**Known limit accepted before round 3.** A listed text the writer had dismissed can go off the list for good after a restore, Use this version as Main and an undone dismissal, in that order. History still has it, and worldcrafter-6sjz removes the overwrite the case needs.

**Round 3 (`3-2yt8`) asked for changes, which is the cap. Ruling: fix it, with one more round and then a merge.**

- `3-2yt8.3` (fix): a dismissed listing can be the only record of a text once a restore, or the undo of one, takes that text out of place. The redo of a merge was mended for this in round 3 and the other paths were not. The rule: no whole-world change may take out of place a text whose only other record is a dismissed listing; it lists the text again. One function, called by every whole-world path.
- `3-2yt8.4` (fix): an agreed base keeps a passage's alternatives only where it keeps the passage.
- `3-2yt8.6` (fix, was deferred): fields that are kept together are compared together when bases are in doubt. It moves a scene without listing anything, and the fix is small.
- `3-2yt8.5` and the blind spot in `3-2yt8.3` (fix): the trial's check excused both. A check that lets a loss through is why three rounds each found one by hand.

Round 4 checks these fixes. A new loss found then that needs a restore or a whole-world undo, its own undo and a dismissal chained together becomes an item of the mission and does not hold the merge: three rounds have shown that this corner has no end a review can reach, the trial is the tool for it, and the merge is a button a writer chooses to press, with Undo and History behind it.

## 2026-12-25: worldcrafter-qmmy merged at `95e3d84e`

Four review rounds, and a fresh second reader on rounds 1 and 3. Round 4 was a conditional approval with one more reproduced loss, fixed before the merge. What the next items should take from it:

- Every loss was a path nobody had listed. The cure each time was one function that every path must call (`doubtBases`, `listAgain`), with doubt as the default.
- The trial found what its check allowed it to find. Three of its allowances excused real losses and are gone. A new step in the trial needs its check read as closely as the code.
- The second reader, told to break the merge with scratch tests on real storage, found what the recorded reviewer and the trial did not: sync, and a version started from the past.

Left open, with the item that owns it:

- Seed 1600006 (a listed copy goes off the list after Use as Main twice): worldcrafter-6sjz, which removes the overwrite.
- `inDoubt`, `startInDoubt` and doubt from another device across every version: worldcrafter-9xrl.
- Nothing thins bases. Each merge keeps 3.7 MB at day 290 of the `measure:history` world. worldcrafter-ey04 (snapshot thinning, waiting on Sumeet) is where a rule for them would go.

## 2026-12-25: worldcrafter-x09s merged at `6ebbc0fb`; the mission waits on worldcrafter-giw1

Two review rounds. Round 1 approved, and the second reader then reproduced one unlisted loss: a brought change that was brought onward replaced text. Bringing a brought change now brings the original. Round 2 approved.

worldcrafter-0qti takes the two trial seeds round 2 found, which fail on the conflict list and lose no prose.

worldcrafter-9xrl, and behind it worldcrafter-6sjz and worldcrafter-5vtw, wait on worldcrafter-giw1 of mission worldcrafter-ezlm. Its implementer thread was interrupted 20 seconds after it started on 2026-12-24 and has done nothing since: the branch holds only the start commit. This lead was told not to take it over.

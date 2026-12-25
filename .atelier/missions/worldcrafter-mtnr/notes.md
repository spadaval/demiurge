# Lead's notes

## 2026-12-24: worldcrafter-qmmy, ruling after round 2

Round 1 was approved, and a second reader then reproduced a silent loss. Round 2 found two more (`2-uvvq.1`, `2-uvvq.2`). All three are the same fault: a merge base kept after one of the two versions stopped standing on it, each through a path the code had not listed.

Ruling: fix it, and not case by case. Decision 4 now says "When in doubt, a base goes": one function decides, every path that changes a version otherwise than by an ordinary edit calls it, and it drops unless the change is known to be safe. A repeated listing is a known limit; a kept base that doesn't hold is lost text.

The trial has to make the moves the reviewers made by hand: a version started from a version, a restore from another version, and a document's restore.

Finding `2-uvvq.3` (two loosenesses in the trial's conflict tracking) stays deferred.

## 2026-12-25: worldcrafter-qmmy, the rule of 2026-12-24 was wrong

The implementer built "when in doubt, a base goes" and showed on real storage that it loses a paragraph in four ordinary steps (delete in Main, bring Main into the version, restore Main, bring the version into Main). Decision 4 now says that a base in doubt keeps its state and the merge uses only what the bases agree on. The implementer proposed it and tried it in the trial's model; it is not proven over a sweep yet.

Ruling: build it in worldcrafter-qmmy. If the sweep on the built rule still finds a text that is neither in place nor listed after one more fix, the implementer stops and reports, and the lead decides between a narrower merge and a known limit.

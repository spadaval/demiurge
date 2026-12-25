# Lead's notes

## 2026-12-24: worldcrafter-qmmy, ruling after round 2

Round 1 was approved, and a second reader then reproduced a silent loss. Round 2 found two more (`2-uvvq.1`, `2-uvvq.2`). All three are the same fault: a merge base kept after one of the two versions stopped standing on it, each through a path the code had not listed.

Ruling: fix it, and not case by case. Decision 4 now says "When in doubt, a base goes": one function decides, every path that changes a version otherwise than by an ordinary edit calls it, and it drops unless the change is known to be safe. A repeated listing is a known limit; a kept base that doesn't hold is lost text.

The trial has to make the moves the reviewers made by hand: a version started from a version, a restore from another version, and a document's restore.

Finding `2-uvvq.3` (two loosenesses in the trial's conflict tracking) stays deferred.

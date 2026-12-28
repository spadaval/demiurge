# Lead's notes — mission `worldcrafter-whvh`

Rulings and reshapes, newest last. `architecture.md` section 10 has what each merged item landed.

## 2026-12-28: `worldcrafter-10u4` merged on the lead's ruling, without a third review

Round 2 left two fix-now findings, both spelled out by the reviewer. The fix was 19 changed lines of code with a failing-then-passing test each, and I read the diff. Three deferred findings stay open (`2-5vbv.3`, `.4`, `.5`): each needs a scene relinked to another document plus another rare step, and none loses writing.

## 2026-12-28: The bar for a blocking finding

This is a prototype. A merge is held only for real harm: lost or corrupted writing, devices that diverge, a control that stops working, an isolation rule broken, a page that breaks on one of the two target screens. Rarer annoyances become known limits in the item's Report or deferred findings. Sweeps run as the items ask where they take under a minute each, which they do.

## 2026-12-28: Continuity's Pacing fold moves from `worldcrafter-meyc` to `worldcrafter-oblq`

Both items changed the Continuity page: `worldcrafter-oblq` adds rule findings to it and `worldcrafter-meyc` a Pacing fold. Two implementers in one page at once would conflict, and `worldcrafter-oblq` also has to wait for `worldcrafter-vrfy` because both change `DESIGN.md` and the shared styles. So `worldcrafter-meyc` is now the engine and the co-author's tools only, and can start at once beside the beat editor's fix round. `worldcrafter-oblq` owns every change to Continuity, the Pacing fold and its `shots.ts` fixture included, and waits for `worldcrafter-meyc` and `worldcrafter-vrfy` as well as `worldcrafter-dgiq`. The mission's Outcome is unchanged.

## 2026-12-28: The simulation's Accept step

`design.md` section 3 and `decisions.md` Fork 5 give the Simulation strip an "Accept as scene / beats" button, so nothing reaches the story until the writer presses it. Sumeet said on 2026-12-24: "No approval, versioning instead. That's a general policy everywhere." I left him a decision card. Unless he answers otherwise before `worldcrafter-0tvf` starts, that item lands the Director's beats in the scene as unwritten typed beats in one change with Undo beside them, and keeps retcon options as buttons to choose from. `worldcrafter-cwqk` is the same either way: the engine returns a proposal and the caller writes it.

## 2026-12-28: A fresh-eyes trial of the beat editor, moved forward, and `worldcrafter-x45c`

The walkthrough planned for `worldcrafter-2qic` covers the beat editor, the Rules page and the Simulation strip together. I ran the beat editor's part as soon as `worldcrafter-vrfy` merged, so that what it found could be fixed while the UI items are still open. A fresh agent with only a writer's goal did every task on both screens, and found one fault that loses writing: Ctrl+Z after a beat change that moves no paragraph takes back the last typing instead. Two reviews and the `check:beats` trial had missed it, because each tested Undo straight after the change it undoes. `worldcrafter-x45c` fixes it with four smaller faults, and `worldcrafter-0tvf` now waits for it because both change the beat editor's files. `worldcrafter-2qic` still tries all three surfaces at the end.

## 2026-12-28: `worldcrafter-0tvf` starts without waiting for `worldcrafter-x45c`

I had made the Simulation screen wait for the Ctrl+Z fix because both were expected to change the beat editor's files. The fix turned out to live in `beats.tsx`, `after-press.ts` and `beat-steps.ts`, and the screen adds beats through `proposalCommands` and story commands, in "What happens next" and a strip on the scene page. They overlap in little, the fix is in its second review round, and nothing else in the mission can run meanwhile. The screen's implementer keeps out of those three files and merges `master` in before submitting. `worldcrafter-2qic` still waits for both.

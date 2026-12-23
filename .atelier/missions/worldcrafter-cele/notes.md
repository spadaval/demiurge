# Lead's notes

## 2026-12-22: corrections before the first item

Nobody reviewed the revised plan, so the lead checked it against master at `2d6935f1` before starting worldcrafter-psh6. Three things changed.

- **Undo under an open editor (worldcrafter-cphx).** The plan said to save open sessions, write one batch and patch the editors. The code needs more than that to be safe: the decision and the write have to be one step in the story writer queue, no typing may land between the save and the patch, sessions still loading count, and the passages controller and generation hold annotations in memory that the next save would write back. `architecture.md` has the contract, and worldcrafter-cphx has a Done when line for it.
- **Requests during a switch (worldcrafter-psh6).** Decision 4 says no switch removes requests or agent sessions. Today's checkout clears and replaces them, so the log's links would break the first time a writer switched versions. worldcrafter-psh6 now changes the old checkout to keep them.
- **What must match before deletion (decision 7, worldcrafter-x81a, worldcrafter-mnhn).** The rule didn't cover a version's own details, of which the starting moment is the one the checkpoints don't hold. It also checked once and deleted later, while snapshots are still being written. The check now records how far the old data went, and deletion waits if anything newer is there.

worldcrafter-psh6 and worldcrafter-x81a also now name the live build as the source of their upgrade fixtures, because pushing deploys to Sumeet's worlds and a database upgrade can't be reverted.

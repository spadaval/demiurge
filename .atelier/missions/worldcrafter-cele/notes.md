# Lead's notes

## 2026-12-22: corrections before the first item

Nobody reviewed the revised plan, so the lead checked it against master at `2d6935f1` before starting worldcrafter-psh6. Three things changed.

- **Undo under an open editor (worldcrafter-cphx).** The plan said to save open sessions, write one batch and patch the editors. The code needs more than that to be safe: the decision and the write have to be one step in the story writer queue, no typing may land between the save and the patch, sessions still loading count, and the passages controller and generation hold annotations in memory that the next save would write back. `architecture.md` has the contract, and worldcrafter-cphx has a Done when line for it.
- **Requests during a switch (worldcrafter-psh6).** Decision 4 says no switch removes requests or agent sessions. Today's checkout clears and replaces them, so the log's links would break the first time a writer switched versions. worldcrafter-psh6 now changes the old checkout to keep them.
- **What must match before deletion (decision 7, worldcrafter-x81a, worldcrafter-mnhn).** The rule didn't cover a version's own details, of which the starting moment is the one the checkpoints don't hold. It also checked once and deleted later, while snapshots are still being written. The check now records how far the old data went, and deletion waits if anything newer is there.

worldcrafter-psh6 and worldcrafter-x81a also now name the live build as the source of their upgrade fixtures, because pushing deploys to Sumeet's worlds and a database upgrade can't be reverted.

## 2026-12-22: worldcrafter-psh6 approved and held, worldcrafter-cphx started on top of it

worldcrafter-psh6 is approved at `d643f869` and not merged. Its push deploys a database upgrade to Sumeet's worlds, and it waits for his word that a JSON backup exists. The merge waits too, because every thread shares this clone's master and any of them may push it.

**Ruling:** worldcrafter-cphx starts now, past its block on worldcrafter-psh6, with the approved branch merged into its own. Its review reads the diff after worldcrafter-psh6 has landed on master.

**Second review of worldcrafter-psh6.** Gemini 4 Neon's round 1 verdict was `changes`, and Atelier couldn't record it: both reviewers opened round 1 at once and Grok 4.6's `conditional` took the slot. The lead passed Gemini's four findings to the implementer by hand. Three held and were fixed in `40d43564`. The fourth, that bookkeeping links to a session nobody stores, was wrong: applying a suggestion saves a receipt under that session ID in the same transaction. Gemini checked `40d43564` afterwards and found it safe to merge. From here on, only one reviewer of an item runs `atelier review`, and a second reports its findings in its reply.

## 2026-12-23: old history is deleted, not converted

Sumeet waived the JSON backups and then approved deleting old Git history and snapshots without converting them. Both were relayed by the thread "Sync impact of versioning", and the lead read Sumeet's own messages there before acting. Decision 7 has the words.

What changed: worldcrafter-x81a is dropped. worldcrafter-0e3x loses the conversion screen and shows the versions the log has recorded. worldcrafter-mnhn deletes the old data on open and keeps no reader for it. Criterion 5 now proves that removal harms nothing, and criterion 8 that no Git code remains.

Two things the answer left open, ruled by the lead in decision 7: a version the log never met goes with Git, and archived regenerations are left in storage until Sumeet is asked.

## 2026-12-23: all seven items merged

- Merged, in order: worldcrafter-psh6 (3c653cbf), worldcrafter-cphx (82a7066b), worldcrafter-2zwj (7508a922), worldcrafter-m1ro (56d32263), worldcrafter-yx9v (25cc1bda), worldcrafter-0e3x (500cb7da, `DB_VERSION` 13), worldcrafter-mnhn (0bfca293).
- Gemini ran out of quota after worldcrafter-cphx and Codex was out all along, so worldcrafter-2zwj onward were reviewed by Grok 4.6 alone. worldcrafter-0e3x and worldcrafter-mnhn each had a second Grok thread reading only for data loss. No item after worldcrafter-cphx had two labs.
- Four items had fixes that went past what their review saw. Each got a check outside Atelier's rounds before merging. Two of those checks found real breaks: a restore that left a passage alternative naming missing text (worldcrafter-m1ro), which turned out to affect live undo too.
- The rule that came out of it, now in the code as `app/src/undo/passages.ts`: after any write from outside the editor, no passage alternative names a block that isn't in the document.
- The replaced regeneration text is cleared from annotations but stays in the change log as the earlier value of that change. Sumeet asked for the copies to be deleted and for the log to survive; the log won. Removing it from the log would be a separate change.
- Deferred findings: five dropped as fixed before merge, four taken into worldcrafter-ouwz, worldcrafter-ulk3, worldcrafter-g3nh and worldcrafter-bmku.

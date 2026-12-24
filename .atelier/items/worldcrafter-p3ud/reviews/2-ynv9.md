---
schema: atelier.review
schema_version: 3
round: 2
commit: b07404c2b65680ea835f21e49c0649079b3d4d24
reviewers:
- thread:delegated-task:command%3Amcp%3Aac12a7a9-6c95-4ddc-80b3-a3bd6417c08c%3Adelegate-task%3Aa9c5dbf2-82b2-4bad-ae5b-fa0dc2822380
model: claude-opus-5-6
verdict: approve
created_at: 2026-12-24T18:07:28.074Z
---

## Summary

Both faults from round 1 are fixed, and I found no way for the new queue to stall sync. Nothing new needs fixing.

**The fixes.** `send` now goes by `onStored`, which `commit` calls only once the message is stored, so a refused message returns to the composer with its request edits. Discussion writes, sync, undo and restore now share `talkQueue`, so two messages can't take one number (round 1's finding 2). The Report now states the limit in round 1's finding 3.

**Whether the queue can stall**, by reading:

- Sync, undo and restore take `talkQueue` first and the story's queue last. A discussion's step only reads its topic and writes one batch. It takes no other queue and no hold on an editor, so there is no cycle.
- Model calls, context reads and network requests all run outside it.
- A step that throws or rejects becomes that step's error, and the next one runs.
- In the app, discussions, sync and undo all use `bible.storage`, so they share one queue.
- The trash check runs before the story's queue and refuses rather than waiting for a discussion.

**Whether the queue can stall**, by running a throwaway probe over the app's storage wrappers, the sync client and the Worker's code, with a 4-second limit on each step:

- Sync goes both ways in a world with no discussion.
- With a model call that never answers, sync, a rename and a restore all finish.
- After a callback that throws, a failed write and a rejected write, later writes and syncs finish.
- 200 rounds overlapping a send, a rename, a story save and syncs on both devices: no stall, no message lost, both devices the same.

Round 1's probe: of 250 sends during a sync, 10 were refused and went back to the composer, and none was lost. In 150 random runs, 644 messages were sent, none was lost and the devices always agreed. Its forced "race" case still overwrites a message, but only because it copies the storage object and so gets a separate queue, which the app doesn't do. The committed test of that race shares the storage.

With round 1's code put back, the two tests for the faults fail and the third passes, as the Report says.

At b07404c2, one after another: `bun run check` passes (5,675 tests, 0 failures), `bun run build` passes, and `bun run check:sync` passes. `check:sync` has no discussion in it. I did not try a discussion in a real browser.

## Finding 1: Important: A message disappears if another device's reply syncs in while it is being sent
Recommendation: no action
Was: 1-qbj2.1
Response: fixed in fde88805bb73ecc8db8c8540be2f2eb64a85b9d9
Now: fixed

`send` in `app/src/app/talk.ts:726` no longer compares message counts. Reproduced as in round 1, the text is back in the composer.

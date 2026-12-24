---
schema: atelier.review
schema_version: 3
round: 1
commit: 5465485a11668565d9b9081c1a6c5467a41ddf03
reviewers:
- thread:delegated-task:command%3Amcp%3A7b98c644-e032-42dd-9277-ee5de3cd1e30%3Adelegate-task%3A6d31c878-3896-47ee-a721-46be51a9cdae
model: claude-opus-5-6
verdict: changes
created_at: 2026-12-24T17:52:41.565Z
---

## Summary

Size of the change:

- **Complexity: low.** One condition in `rejoin` is widened, and the two previews follow it.
- **Value: high.** Without it a synced discussion can't be continued on another device.
- **Risk: medium.** It makes replies from another device arrive in a discussion for the first time, so code that assumed one device meets them.

The change does what its Goal says. One finding blocks: a message can disappear when a sync lands while it is being sent.

What I checked, at 5465485a:

- `bun run check` passes (5,672 tests, 0 failures), and `bun run build` passes.
- With the old `talk.ts`, the four new tests fail and the two older ones in the file pass. A reply on the other device fails with `no_session`.
- 150 random runs over the real sync client and Worker code, each of 14 sends, retries and syncs on two devices with 30% of model calls failing. 644 messages were sent, none was lost or doubled, and both devices ended the same every time. These runs didn't overlap a sync with a send. Finding 1 comes from doing that.
- The listed limit about both devices answering one waiting question. Only a model's answer is dropped, never the question or another message, so it doesn't block. If both answer before either syncs, both answers are kept.
- One device without sync, by reading: when the session is there, `rejoin` returns as before. The previews change only for a discussion with no session it can go on in, where they now show what a reply sends.

I did not try it in a browser.

## Finding 1: Important: A message disappears if another device's reply syncs in while it is being sent
Recommendation: fix now

`send` in `app/src/app/talk.ts:742` clears the composer, then decides whether the message was stored by comparing the discussion's message count before and after. If a sync brings in the other device's messages meanwhile, `take` rightly refuses with "This discussion changed. Open it again and retry.", but the count has gone up. So `send` takes the message for stored and doesn't put it back. The writer's text is then in neither the discussion nor the composer.

Reproduced with `createAppTalk`: with a sync landing in `beforeContext`, "MY WORDS" is gone from both. Without forcing the timing, on IndexedDB (fake-indexeddb) with a send started during a sync that brings in a reply, 11 of 250 messages were lost. The code in `send` is old, but before this change the other device's reply failed, so its messages never arrived.

What decides it should be whether this message was stored, not the count. `talk.send` already takes `onStored`, which is called exactly then. The same count decides whether the submitted request edits are cleared, so they are lost with it. A test should sync in a reply during the send and find the text back in the composer.

## Finding 2: Useful: A reply saved at the same instant as a sync can overwrite the other device's message
Recommendation: defer
Dropped by mcp:a74d37f6-8309-493e-a9ef-de12e71d1607: Fixed in round 2 (fde88805): discussion writes and sync share one queue; round 2 review confirmed it.

`commit` in `app/src/talk/talk.ts:523` reads the topic and then writes it with the next message number, in two storage operations. Sync waits in the story's and other queues (`inQueues`, `app/src/undo/undo.ts:856`), but discussions' queue isn't one of them. If a sync writes between the two, both messages get the same number, and the other device's question is overwritten here and then on every device.

I got this only by forcing a sync into that gap. It happened in none of the 250 unforced runs, and this change doesn't touch `commit`, so it doesn't block. It would lose writing without listing it, so it deserves an item: have discussion writes and sync wait for each other.

## Finding 3: Useful: Trying a question again on one device drops the answer still arriving on the other, even if the new try fails
Recommendation: defer

The question syncs while the first device is still being answered, and the second device then shows it as unanswered with "Go on". Pressing that gives the topic a new session (`rejoin`, `app/src/talk/talk.ts:1020`). Once that syncs, the first device's answer isn't added, even if the second device's model call failed. Reproduced: both devices end with the question and no answer. The Report's limit says this happens only after the other device has answered.

No message of the writer's is lost and the question can be asked again, so this doesn't block. The Report's limit should say it.

---
schema: atelier.review
schema_version: 3
round: 1
commit: 35e2ef21f0f55baec9470af4d648e3f326f04110
reviewers:
- thread:delegated-task:command%3Amcp%3A0b1ad94f-c89b-4340-a89a-380bfdff1f64%3Adelegate-task%3Ad0bf5d30-d9f6-4ea8-8b86-46d307adf42f
model: claude-opus-5-6
verdict: conditional
created_at: 2026-12-24T17:45:30.363Z
---

## Summary

No loss of writing, divergence, or harm to a writer without sync was found. Two small word and style fixes are asked for before merging.

- **Complexity: medium.** Turning sync on for a closed world is a new way to write in a world's storage, but it goes through the existing lock and sync client.
- **Value: high.** It is what Sumeet asked for after using the live site.
- **Risk of merging: low.** A failed first upload leaves the local world untouched, and the change can be reverted.

What was checked by reading the code:

- **The lock.** A closed world is changed under `worldcrafter:<id>:writer`, the same Web Lock `main.tsx` takes before it opens a world and holds while the page lives. A tab that may write therefore excludes the switch, and a browser without Web Locks is refused. The test uses a stand-in for the lock; it was not tried with two real tabs.
- **A failed first upload.** `turnOn` writes `on: false` and the row says why. The tests fail it at create, push, upload and finish, and the world opens and finishes later in each case.
- **Off, on again.** Turning off changes only the registry. The change log keeps recording, and what both sides wrote meanwhile arrives after the world is next opened.
- **The storage notice.** `onServer` is true only when storage says the first upload is finished, or after a whole sync. A probe that cut the first upload at `finish` kept it false.
- **Who is offered sync.** Closed rows offer it only when the account is `signed_in`, which only the API's own answer sets.

Run on this commit: `bun run check` (5,679 tests pass, 0 fail), `bun run build`, `bun run check:settings` (PASS) and `bun run check:sync` (passes). The item's screenshots, and the ones that run made, were read.

"Turn off sync" looking filled in some pictures is only the pointer resting on it: `synced-and-unsynced.png` and `conflict.png` were each taken just after a click there. "Turn on sync" is a real difference, in finding 2.

## Finding 1: Important: The sentence asking for consent to sync has lost the word "device"

Recommendation: fix now

`app/src/app/sync-words.ts`, `consent`: "Sync stores a world, its history and its discussions in your account, so that you can go on writing on another." Another what is never said, and the nearest nouns are "account" and "world". This is the only text that says what leaves the device before sync is turned on. "...so that you can go on writing on another device" fixes it.

## Finding 2: Important: Two worlds in the same state read differently in the one list

Recommendation: fix now

- **Words.** The open world's row says "Synced" and another synced world's says "On this device and the server" (`sync-settings.tsx`, `OpenWorldSync`; `worlds-settings.tsx`, `ClosedWorldSync`). One says how sync is going and the other where the world lives, so they look like two kinds of world. The Done when line asks each row to say where it lives. The closed row shouldn't say "Synced", since it can be behind. The open row could say "On this device and the server" with its status beside or under it.
- **Button.** "Turn on sync" is the white primary button in the open row and plain text in every other (`button-primary` in `sync-settings.tsx`, `button-ghost` in `worlds-settings.tsx`). It is the same action, so give it one style.

## Finding 3: Useful: A row can say a world is on the server before its first upload has finished

Recommendation: defer
Dropped by thread:delegated-task:command%3Amcp%3A7475b1fb-a9e9-447f-8002-63afbd04f314%3Adelegate-task%3Ab25c6915-40c5-42e7-b4e7-69d3ff5a56c8: Fixed before the merge in 28786f9f: the registry remembers an unfinished first upload, and the row says so.

`switchOn` (`app/src/app/sync-switch.ts`) records `on: true` as soon as the server has given the world an ID. Reproduced: turn sync on for the open world and lose the connection at the last step. The registry then says `on: true`, so once another world is open this one's row reads "On this device and the server", while the server lists no such world. The same happens when a closed world's second try is cut off by the page closing. After a failed try the row says "Sync is off on this device", and the open world's hint adds that "the copy on the server stays", though there is no whole copy.

Nothing is lost: the local world is whole, the storage notice still shows when it is open, and the upload goes on from there. The registry would have to remember whether the first upload finished.

---
schema: atelier.item
schema_version: 3
id: worldcrafter-avfl
title: Turn on sync, open a world on another device, and settle conflicts
status: approved
mission: worldcrafter-ezlm
labels: []
priority: high
blocked_by:
- worldcrafter-zgie
implementers:
- thread:delegated-task:command%3Amcp%3A1dc74a8f-fd83-4054-8baa-cf881ed93b48%3Adelegate-task%3A01d2d62d-27c6-4017-969b-2e3a9f45753a
ready: null
trivial: null
caused_by: null
created_at: 2026-12-23T05:20:03.141Z
---

## Goal

A writer turns on sync, opens the world on a second device and carries on, and doesn't have to think about it again. When something clashed they are told quietly and can settle it.

## Done when

Shrunk by the lead on 2026-12-24 to what a first trial with Sumeet needs. He called the work a prototype whose worth is unknown, so the shortest way to find out is to get sync in his hands. What left this item is in worldcrafter-aw8b.

- [x] Settings turns sync on for a world, after the Wiki migration has run. It says that the world, its history and its discussions will be stored on the server, and never sends keys or provider settings.
- [x] The world chooser lists the worlds on the server and opens one as a new local world, without touching any world already there. A world already on this device isn't offered twice. The name travels with it.
- [x] Sync runs as decision 9 says, in the writer tab only, one run at a time.
- [x] Changes arrive in open scenes and articles by the path worldcrafter-cphx built for writing from outside an editor. Unsaved typing is saved first and kept, and the next save records nothing. Fetching doesn't stop the writer typing.
- [x] No other open screen or form saves over what arrived. Where showing it live is more than a small change, the screen may reload its data or ask the writer to reload. Applying waits and tries again while text is generating or a document can't be saved.
- [x] A small status says synced, syncing, offline, signed out or needs attention. Local writing goes on in every case. If the API isn't set up on this site, sync isn't offered.
- [x] Conflicts are listed in one plain place. Each shows both texts and offers to keep this one or take the other. Undoing "take the other" leaves the taken text in place or listed (finding `1-ihoq.3` of worldcrafter-zgie: today it is only in the log). The list says that a dismissed conflict can come back (decision 16's known limit). Sumeet decides how this screen reads: the Report shows a screenshot, and the wording stays easy to change.
- [x] Sync can be turned off on a device. The local world stays, and the app says that the server copy stays too.
- [x] One local Chromium trial passes at 1,400 pixels, with two browser profiles syncing through a local Worker started and stopped by the script. `docs/rebuild/sync.md` describes what was built.
- [x] Applying what a sync received holds every queue an undo holds (trees, outlines, timelines, World entries and story), and an undo holds off a sync the same way. A test lands a sync in the middle of an undo, and one lands an undo in the middle of a sync, on memory and IndexedDB storage: no received text and no undone part is lost. Today the first loses the received text from the document (worldcrafter-jy7w's Report).
- [x] Two log fetches can't run at once on one world, or a second one does no harm: today two overlapping `fetchLog` calls on a bundle that spans pages make the first fail with a rolled-back storage error (worldcrafter-jy7w, finding `2-4ut6.3`).
- [x] `cd app && bun run check` passes.

## Scope

In: sync of the version the world is on when it is turned on. If the writer switches to another version, sync pauses and says so until worldcrafter-9xrl. Sessions and requests that haven't arrived say so (worldcrafter-qzzq).

Out: seeing or undoing another device's changes in history (worldcrafter-m2op).

## Report

A writer can now turn sync on in Settings, open the world in another browser from the world chooser, and write in both. Changes go both ways, also into a scene that is open. When both devices changed the same paragraph, Settings lists the two texts, and either choice can be undone. No site offers this until `worldcrafter-zcsu` binds a database: `wrangler.jsonc` is untouched.

**For Sumeet to judge: [the list of clashes](screenshots/sync-conflict.png).** Every word on these screens is in `app/src/app/sync-words.ts`. The others: [the offer](screenshots/sync-offer.png), [the chooser](screenshots/sync-chooser.png), [after settling](screenshots/sync-settled.png), [offline](screenshots/sync-offline.png), [turned off](screenshots/sync-off.png).

### What else changed

- **An undo no longer loses text that a sync brings in the middle of it.** Applying a sync waits in every queue an undo waits in.
- **Two log fetches at once both finish.** They now run one after the other for each world.
- **Undoing "Use this one" lists the taken text again** (finding `1-ihoq.3`), and redoing settles it again.
- **Saving a beat writes only the fields that were typed in.** It used to write all of them, and so would have saved over another field that had arrived.

### Known limits

- What arrived waits while a form, title or beat here has unsaved words, or text is being generated. The status says which. This device's own changes wait with it.
- The world's name travels when a device opens the world. Renaming it later doesn't reach the others.
- Only Main syncs. On another version, sync says that it is paused.
- The requests and agent sessions behind AI text don't sync (`worldcrafter-qzzq`). Settings says so. On another device, a discussion that depends on one can be read and says why it can't go on.
- A clash that was settled can be listed again (decision 16). The list says so.
- Sync is offered only to somebody signed in, because only a working API says who that is. A signed-out writer signs in under Settings, Account, and the chooser and Settings then offer sync. A world that has synced here keeps its section and its own sign-in button.
- On a site without the API, opening the world chooser makes one request to `/api/account`, as Settings already did. Nothing is shown for it.
- Where Cloudflare Access stands in front of a site without the API, as on the live site, Settings, Account offers a sign-in that ends in an error. It did so before this item.

### What was run

| Check | Result |
|---|---|
| `cd app && bun run check`, on top of `origin/master` at `bbe6f86e` | exit 0, 5,657 pass, 0 fail (after the round 1 fix) |
| `bun run check:sync` (new): two Chrome profiles at 1,400 pixels, over the built app | passes: opened, written on both, a clash settled, undone and settled, turned off |
| `bun run check:undo` and `bun run check:settings`, on a server without the API | PASS, PASS |
| `bun scripts/sync-trial.ts memory 5000 60 60` | nothing lost in 60 seeds |

`app/src/app/sync.test.ts` runs the whole app on two devices and covers waiting, being offline or signed out, turning off, other versions and the clash. With the queues and the fetch order taken out again, the tests for a sync in the middle of an undo and for two fetches fail. The test for an undo in the middle of a sync passes either way, because storage already refused that write.

### Unproven

- The trial runs the Worker's own code and SQL inside the script, over SQLite. It wasn't run in `workerd` or against D1 this time, and never behind Cloudflare Access.
- An open World article takes the same path as an open scene, but only a scene was tried.
- No phone, Safari, touch or narrow window was tried (`worldcrafter-aw8b`).
- The first upload of a large real world was not timed.

### Responses

- 1-4pee.1: fixed in db6f57e61be53b7c70191989ee7af03490e94bb5

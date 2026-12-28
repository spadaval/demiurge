# Sync between devices

One writer moves between a laptop and a phone. Each device keeps the whole world in its own IndexedDB and works offline. A Cloudflare Worker keeps every synced world in one D1 database and passes on what each device wrote, with its history.

**Only https://demiurge.spadaval.com is set up for it** (`env.ink` in `app/wrangler.jsonc`). Anywhere else the API refuses every request and the app shows nothing of sync. What a first trial can do without is `worldcrafter-aw8b`.

## Pieces

- `app/src/sync/protocol.ts`: what a device and the Worker say to each other, with the checks both sides make.
- `app/src/sync/client.ts`: `turnOn`, `openWorld`, `fetchLog` and `syncWorld`, over a `StorageAdapter`. `transport.ts` reaches the Worker with `fetch`, `bundle.ts` packs log entries, and `device.ts` keeps the browser profile's ID.
- `app/src/sync/combine/`: how two devices' changes become one world. `merge.ts` and `conflicts.ts` hold the rule, `rebase.ts` applies it to the log, and `stored.ts` turns the answer into one storage write.
- `app/src/sync/conflicts.ts`: what clashed, and how the writer ends it.
- `app/src/app/sync.ts`: when the open world syncs, what it waits for and how it reaches the page. `sync-settings.tsx` is the screen and the sidebar's icon, and `sync-words.ts` holds everything they say.
- `app/src/storage/sync-store.ts`: what a device keeps for sync, and the writes that change it (`storage.sync`).
- `app/src/sync/bodies.ts` and `app/src/worker/bodies.ts`: the requests and agent sessions, which go apart from everything else ("Requests and sessions").
- `app/src/worker/`: `index.ts` routes requests and serves the static app, `access.ts` checks the Cloudflare Access token, and `worlds.ts` holds the SQL of the worlds. The schema is `app/migrations/`.
- `app/src/worker/proxy.ts` and `app/src/llm/proxy.ts`: the optional inference proxy, below.

## How a change travels

What travels is the change log ([history](history.md), "The change log"). Every write is already recorded there with who made it and why, and the other device keeps the entries as they were made.

A world on the server has a **revision**, a number that goes up by one with each push. A **push** carries one device's next entries, and every record they changed as they left it. It names the revision it was built on.

1. **Pull** every push after the revision this device last agreed with. If this device has unsent entries too, combine the two. Apply the result in one transaction.
2. **Push** this device's unsent entries, built on that revision.
3. If the server refuses, because another device pushed meanwhile, go back to 1.

The server takes a push only if its revision is still the newest and its first entry follows the last one the server holds for that device. The push then lands whole or not at all. So the server's log is one line, and no push was made without everything before it in view.

D1 has no transaction that lasts over several round trips. Both conditions are therefore part of the SQL batch that writes the push: when one fails, the new row's revision is null, the column refuses it, and D1 takes the whole batch back.

For the same reason, everything one answer says is read in one batch. Read in two, a push landing between them could leave a record out of a page without anyone noticing.

The records a device sends and those it applies are both worked out by replaying log entries over the records it last agreed on (`advance` in `client.ts`). That is why the log and the records can't come to say different things.

**When an answer is lost**, the device doesn't know if its push landed, and doesn't guess. The next pull brings the push back, the device recognises its own entries, and counts them as sent. Until then nothing it keeps has moved.

**Clocks order nothing.** `at` in an entry and `updatedAt` in a record travel as data.

## Combining

The device that syncs second combines, once, and every other device takes the result as written. The unit is a part of a record (`splitRecord` in [history](history.md)): a paragraph, a title, a field.

| Both devices, since they last agreed | Result |
|---|---|
| Changed different parts, or made the same change | Everything stays, and nothing is listed |
| Changed the same part | The combining device's text stays in place, and the other is listed |
| Added, removed or moved items in one list | All of it applies. If both moved the same item, the combining device's place wins, and that isn't listed |
| One edited what the other deleted | It stays, with the edit, and the deletion is listed. What the other had written in it before deleting it is combined too |
| Both replied in one discussion | Every message stays, the combining device's after the other's |

**The unsent entries are rewritten.** They become the changes that lead from the server's state to the combined one, as Git's rebase does, and keep their names, times and authors. So each `before` is what stood there, undoing the later of two clashing edits brings back the other device's text, and every state in the log is one the app can load. An entry with nothing left to say stays, empty. If the push is refused again, the same entries are rewritten again.

**What is deleted keeps what it last said.** The server and each device's agreed records mark a deleted record and keep its contents, forever for now. So a deletion is merged like any other change, by two separate questions: what a part says, and whether it is there. Nothing outside sync sees a deleted record.

**Deleting a document says nothing about its texts.** If another device's edit keeps it, a paragraph that was typed and then deleted with it is listed when both devices changed it, and stays in place when only one did. If both deleted the document, what is listed about it stays listed, in case a third device keeps it. Such a conflict can only be dismissed until the document is back.

**Undoing a deletion that was already sent** says only that the thing is there again. What another device wrote in it meanwhile stays in place.

Decision 16 of mission `worldcrafter-ezlm` has the reasons.

**Two devices can nest two events in each other.** Each change is fine alone, and they are different records, so both stay and nothing is listed. The story still loads: whatever reads it opens the loop at the same event on every device ([story time](story-time.md), "Events and happens-before"). A parent the other device deleted is read the same way, as no parent. The world's eras are one part, so if both devices changed them, one list stays whole and the other is listed.

**A scene's beats are combined with the scene.** Each beat is a story record, and `Scene.beats` is their order, joined item by item like the scene order. Two devices that add or move beats apart end with one order, and no list is ever a conflict. A beat that one device deleted and the other edited stays, and is in the order.

Beats from before they were records are in the annotation of the scene's document until a write moves them ([history](history.md), "Beats"). When only one side of a merge has moved them, `app/src/sync/combine/beats.ts` first reads the other side's changes as changes to the records. So a beat deleted after the move doesn't come back with an older annotation, whichever device syncs first, and an edit an older build made to one goes to its record. It goes to the scene that the moved annotation names, also when that device has linked the scene to another document since.

**If the combined world wouldn't load**, `syncWorld` answers `cannot_combine` with the records that clashed, and neither side changes.

The three-device test runs random edits, syncs and failures over the real storage and the Worker's code, and compares what is left with what was written. `bun run check` makes a short run. After a change to the rule, make long ones:

- `bun scripts/combine-trial.ts <first seed> <seeds> <steps> [deletions]` tests the rule alone.
- `bun scripts/sync-trial.ts <memory|IndexedDB> <first seed> <seeds> <steps> [deletions]` tests it on storage.
- `bun scripts/trial-sweep.ts <rule|memory|IndexedDB> <first seed> <seeds> <steps> [deletions|beats|rules] [processes=N]` tests either, goes on past a failure and lists every seed that failed. The two above stop at the first and cut it down to the steps it needs.
- `bun scripts/trial-sweep.ts moved <first seed> <seeds> 14 [links]` tests beats as they become records: devices change one scene's beats, some of them as builds did before the move. With `links` they also link the scene to another document and back. The other runs begin with a scene whose beats are records and a document whose beats never will be. Run it after changing `app/src/story/beats-migration.ts` or either `beats.ts`.

With `deletions`, devices do little else than delete what others write in, which is where the rare faults have been. Seeds 1 to 20,000 of the rule take a few minutes, and a fault that loses a text can need all of them to show.

## In the app

**Settings, Worlds** lists every world and turns sync on or off for each, after saying what will be stored on the server. For the open world it also says how it is going, has Sync now and lists what clashed. Turning sync on is offered only to somebody signed in, and the server's worlds are listed only for them. That is the one answer only a working API gives: Cloudflare Access can stand in front of a site that has none, and sends everybody to sign in. An icon in the sidebar says the same in short.

**A world that isn't open** is turned on from its row (`ServerWorlds.turnOn`, `app/src/app/world-management.ts`). It takes the world's writer lock, does what opening the world would do to its storage, and sends it with the steps the open world uses (`app/src/app/sync-switch.ts`). A world open in another tab is refused. If the upload fails, sync is off for that world, the row says why, and turning it on again goes on from where it stopped. If the page closes during the upload, it goes on when the world is next opened. A world syncs only while it is open, so what was written before sync was turned on *again* goes up then.

**The storage notice** at the foot of the page is left out once the server holds a whole copy of the open world and keeps it up (`SyncView.onServer`).

**A sync runs** when the world opens, when the page comes back into view or the network returns, 3 seconds after a save, every minute while the page is in view, and on Sync now. Only the tab that may write runs it, one at a time.

**Fetching holds nobody up.** Only applying does, for as long as the write takes: open documents are saved and held (`Workspace.writeOutside`), the write waits in every queue an undo waits in, and then the editors and lists show what arrived. The next save of an open document records nothing.

**Applying waits**, with the reason in the status, while anything here would later save over what arrived: text being generated, a form, title or beat with unsaved words, or a document that can't be saved. It tries again every 5 seconds. This device's own changes wait with it, because a device sends only on top of what it has taken in.

**The world chooser** has the server's worlds that aren't on this device in the same list as the others. Choosing one makes a local world from it and opens it. All of it is downloaded before anything is made here. The registry remembers which world on the server each local one is ([registry](world-registry.md)), so none is offered twice.

**Turning it off** is for one device. Nothing is sent or taken in there until it is turned on again, which goes on from the same place.

## Model settings

A world's providers with their API keys, each role's models, guidance and samplers, and the agent's instructions and step limit go with it, so a second device needs no setup.

**They are one record**, `agentRecords/story-identities/settings/models` (`MODEL_SETTINGS_KEY` in `app/src/storage/change-log.ts`, which says why there). It holds the whole set. If two devices changed it while apart, the set of the device that syncs second wins, whole. No conflict is listed, since that would show a key. History doesn't list changes of it, and undo and restoring an earlier moment leave it alone.

**Each device goes on reading its own copy**, in the browser's `localStorage`. `app/src/generate/shared-settings.ts` writes what was changed here to the record before each sync, and takes over what the record says after it. The settings there are written only through `settings-keys.ts`, which marks every change, because the record takes the place of what isn't marked. A world that never synced has no such record. On another worldline than Prime, a change waits for Prime to be opened again.

**Two devices that were both set up before this was built** each have settings and no record. The first to sync puts its own there, and the other takes those in place of its own.

**The keys are plain text in the server's database**: in `records`, and compressed but not encrypted in `bundles`, where earlier keys stay with the rest of the log. Only the sign-in protects them. Whoever can read the database or an export of it can read them. Replace a key at its provider if an export gets out.

Anyone added to the site's sign-in list has an account of their own. They see only their own worlds, and so only those worlds' keys.

**No file has them.** `serializeWorldFile` leaves the record out of every backup, with its history, and out of what `sync-server.ts restore` writes. `sync-live.ts record` says only that it is there and how long it is, and `mend` refuses it.

## Requests and sessions

What was sent to a model, and the agent sessions, are far larger than the writing they explain. The log only names them ([history](history.md)), so they travel apart from it. Their **bodies** are in an R2 bucket, `demiurge-requests`, bound to the live Worker as `REQUESTS`. D1 keeps the list.

**Sending.** After each sync that worked, the device sends the bodies its own entries name, as they are now (`sendBodies`). Only entries the server already holds count, so a body never comes before its writing. What was there before sync was turned on goes after that. A body that changed is named by the log again and sent again in place of the old one. A discussion's session is kept in pieces for this reason ([the story agent](story-agent.md), "Sessions in pieces"): a model call adds one step, and only that step and a head of a few hundred bytes are sent. Nothing waits for any of this, and if it fails the sync still counts as done. It is tried again a minute later at the earliest, or at once with Sync now, from where it stopped. Settings, Worlds says when some are still to go.

**Opening one.** Other devices know of a request or session from the log, and fetch it only when the writer opens it (`readingBodies`). There is no copy of the server's list on a device. If it can't be shown, the page says why. If the server doesn't have it yet, the page names the device that has: its browser and system, such as "Chrome on Android", which each device tells the server once per visit.

**One device writes a session.** What is fetched is shown and never stored, so `requests` and `agentRecords` on a device hold only what that device wrote. A session that isn't there can't be gone on with, and a reply starts a new one from what the discussion says ([talk pages](talk-pages.md)). The server files each body under the device that sent it, so two devices can't write the same one there either.

**Format.** A body is gzipped JSON: `{ "format": 1, "record": … }`, with the record as storage has it. The format is 2 for a piece of a session and 1 for everything else. Builds up to `c84bbb1a` read only 1, so they show the discussion, and their Request says "Another device wrote this with a newer Demiurge." Sessions they sent still open here. `bun scripts/sync-builds-trial.ts <the other build's dist>` tries this build and another one on the same world. Run it after changing what is sent. `PUT` and `GET /api/sync/body?world=…&device=…&collection=…&key=…` carry one each. The Worker checks that the world belongs to whoever asks and passes the bytes through as a stream, without opening them. In the bucket it is `<world>/<collection>/<device>/<key>`, each part URL-encoded. The row in `bodies` is written after the object, so whatever is listed is there.

**At most 10 MB each**, compressed (`MAX_BODY_BYTES` in `app/src/sync/protocol.ts`). The Worker answers 413 to a longer body, or one that doesn't say how long it is, before it reads any of it. The device doesn't send a longer one: it stays there, and the others go. The largest body in the measured days below is 0.1 MB, for a model set to 32,000 tokens. A full context of a million tokens takes 1 MB in English and 2 MB in Chinese.

**A session in pieces** is shown once all of them are there. Its head says how many settings, runs and steps it has, and a step says how many messages had joined it. Until then the page says which device still has the rest.

**What doesn't go:** the state of the library that runs a session (`<id>/state/…`), which is of no use elsewhere and can be made again from the pieces, and marks of the agent's changes that the writer dismissed, which are about the device's own changes. Suggested changes to the World go up like sessions, but no page on another device lists them yet, so they are accepted or declined where they were made.

**Known limits:**

- A page of a story tree has one request, which writing the page again replaces. If two devices each wrote the same page, each shows its own request.
- After a browser profile is copied, both copies hold the same sessions and can go on with them. Each copy's own are kept on the server, and a third device shows the ones sent last.
- A world's backup has only the requests and sessions of the device it is made on.

## Conflicts

A conflict is a record, so it travels, is recorded and reaches a new device like any other. It is an annotation of the kind `sync_conflict`, about the document it is in, or about `""` for any other record. Its ID is made from the place it is about, so a place never has two. It stays when all its texts are settled, and then no reader lists it.

| Field of `data` | |
|---|---|
| `collection`, `key` | The record |
| `unit` | The part of it, several that only make sense together joined by `+`, or null for the whole record |
| `texts` | The other texts, oldest first. Each is a `value`, or `gone` for a deletion. `from` names the device and change it came from, or for a merge of two worldlines the worldline and the merge, and `ended` says how it was settled: `taken`, `dismissed`, or `gone` for one dismissed while the place itself was deleted |
| `kept` | The text that was in place when `texts` were last listed, in the same form. What is in place now is the record's to say |

`listConflicts` gives the texts still to settle, and `settleConflict` settles them, by putting one in place or by dismissing them. That marks each text as ended, on every device. Editing the place doesn't. The same words written by another change are another text. If one device takes a text while another dismisses it, the text is taken. If one then lists it again, it is listed on both. If two devices take different texts, that is a new conflict.

A settled text is listed again if:

- it was dismissed while the document or passage it is about was deleted, and that is back;
- it was settled because it stood in place, and another device that hadn't heard has something else there;
- a later combination leaves the same text of the same change out again.

A listed text also goes off the list when another device writes over it where it stood, since nobody wants it any more. The same goes for a listed deletion once what was deleted is put back. Putting back a passage says that of the passage alone: if another device had deleted one of its alternatives, that stays listed.

**Known limit:** whether a text that was written over stays listed can depend on who syncs first. Say one device writes a paragraph and then writes over it. A second had listed the first text, dismissed it, and by undoing its own edit has it in place. A third still lists it. If the second syncs first, it lists the text again, and the third then takes it off without its writer having settled it. All devices end up the same, and what goes is a text that was written over by someone who saw it (seed 18747 of the rule, with deletions).

Now and then one returns for no such reason, which loses nothing. The three-device test counts those and names their seeds, and doesn't fail on them.

Undoing a change that took a text lists that text again, and redoing it settles it again, unless the paragraph has been written over since: then the text stays listed. Emptying Trash leaves these records alone, and so does undoing any other edit. A restore, Use as Prime, or undoing one of those or a merge settles nothing either. It lists a settled text again where it takes that text out of its place ([Worldlines](history.md#worldlines)).

## What a device keeps

All of it is in the world's own IndexedDB, so it moves in the same transaction as the records and the log.

| Kept | Moves when |
|---|---|
| The **agreed revision**, the newest whose changes are in this device's records | Received changes are applied, or a push of this device's is known to have landed |
| The **agreed records**, as they were at that revision, with deleted ones and what was deleted from the others | With it |
| **Sent up to**, the last of its own entries known to be on the server | A push is known to have landed |
| Which entries each revision holds, for the order of the whole log | With the entries |
| How far the first upload or the first download of the log has got | With each part of it |
| How far the bodies of requests and sessions are sent (`BodyProgress`) | By itself, after each few |

Entries from other devices are stored beside this device's own under their own device's ID. The readers in `storage.history` go on listing this device's changes only. `storage.sync` gives the others, until `worldcrafter-m2op` lists them together.

If something is written on the device while a pull is on its way, storage refuses the pull's transaction and the sync starts again from what is there. If anything received can't be stored, none of it is.

## Turning sync on

The server gives the world a new ID. The local one can't be used, because every browser's first world is called `default`.

The device sends the whole log so far, including the full state each `start` entry keeps, and then the current records. The last request marks the upload as finished, and only then can other devices see the world. An upload can stop anywhere: turning sync on again asks what the server holds and goes on from there. The device's own token makes sure that it is the same world and not a second one.

Writing can go on meanwhile. The upload is of the log as it stood at the start, and the rest goes with the next sync.

## Opening a world on another device

The current records come first, into a new local world, and the writer can write and sync from then on. The log follows, oldest first. Each page is stored as it arrives, so this can stop and go on later. Until it is complete, `storage.sync.state()` has a `log` place. Only one fetch of a world's log runs at a time.

If another device pushes while the records are downloading, the pages would mix two revisions, so the device starts them again.

## A copied browser profile

Copying a browser profile gives two devices one ID, and both number their next entry the same. The device that pulls second finds an entry with its own ID that it didn't make. It then takes a new ID for everything it hasn't sent. What it had sent keeps its name, because the server and other devices have it under that one. Numbers go on from where they were, so the entry after `old/41` is `new/42`, and its first push says which entry it follows.

If both profiles have unsent work, it is then combined as it is for any two devices.

A browser that opens a world whose entries on the server already carry its ID, for example after its storage was cleared, also takes a new ID for that world. It asks what the server holds after it has read the records, so that a push under its ID in between can't be missed.

## On the server

`app/migrations/` is the schema and explains each column.

| Table | One row for |
|---|---|
| `people`, `sign_ins` | A person, and an address that leads to one |
| `worlds` | A world: its owner, name and newest revision |
| `pushes` | A push: its revision, the device, and its first and last entry |
| `bundles` | The entries of a push, compressed. The server never opens them |
| `records` | A record as it is now, or as it was when it was deleted, as plain JSON |
| `bodies` | A request or an agent record in the bucket: who sent it, its size, and the newest push at the time |
| `devices` | What a device is called |

### Reading the records

Anything that reads `records` later, such as publishing or MCP, has to know three things.

**A deleted record is still there.** Its rows have `deleted` set to 1 and hold what it last said. Leave them out.

**A long record is in several rows.** D1 allows 2 MB in a row, so text longer than 500,000 UTF-16 units is cut into rows numbered by `part`, from 0. Join the `body` of all rows with the same `world`, `version`, `collection` and `key`, in the order of `part`, and only then parse it. One row alone may not be valid JSON. No cut falls inside a surrogate pair. `bundles` are cut the same way.

```sql
SELECT collection, key, body FROM records
WHERE world = ? AND version = 'main' AND deleted = 0
ORDER BY collection, key, part
```

**Pages can mix revisions.** Read `rev` from `worlds` in the same batch as each page, and start again if it changed.

A world whose `finished` is null is still being uploaded and isn't complete. The records can always be made again by replaying the log. `bun scripts/sync-server.ts check` compares the two ("Restoring a world from the server's log").

### What fits

Nothing in a world is too long to sync. Pushes, pages and parts of the first upload are cut by size, and each holds at least one entry or record, however long. The one limit left is on a single entry with all the records it changed, which travel in one request: that has to fit in a Worker's 128 MB of memory, more than once over. A year's whole world is 4 MB. A batch counts as one query towards the 50 that plan allows a request.

## Accounts

**The app is open, and only `/api/` needs somebody signed in.** Anyone can load the app, try the demo and write on their own device. An expired sign-in stops syncing and never writing.

Cloudflare Access does the signing in, by a code sent to an email address or with Google. It keeps the list of who may, so there are no passwords here. The Worker also checks Access's signed token itself (`Cf-Access-Jwt-Assertion`: RS256 signature against the team's keys, audience, issuer, expiry), so the `*.workers.dev` URL can't be used to skip Access.

**A person is an ID the server makes**, and what is stored belongs to that ID (`people`). `sign_ins` says which person an address leads to, and the first request from a new address makes both. An email address can change, and can be given to somebody else, and neither moves a world. Access's own user ID (`sub`) won't do: it changes when somebody is removed from the team and added again.

When somebody's address changes, change the row, before they sign in with the new one:

```sql
UPDATE sign_ins SET email = 'new@example.com' WHERE email = 'old@example.com'
```

For anyone else, every request about a world answers 404, the same as for a world that doesn't exist. A token without an email, such as a service token's, is refused, for the inference proxy too.

| Address | What it does |
|---|---|
| `GET /api/account` | Says who is signed in. Settings asks it, and shows Account only if there is something to say |
| `/api/sign-in?to=<page>` | A page to go to. Access asks who it is, and the Worker goes back to `to`, which has to be a page of this site |
| `/cdn-cgi/access/logout` | Access's own. It ends the person's session everywhere |

Reloading the app doesn't sign in, because the app isn't behind Access. Go to `signInUrl` (`app/src/account/protocol.ts`).

Until `ACCESS_TEAM_DOMAIN` and `ACCESS_AUD` are set, the API refuses every request with 503. It does the same for sync and accounts while no database is bound as `DB`, while its schema is older than the build, and while `SYNC_OFF` is set. The app then shows neither Account nor Sync. With Access in front of it, Account still shows a sign-in, because Access answers before the Worker does.

## What it costs

`bun run measure:sync` measures this. Pages in headless Chrome write three days of the heavy year that `measure:history` uses, and sync after every save, which is as often as a device could. The server is the Worker's own code over SQLite. The year is the average day times 300.

| A year of heavy writing | |
|---|---|
| Server storage for the log and records | 112 MB, of the 500 MB D1's free plan allows |
| Pushes | 86,000 |
| Rows written on the busiest day | 2,100, of 100,000 a day. D1 counts index rows, and one save writes 7 |

| One save | |
|---|---|
| Sent | 10 KB at the median, 16 KB at most. Most of it is the whole scene, about 2,000 words |
| Time for the whole sync | 15 ms, with the server on the same machine |

| A new device, at the end of that year | |
|---|---|
| Current records, before writing can start | 3.8 MB in 6 requests, or 0.9 MB as Cloudflare compresses it. 0.2 s here, and about 1 s at 10 Mbit/s |
| The log, in the background | 70 MB. About 4 minutes here, and a minute of download at 10 Mbit/s |

Stored requests and agent sessions aren't in these figures ("What requests and sessions cost"). A `start` adds one compressed copy of its worldline's records.

Most of the log's size is that each save is a bundle of its own. A day's entries compress about 17 times when taken together, and here the log is little more than half its size on the device, so syncing less often would shrink it.

The free plan allows a Worker 10 ms of CPU for a request. Here the Worker's part of a push took 0.5 ms at the median, and the largest request of the first upload 11 ms, database included. Cloudflare's machines will differ, so `worldcrafter-3ajr` should look at the first upload of a real world.

Figures from 2026-12-23, on a 12-core Linux desktop that was busy with other work, so the times are on the high side.

### What requests and sessions cost

They would take more than the free database holds, so they are in a bucket, whose free plan holds 10 GB. A heavy year takes about 340 MB of it: the third column below, less the quarter that base64 adds. The list takes D1 one row, and one row written, for each body sent. `bun run measure:requests` measures the sizes.

| A year, 300 heavy days | Records | On the device | Each compressed alone | With repeats said once |
|---|---|---|---|---|
| Requests for prose | 14,400 | 1,082 MB | 307 MB | 55 MB |
| Steps of a discussion, one for each model call | 19,500 | 101 MB | 48 MB | 39 MB |
| Messages of a discussion, with their context | 6,000 | 157 MB | 50 MB | 27 MB |
| The rest of a session: start, prompt and head | 3,600 | 12 MB | 7 MB | 7 MB |
| The library's state, never sent | 156,600 | 263 MB | 0 | 0 |
| Suggested changes to the World | 600 | 147 MB | 47 MB | 46 MB |
| All | 200,700 | 1,763 MB | **459 MB** | **174 MB** |

The last two columns are base64 text, as the database would keep them. With the 112 MB of the log and records the total would be 571 MB, or 286 MB with repeats said once, and D1's free plan allows a database 500 MB.

Discussions take 105 MB of it. They took 537 MB while each step held the whole conversation so far (`c84bbb1a`, measured by the same script).

**Repeats said once** means that a long line already sent for the same session, or in an earlier request of the same document, is sent as a number. Each request for prose holds most of the one before it, too far apart for gzip to notice. No code does this yet except the measurement.

**A long discussion** sends no more for a late message than for an early one. In one of 120 questions, 40 times what the model's window holds, with 401 model calls and 118 summaries:

| | |
|---|---|
| Sent for a model call, first quarter and last quarter | 1.6 KB and 1.5 KB, 8.4 KB at most |
| Sent for a question, with its context | 4.6 KB |
| Sent for all of it | 1.4 MB, or 5.7 MB if each step held its whole request |
| On the device | 10.8 MB, of which 6.1 MB is the library's state |

**A heavy day is a guess**: 40 requests for prose, 8 of them edited before sending, 4 discussions of 5 questions with 3 model calls each, and 2 texts processed into suggested changes, for a model set to 32,000 tokens. Nobody's real use has been measured. The size goes up and down with these numbers. The world has 100 people, and a scene, an event and a fact for each day so far. The days are 10, 150 and 290, and the year is their average times 300. The app's own code builds every record. The words are drawn at random, which compresses worse than prose.

Figures from 2026-12-24.

## Tests

`app/src/worker/testing.ts` runs the Worker in the test's own process, with `bun:sqlite` in place of D1, the real migrations, and D1's limits on row length and bound values. `app/src/sync/client.test.ts` carries worlds between devices through it, and `app/src/app/sync.test.ts` does it with the whole app on both. `bun run check:sync` does it in two real browsers, over the built app.

On 2026-12-23 the same Worker code, migration and client also ran against D1 in `workerd`, Cloudflare's own runtime, on this machine: a first upload with a record of 2.8 MB, 1,500 deletions in one push, five pushes racing for one revision, and a second identity. It behaved the same. That was tried by hand and isn't part of `bun run check`. On 2026-12-24 `sync-live.ts` and `sync-server.ts` ran the same way, against D1 in `workerd` with the schema `wrangler d1 migrations apply --local` made. Bodies of up to 20 MB went through R2 and D1 there on the same day, and came back the same.

## Deploying

Pushing `master` deploys. How isn't in this repository: a build connected to it in the Cloudflare account does it. All commands here run from `app/`, and those with `--remote` or `--env ink` need `bunx wrangler login`.

**Apply migrations before the push.** A deploy doesn't apply them.

The bucket has to exist too: `bunx wrangler r2 bucket create demiurge-requests`, once. It was made on 2026-12-24.

1. `bunx wrangler d1 migrations apply demiurge --env ink --remote` applies the files of `app/migrations/` that the database doesn't have. To try it first on a database on this machine, use `--local` in place of `--remote`.
2. `bunx wrangler d1 migrations list demiurge --env ink --remote` should then say there are none to apply.
3. Merge, and push `master`.
4. Check the site:
   - `curl -sI https://demiurge.spadaval.com/` answers 200.
   - `curl -sI https://demiurge.spadaval.com/api/account` answers 302 to `long-hat-1f11.cloudflareaccess.com`.
   - Signed in, `/api/account` shows your address. A 503 there names a migration that is missing. One that only the requests and sessions need shows in step 2 alone.
   - With the network off, the site still opens after a reload.
   - The old `worldcrafter` Worker answers `/api/account` with 503.

**If the push goes first**, nothing breaks. The Worker answers 503 to whatever needs the missing migration (`app/src/worker/schema.ts`), and that goes on by itself once it is applied:

- Without `0003_bodies.sql`, writing goes on syncing. Only requests and sessions wait on their devices.
- Without an earlier one, sync and accounts stop, and the app carries on locally.

**A new migration** has to leave the Worker that is live working, because it is applied before the new one. Add columns and tables, and don't rename or drop any. Put its name in `WRITING_MIGRATION` or `BODIES_MIGRATION`, whichever part needs it; a test fails until you do.

**Never add a database binding without its `database_id`**: `wrangler deploy` makes a new database for one. `app/src/worker/config.test.ts` checks this.

**Going back.** The first deploy with sync also deletes the unused Durable Object class `SyncWorld`. Cloudflare doesn't roll a Worker back past such a step, so neither the dashboard's rollback nor `wrangler rollback` reaches an earlier version. Revert the commit and push instead, but keep the `migrations` lists and leave `SyncWorld` out. To stop only sync, use the switch below.

### Turning sync off for everyone

```sh
echo 1 | bunx wrangler secret put SYNC_OFF --env ink    # off
bunx wrangler secret delete SYNC_OFF --env ink          # on again
```

This needs no push, and later deploys keep it. While it is set, the Worker answers sync and accounts with 503 before it reads the database. A world that syncs says that sync is turned off on the server, keeps its changes on the device and tries again every minute. A world that doesn't sync shows nothing of sync. The database keeps everything.

To try it, set it, press **Sync now** in the test world, write something, unset it and press **Sync now** again.

**Only the requests and sessions** are turned off with `REQUESTS_OFF` in the same way. Writing goes on syncing. Devices keep what they haven't sent and send it once it is on again, and opening a request from another device says that the server doesn't give them out. The Worker does the same if the bucket's binding is taken out.

### Restoring a world from the server's log

The log on the server is enough to make a world again, as it is now or as any revision left it. It works with sync turned off.

```sh
bunx wrangler d1 export demiurge --env ink --remote --output ~/sync-dump.sql \
  --table worlds --table pushes --table bundles --table records
bun scripts/sync-server.ts check ~/sync-dump.sql
bun scripts/sync-server.ts restore ~/sync-dump.sql <world> ~/restored.json [revision]
```

`check` lists every world with its ID and newest revision, makes each again from its log, and names every record that the `records` rows have differently. It exits with 1 if there are any. `restore` writes a file for the world chooser's import, which makes a new world on the device. The file has the text and the story but not the history or the model settings, which stay on the server.

To go on syncing the restored world, turn sync on for it. It then gets a copy of its own on the server. Turn sync off for the old one, or rename it, so that nobody goes on writing there.

The export holds everything anybody wrote, and their API keys as plain text. Keep it out of the repository and delete it afterwards. The database can't be used while the export runs.

If the database itself was damaged, Cloudflare's Time Travel can put all of it back to an earlier minute: `bunx wrangler d1 time-travel info demiurge --env ink`.

### A field older builds don't know

Records are checked strictly, so a build stops syncing a world once another device writes a kind of record or a field it doesn't know. It says "Another device uses a newer Demiurge. Reload this page to update, and sync goes on. Nothing here was changed." It takes nothing in and sends nothing, and its own writing waits there until the reload. A world that never uses the new field goes on syncing with older builds, so write a new field only when the writer uses it.

Two sets of builds stop at what came after them. `scripts/sync-builds-trial.ts --base <commit>` tries each entry, up to the reload that brings the newer build:

- Builds up to `405ec020` stop at the `eraConfig`, `relationship`, `entityState`, `etude` and `etudeLink` records, at an event's `parentEventId` and at a count's `about`.
- Builds up to `d2b622d0` stop at an event's `tags`, `location` or `canon`, at a scene's `reliesOn`, at an Etude's `trajectory`, and at `beat` records and a scene's `beats`. Every build from before rules came stops at a `rule` record. A field that is cleared again leaves its record, so those builds can then read the world.

### A revision a device refuses

A device takes nothing from a pull that leaves a record its build can't read. Settings, Worlds then names the revision, the record and what is wrong with it, for example `revision 12 … documents/arrival (record.colour: not a field of this record)`. Nothing on the device changes, and its own writing waits there unsent.

1. Reload the page. A newer build may know the field.
2. If it doesn't help, mend the record. A device checks records only as the last revision it pulls leaves them, so one more revision with a good record gets every device past the bad one:

```sh
bun scripts/sync-live.ts <site> record <world> <collection> <key> > record.json
# correct record.json by hand
bun scripts/sync-live.ts <site> mend <world> <collection> <key> record.json
```

`mend` refuses a record that this checkout's build would refuse, so run it from the commit that is deployed. Deleting the record isn't enough, because a deleted record keeps what it last said.

3. If the bundle itself can't be read, no later revision gets past it. Restore the world at the revision before, as above. Export a backup first on every device that has unsent writing.

To try this on a test world, add a field the app doesn't know to `record.json`, `mend` with `--unchecked`, look at what the devices say, and mend it again.

### Trying the live server

`bun scripts/sync-live.ts` talks to the site as a signed-in device. It takes a Cloudflare Access token from `SYNC_TOKEN`. Get one with `cloudflared access login https://demiurge.spadaval.com/api/account` and then `cloudflared access token --app=https://demiurge.spadaval.com/api/account`, or copy the `CF_Authorization` cookie from a signed-in browser. It is a sign-in: don't store it or paste it anywhere else.

```sh
bun scripts/sync-live.ts https://demiurge.spadaval.com worlds
bun scripts/sync-live.ts https://demiurge.spadaval.com race
bun scripts/sync-live.ts https://demiurge.spadaval.com measure [world-file.json]
bun scripts/sync-live.ts https://demiurge.spadaval.com bodies
```

- `race` sends two pushes for one revision at once, 10 times, and fails unless exactly one lands each time. Its world is never offered to a device.
- `measure` uploads a scene or an exported world, saves 10 times, opens the world on a second device in memory, and prints the rows read and written, the time and the size of each kind of request. The rows come from the `x-sync-rows` header that every sync answer has. It leaves a world called "Sync trial".
- `bodies` sends a request to the bucket from one device and reads it on another. It leaves a world called "Sync trial" too.

For CPU time, run this in another terminal meanwhile, and compare with the plan's limit. The Worker's Metrics page in the dashboard shows it too.

```sh
bunx wrangler tail demiurge --format json | jq -r 'select(.event.request.url | contains("/api/")?) | "\(.event.request.url) \(.cpuTime) ms CPU, \(.outcome)"'
```

To take a trial world off the server, once no device needs it, run this with its ID. It can't be undone:

```sh
bunx wrangler d1 execute demiurge --env ink --remote --command "DELETE FROM bodies WHERE world = '<world>'; DELETE FROM devices WHERE world = '<world>'; DELETE FROM records WHERE world = '<world>'; DELETE FROM bundles WHERE world = '<world>'; DELETE FROM pushes WHERE world = '<world>'; DELETE FROM worlds WHERE world = '<world>'"
```

That leaves its bodies in the bucket. To have Cloudflare delete them within a day or two, add a rule for the world's prefix, and take the rule away again afterwards:

```sh
bunx wrangler r2 bucket lifecycle add demiurge-requests trial "<world>/" --expire-days 1
```

### Access

The Access application covers the path `api` of the hostname, and nothing else of the site. Leave its cookie path setting off, set SameSite to Lax so that another site can't send requests as whoever is signed in, and allow only the addresses that may have an account.

**Everyone on that list can use the inference proxy.** Before adding anyone else, take out of `LLM_UPSTREAMS` every server whose key they shouldn't spend.

## Inference proxy

The same Worker can carry model requests (`worldcrafter-gs9g`), so a phone
can reach OpenRouter, featherless or a home llama.cpp server without CORS
failures and without a provider key in the browser.

- **Client.** A backend profile set to "Through this app's server"
  (`proxied` in `llm/types.ts`) sends to `/api/llm/chat/completions` or
  `/api/llm/completions` on the app's own origin, naming the server's base
  URL in `X-Demiurge-Upstream` (`llm/proxy.ts`). It sends no key, and the
  settings form keeps none. The request it stores still names the real
  server's URL, so provenance, `retarget` and regenerating don't depend on
  the route.
- **Worker** (`worker/proxy.ts`). Behind the same Access check as sync, it
  forwards only to the base URLs `LLM_UPSTREAMS` lists, adding each one's
  credentials from Worker secrets: a bearer key, or a Cloudflare Access
  service token for a server that is itself behind Access. The body passes
  through untouched (tools, XTC, DRY, logprobs, any sampler key) and so does
  the response, streamed or not. Only `Accept`, `X-Title` and
  `HTTP-Referer` are forwarded from the browser: never its cookies, Access
  token or `Authorization`. It doesn't follow redirects, which could carry a
  key elsewhere, and takes secret values out of every response as it
  streams: providers report some errors inside a 200, and the client keeps
  an error's text in the AI text's provenance.
- **Cancel.** The Worker passes `request.signal` to the upstream fetch, and
  a streamed response is piped straight through, so a writer pressing Stop
  ends generation upstream. `enable_request_signal` in `wrangler.jsonc`
  turns the signal on for the current compatibility date.

To turn it on (Sumeet), after setting up Access as above:

1. For each provider, `bunx wrangler secret put OPENROUTER_API_KEY` (any
   name), and list it in `LLM_UPSTREAMS` in `app/wrangler.jsonc`:
   `{ "baseUrl": "https://openrouter.ai/api/v1", "apiKeySecret":
   "OPENROUTER_API_KEY" }`. Base URLs must be `https://`.
2. For a home llama.cpp server: expose it with a Cloudflare Tunnel, put an
   Access application in front of the tunnel's hostname that allows a
   service token, store the token's ID and secret as two Worker secrets, and
   list `{ "baseUrl": "https://<tunnel host>/v1", "accessClientIdSecret":
   "...", "accessClientSecretSecret": "..." }`. If llama.cpp runs with
   `--api-key`, add `apiKeySecret` too.
3. Deploy, then in the app's model settings set the profile's base URL to
   the listed one and choose "Through this app's server".

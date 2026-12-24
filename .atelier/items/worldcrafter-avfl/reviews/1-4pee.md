---
schema: atelier.review
schema_version: 3
round: 1
commit: f01727e42d884f175a6003947d57506ab25bfe6c
reviewers:
- thread:delegated-task:command%3Amcp%3Aa1fa83b7-daf0-4fbd-a3fb-9b6905e7301e%3Adelegate-task%3A328d708b-420d-48b4-8402-e998dfb923fa
model: claude-opus-5-6
verdict: conditional
created_at: 2026-12-24T06:23:25.628Z
---

## Summary

One thing blocks the merge, and it is small: the live site would start showing sync to every signed-out visitor, though the API behind it isn't set up. I could not lose or overwrite any text.

- **Complexity: high.** It adds the service that drives sync, holds open editors, and runs in every queue an undo waits in.
- **Value: high.** Without it nobody can try sync.
- **Risk: medium.** It deploys to the live site, but nothing syncs until a writer turns it on and `worldcrafter-zcsu` binds a database.

**Without sync.** `sync.start()` only reads the state and the registry, and sends nothing. The chooser doesn't wait for `/api/account`: in the built app, with a server that never answers, it was usable at once and showed nothing extra. What it shows when the live site does answer is finding 1. The beat save writes the typed fields and `updateBeat` keeps the rest; I found no regression.

**Losing text.** I wrote a random test on two whole apps over the Worker's code, on IndexedDB. Each run mixes typing in the same paragraphs, beat edits, edits to one character's notes, saves and overlapping syncs with uneven delays. It then checks that every typed word is in place or listed on both devices, and that the devices agree.

- 400 seeds passed as described.
- 150 more passed with Ctrl+Z and redo on one device. These checked only the other device's words.
- 150 more passed with sync turned off and on mid-way.
- 150 more passed with undo commands racing sync. These checked only that the devices agree.

An article's first text, typed while a sync ran, was kept, and an open article took a change from the other device. Forms, record fields, tree edits and generation I checked by reading `holdsOffSync` and its callers, along with the item's own tests.

**Worlds already here.** Opening a synced world downloads all of it first, then makes a new local world. By reading and by the item's tests, no other world is touched.

**Keys.** Provider settings live in the key-value store, which sync never reads. Requests, which hold a server's address, are not in the logged collections. The item's test that searches what was sent for the key and address passes.

**Unchanged, as asked.** `app/wrangler.jsonc`, `app/src/worker/` and the rule in `app/src/sync/combine/` have no changes; that folder only gains tests.

**Runs.** `bun run check`: exit 0, 5,645 pass, 0 fail. `bun run build`, `check:sync`, `check:undo` and `check:settings` all exit 0.

Not checked: real D1, `workerd`, signing in through Cloudflare Access, other browsers, and text streaming from a real model during a sync.

## Finding 1: Critical: The live site offers sync and a sign-in to every signed-out visitor, though its API isn't set up

Recommendation: fix now

This breaks the Done when line "If the API isn't set up on this site, sync isn't offered", and the Report's "Nothing is shown for it".

Cloudflare Access already stands in front of `/api/` on the live site. On 2026-12-24, `curl -i https://demiurge.spadaval.com/api/account` answered 302 to the Access login page, not the Worker's 503. `account.ts` reads a 302 as `signed_out`, and this change treats that as a site with sync.

To reproduce, serve the built app with every `/api/` request answered by a 302 to another host. With no world synced:

- The world chooser shows "On the server. Sign in to see the worlds you keep on the server."
- Settings shows a Sync section that says "Turn on sync to go on writing on another device" and "Sign in under Account to turn sync on."

By reading the Worker, someone who does sign in would land on its 503 error, because `/api/sign-in` is refused too while `ACCESS_TEAM_DOMAIN` and `ACCESS_AUD` are empty. The Account section already had this problem before the change; the other two places are new.

**Condition for merging.** On a site that answers `/api/account` with a 302, a writer who never turned sync on sees no sync in the chooser or in Settings. A test covers that answer in both places. Two ways, neither tried:

- Offer sync only once the account is `signed_in`, which needs the Worker itself to answer. Signing in stays under Settings, Account. A world that already syncs keeps its section and its sign-in button.
- Keep one constant in the app that is off until `worldcrafter-zcsu` turns it on.

## Finding 2: Useful: Two first texts for one article are listed as the same unreadable line

Recommendation: defer
Dropped by mcp:a74d37f6-8309-493e-a9ef-de12e71d1607: A Done when line of worldcrafter-aw8b

If both devices write the first text of the same article before syncing, the clash shows "This can't be shown as text." for both sides, so the writer chooses blind. Both texts are kept as documents on both devices, but only one is linked to the article.

To reproduce: sync a character with no article text, type a first text for it on each device, then sync both twice and read `sync.conflicts`.

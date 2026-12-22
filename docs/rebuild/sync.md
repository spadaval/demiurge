# Sync between devices

One writer moves between a laptop and a phone. Each device keeps the whole
world in its own IndexedDB and works offline. Sync carries every change
through a Cloudflare Worker so that a device coming back online can't
overwrite newer work, and a document edit that loses is kept as a snapshot
instead of vanishing (`worldcrafter-ji5d`).

## Pieces

- `app/src/sync/protocol.ts`: the messages and their checks, shared by both
  sides.
- `app/src/worker/`: the Worker. `index.ts` routes requests and serves the
  static app; `access.ts` checks the Cloudflare Access token; `ledger.ts`
  keeps one world's records in its Durable Object's SQLite.
- `app/src/sync/client.ts`: `syncWorld`, one pull-then-push run over a
  `StorageAdapter`. `transport.ts` reaches the Worker with `fetch`;
  `state.ts` keeps the device ID and per-record sync state in localStorage.
- `app/src/worker/proxy.ts` and `app/src/llm/proxy.ts`: the optional
  inference proxy, below.

## What syncs

Every `StorageAdapter` collection except snapshots, which are device-local
history. A record is matched across devices by collection and key
(`SYNC_FIELDS` in `storage/types.ts`), and a delete travels as the tombstone
`worldcrafter-4t98` added.

### Scratchpad ownership

The document at `demiurge:world-scratchpad` carries the purpose
`world-scratchpad`. The singleton story record `scratchpad` links it to the
world. Push sends documents first. The Worker accepts this owner only if the
marked document is present, even when an earlier change in the push met a
conflict. A deletion or a change of purpose cannot replace the marked copy.
Once a device has synced the deletion of an unrelated legacy document, it
can create a Scratchpad at that revision. A device that missed the deletion
keeps its legacy writing and reports the collision.

On pull, a later edit can put the owner ahead of the document. Check the local
document before accepting the owner and check the owner before accepting
unmarked prose. An incomplete pair stays out of Drafts and automatic requests.
A collision stops sync for backup and repair. Two marked offline copies use
the usual local conflict snapshot.

## Revisions, not clocks

The Worker numbers every accepted write or delete with the next value of one
counter per world, the record's `serverRev`, and stamps `syncedAt` by its own
clock. Device clocks order nothing, so a phone whose clock runs fast or slow
gets no advantage or penalty: `updatedAt` and `deletedAt` travel as data.

Because the counter is per world, the highest `serverRev` a device has pulled
is its cursor, and a pull is "every record whose newest revision is above my
cursor", in pages of at most 200 records and 8 MB of record JSON (a
Worker has 128 MB of memory). A page always holds its first record, and the
Worker refuses records over 1.9 MB (below the Durable Object row limit of
8 MB), so every pull makes progress.

## Pull, then push

1. **Pull** every change since the cursor, writing each one locally.
2. **Push** every local record whose content differs from what last synced,
   with `baseRev`, the revision it was edited from (0 if the server has never
   had it).

The Worker takes a push only when `baseRev` is the record's current revision,
in one SQLite transaction per push. Otherwise it answers `conflict` with the
revision it holds, and the device pulls again to get it. The conflict carries
no record, so a push's response stays small however large the newer records
are. So a stale device can never overwrite a newer edit or delete; at worst
its push is refused and it takes the newer revision.

A device knows a record is dirty by comparing a hash of its content with the
hash it recorded when the record last synced (`state.ts`). Saving and
deleting need no sync hook, and a record saved with the same content the
server already holds isn't a conflict.

## Who wins

The first device to sync a change wins. When the other device then pulls (or
has its push refused) and it had also changed the record:

- **Documents**: its content is saved as a `sync_conflict` snapshot, then the
  server's revision (or delete) replaces it. Retention never thins
  `sync_conflict` snapshots (`storage/retention.ts`).
- **Story-tree records**: the server's revision replaces it, and in the same
  write the local edit is kept as a copy record, which the next push sends to
  the other devices ([story trees](story-trees.md)).
- **Everything else**: the server's revision replaces it and the local edit
  is dropped, reported in `SyncReport.conflicts`.

A delete is a revision like any other. A record edited on one device after
another deleted it does not come back; saving it again after the delete has
synced recreates it, because that save's `baseRev` is the tombstone's
revision.

## Access

Cloudflare Access sits in front of the whole hostname, and the Worker also
checks Access's signed token itself (`Cf-Access-Jwt-Assertion`: RS256
signature against the team's keys, audience, issuer, expiry), so the
`*.workers.dev` URL can't be used to skip Access. Until `ACCESS_TEAM_DOMAIN`
and `ACCESS_AUD` are set in `wrangler.jsonc` (or as Worker variables) the sync
API refuses every request. One Durable Object per world ID holds its records;
any user Access lets in can read and write them, which suits one writer.

## Deploying (Sumeet)

Nothing here has been deployed. To turn it on:

1. Create an Access application for the Worker's hostname and note its AUD
   tag and the team domain.
2. Set `ACCESS_TEAM_DOMAIN` and `ACCESS_AUD` in `app/wrangler.jsonc`.
3. `cd app && bun run build && bunx wrangler deploy`. The first deploy
   creates the `SyncWorld` Durable Object namespace (migration `v1`).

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

To turn it on (Sumeet), after the sync steps above:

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

## Not done yet

- **The app doesn't call `syncWorld` yet.** An open document session holds
  its content in memory and saves it over whatever sync wrote, which would
  push stale prose as a fresh edit. Wiring sync into the app needs the
  writer tab to run it, open sessions to flush before and reload after, and a
  sync control and status. That is `worldcrafter-zvj0`.
- Tombstones and sync state are never pruned.
- A ledger that is reset (a new Durable Object) is not detected: devices
  would keep their old cursors. Clearing a device's sync state
  (`worldcrafter:<world>:sync`) makes it pull everything again.

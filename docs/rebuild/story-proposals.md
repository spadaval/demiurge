# Review a connected set of story commands

`app/src/agent/proposals.ts` provides the shared service for the review UI and
Scratchpad Process. It has no UI and does not change ordinary discussions or
the live runner's tool policy. Tests use simulated providers only.

Pass `createProposalService` the active world's `StorageAdapter`, the configured
agent `binding`, and optionally `complete` and `now` for simulation. It exposes:

- `stage(spec, runOptions)` starts a fresh bounded attempt. `spec.source` holds
  the explicitly chosen text, its source kind and optional additional context.
  `spec.systemPrompt` is per attempt. Neither changes profile defaults.
  `spec.offered` can narrow the supported tools; the binding's tool policy
  still applies. The default limit is 12 model calls, with a maximum of 32
  and 256 tool calls across the attempt.
- `accept(runId)` accepts the complete pending set. Repeated acceptance returns
  the recorded applied outcome without running commands again.
- `decline(runId)` declines a pending or collecting attempt. A late model answer
  cannot revive a declined attempt. A repeated decline is harmless.
- `loadProposal`, `listProposals` and `readProposal` validate durable proposals.
  A saved collecting, failed, cancelled or declined attempt cannot be accepted.
  A retry needs a fresh run ID. There is no staged resume through the live runner.
- `replayProposal` checks a completed recording against a private memory copy.
  It cannot publish to the original adapter. Incomplete recordings are refused
  instead of being promoted into an acceptable subset.

Source choice, one outstanding Process attempt per world, displaying the model
and packet before sending, opening and closing review controls, and guards for
world departure and Versions belong to the callers in worldcrafter-t0jq and
worldcrafter-cpz8. They must bind callbacks to the active world and current
version. A durable proposal alone does not hold the writer in that world.

## What staging does

The canonical story and active scene/article documents are captured before
the first model request. Each request is saved before it is sent. Scratchpad prose and loose or trashed documents are
excluded from the document snapshot. The caller constructs the selected source
text; this service never assembles or reads the rest of a Scratchpad.

All supported queries answer from that original active snapshot. They do not
see proposed creates. Mixed responses receive query answers and mutation
acknowledgements with `kind: "queued"` and `applied: false`. Commands accumulate
across responses. They do not run on the canonical story during collection.

The reviewable mutation vocabulary is deliberately explicit:
`addActor`, `updateActor`, `addMembership`, `updateMembership`, `addDrive`,
`updateDrive`, `addFact`, `updateFact`, `addObject`, `updateObject`, `addEntity`,
`updateEntity`, `addFolder`, `renameFolder`, `fileArticle`, `addEvent` and
`describeEvent`. All use the existing strict tool schemas and canonical string
IDs. Candidate references, prose commands, removal, restore and bookkeeping are
outside this contract. Adding a command requires defining its dependencies and
review effects before offering it.

Only a final tool-free response with finish reason `stop` completes collection.
The whole command graph is resolved and simulated through `applyStoryCommands`
before `state: "pending"` is saved. Creators precede references to them,
including references across model steps. Successive edits on one target keep
their order. Collisions with existing or trashed records and other creates,
missing endpoints, cycles, malformed or unoffered calls, a provider error,
pause, Stop, truncation or the step limit leave no acceptable subset.

The saved `review` contains ordered command indices, dependency indices,
field/identity guards and full canonical before/after record effects, including
command defaults. Display these actual effects and related records. There is
no partial selection API. Keep the original writing intact on both decisions.

## Acceptance and identity

`transactStory` uses the story store's existing writer queue for short local
transactions. Acceptance reloads and validates the proposal inside that queue,
compares target fields (including absent fields and no-op edit intentions),
relationship endpoints (including their identifying names or text), ownership
and Trash, then simulates the set again.
The resulting field effects must match the review. Unrelated edits survive.
Authoring timestamps are not field-conflict checks. Commands never remint IDs.

Stored story records now have an optional `generation` string. A new record
gets a random generation; ordinary edits retain it. A deletion followed by
recreation gets another generation, even with identical data and a fixed
clock. Legacy records keep their absent generation during edits, avoiding a
false conflict on unrelated legacy edits. A recreated legacy identity gets a
generation and fails the old review. The marker lives on the storage envelope,
not in the canonical story or model-visible queries. JSON and Git retain it.

The applied story records and the proposal's applied outcome are companion
writes in one adapter batch. An aborted batch leaves both pending; an
interruption after commit leaves both applied. Accepts and declines serialize
across service instances using the same adapter. A transaction that changes
only a proposal writes no story records, including in a previously empty world.
Provider waits hold no story queue. A competing writer can keep editing.

These are local guarantees for one adapter. Separate tabs using different
adapters and sync still reconcile independent records. This contract does not
claim cross-device transactions or authorize live services.

## Records and compatibility

The only staged agent record is `agentRecords`, kind `proposal`, at
`<dedicated-run-id>/proposal`, with the run ID as `sessionId`. The payload's own
version is 1 and its mode is `stage`. It keeps source, prompt, snapshot,
generations, requests, raw responses, queued calls, tool answers, review state,
derived plan and applied outcome. Requests exclude profile credentials.

Every proposal load validates kind, version, mode, shape, identity, bounds,
offered tools, commands and snapshot. A completed review must equal a fresh
simulation of its recorded mutation calls and have a final complete response.
Unknown versions or extra payload fields fail closed. Failed responses remain
inspection data and confer no execution authority.

Live session and step records stay at v1. Their readers skip `proposal` kinds,
and ordinary resume of a proposal run ID returns `no_session` without calling
a provider. Staged requests and unanswered calls never become live records.
World JSON and Git keep their existing outer formats: ordinary worlds write
v3, Scratchpad ownership requires v4 and Trash requires v5. No database upgrade
is needed. The story envelope reader accepts absent or string generations;
pinned older files and histories remain readable. An older strict reader may
refuse new story envelopes with generations; it cannot silently execute the
proposal. This change does not add the later discussion scopes or require v6.

The focused tests cover both adapters, JSON import into an empty new world,
Git tree/commit round trips, actual IndexedDB Git checkout and reopen, failure
before and after the acceptance batch, structured-clone abort, fixed-clock
identity reuse, stale fields and ownership, Trash, interruption while staging,
late answers after decline, duplicate decisions, ordinary v1 logs and isolated
replay. They do not establish live-model quality, cross-device sync or UI
behavior. Those remain integration and later-item work.

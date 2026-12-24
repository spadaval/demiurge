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
  and 256 tool calls across the attempt. Process allows 20 model calls.
- `accept(runId, reviewed?, leftOut?)` accepts the pending set, without the records
  left out and what needs them. Repeated acceptance returns
  the recorded applied outcome without running commands again.
- `decline(runId, reviewed?)` declines a pending or collecting attempt. A late model answer
  cannot revive a declined attempt. A repeated decline is harmless.
- `loadProposal` and `readProposal` strictly validate individual durable proposals.
  `listProposals` returns valid siblings; `proposalInventory` also returns inert
  diagnostics for unsupported or invalid entries so imports cannot hide valid reviews.
  A saved collecting, failed, cancelled or declined attempt cannot be accepted.
  A retry needs a fresh run ID. There is no staged resume through the live runner.
- `replayProposal` checks a completed recording against a private memory copy.
  It cannot publish to the original adapter. Incomplete recordings are refused
  instead of being promoted into an acceptable subset.

Process now supplies explicit source choice, model and packet preview, and one
outstanding attempt per world. `stage` copies the entire source/spec and model
binding synchronously before joining the story queue. Reusing the caller's
objects or changing Settings during a queued or multi-step attempt cannot
change its source, system prompt, model, sampler, tool policy or offered tools.
`spec.exclusive` checks for collecting or pending proposals inside the same
short transaction that saves the initial collecting record. Concurrent producers,
a second list and a reloaded workspace cannot bypass that check. Unsupported
proposals also refuse a new Process attempt until opened in a compatible app.
A final lifetime check immediately before publication prevents Stop or pause
from publishing an acceptable set after the earlier queue-time check. The reusable
review service binds controls to the active world and version. A durable
proposal alone does not hold the writer in that world.

## Review controls and offline decisions

`app/src/app/story-reviews.ts` connects durable proposals to `services.reviews`.
`open(runId)` immediately holds `services.reviewWork.open` and returns a
capability with `state`, `ready`, `accept`, `decline` and idempotent `close`.
It keeps a private copy of the exact displayed proposal. Both decisions pass
that copy, callback validity and the active stored version into
`createProposalDecisions(storage)`, which requires no model binding or network.
The queued transaction reloads and validates the record and compares full
pending content, rather than IDs or authoring timestamps. Matching terminal
outcomes remain idempotent after interrupted acknowledgements. The story store
also checks callback validity immediately before its batch, after asynchronous
write preparation. Unrelated live edits retain the existing field guards.
Headless ID-only decisions pin their current record before joining the queue;
UI callers must supply the earlier displayed copy through the capability.

Connected story transactions recover at the transaction boundary, rather than
replaying a prepared batch. The original adapter's writer queue stays held
while storage reopens. Preparation then reloads the canonical story, exact
proposal and identities, and rechecks the active stored version and review
lifetime. A closed or replaced review or changed scope/version refuses another
write. Acceptance also rechecks target guards and effects. A still-valid
pending decision can commit once.

A storage failure is an uncertain outcome: the atomic batch may have committed
before its acknowledgement was lost. Recovery reads the matching applied or
declined proposal and returns that outcome without another batch. It preserves
later story edits. If the review closed meanwhile, recovery can refuse the
callback even though the first attempt committed; it never rolls that commit
back. Reopening the review reads the saved outcome. A second storage failure
stops automatic recovery and leaves a visible error; a deliberate retry starts
with fresh checks. The saved inventory refresh remains inside the operation
guard, and attempted story writes refresh the Bible after settlement, including
uncertain failures. If that visible read also fails during the outage, a later
settled guarded attempt retries it, even when reconciliation needs no new batch.
A successful read clears the Bible error. No provider is needed for these
decisions.

Awaiting either decision includes refreshing the saved list and releasing
the operation guard. Another open list showing the same proposal in the same
version displays the outcome too. The initiating list focuses the outcome
after rendering it if the writer stayed there. If a switch or reconnect
invalidates a mounted review, close and reopen it to check the saved state.

`services.reviews.stage(options, spec, runOptions)` wraps the shared staging
service with the full operation guard; Process supplies its binding and
explicit source. Model selection is unnecessary for listing, inspection
or decisions. Close detaches the controls immediately, while an operation
already running keeps its own guard through settlement. Scope changes,
provider-root unmount and page departure invalidate callbacks. Version checkout
already reloads the page, so reopening always gets a fresh capability. The
current catalog's active version is also rechecked inside the decision queue.

`StoryReviewColumn` shows one review beside the Scratchpad, and
`WaitingReviews` lists the pending ones on World home. `services.reviews.shown`
holds the review the column has open, so it is still open after visiting a
record it names. Both read only stored proposals. Tests seed simulated sets,
and only the demo's canned model proposes one in the app. Scratchpad Process
is the first real producer. `story-review-rows.ts` turns a proposal's effects
into rows in the writer's words, with no IDs. A record this version can't read
is counted on Home without decision controls.

### Leaving records out

`accept(id, reviewed?, leftOut)` takes the record IDs the writer doesn't want.
`leaveOut` (`proposal-plan.ts`) adds every record that needs one of them,
following the links to records the set itself creates. The calls that are left
are planned again on the proposal's own snapshot, and only that plan's guards
are checked, so a change to a record that only left-out rows touch refuses
nothing. The saved `review` stays the whole set the model proposed, and
`outcome.changes` lists what was added. An ID that is no part of the set, or
leaving everything out, is refused. A refusal because of a changed record
carries its ID in `record`, so the column can name it.

What the writer has left out is kept only in memory (`services.reviews.leftOut`)
until the decision, and then dropped. Adding is one change in the log,
`proposalChange(id)`, which is how the column offers Undo.

## What staging does

The canonical story is captured before the first model request. When an offered
query reads prose, active owned scene/article documents are captured only in
memory for that collection. Trash, loose documents and the reserved Scratchpad
ID are excluded, even if a historical collision has no purpose marker. Other
documents are never opened. The durable `documents` array must be empty. The
caller supplies the explicitly selected source text; this service never
assembles or reads the rest of a Scratchpad. Recorded query answers support
isolated replay without saving copies of the manuscript.

Each request is saved before sending. Every proposal write fits the sync
protocol's 1,900,000-byte UTF-8 JSON limit, with 1,024 bytes reserved for a
terminal reason. Each request repeats the conversation, so only the first is
saved whole. Later steps save the request without `messages` and `tools`, which
the reader rebuilds from the earlier steps and `offered`. Collection also
reserves the applied outcome before offering a pending review. An oversized
initial attempt writes nothing; later overflow marks the last bounded recording
failed and returns a clear size error without persisting the oversized packet.
Acceptance checks the actual outcome size again under the writer queue. If
unrelated writing has made it too large, it leaves the review pending and
available to decline. Proposed record keys must also fit sync's key limit.

All supported queries answer from that original active snapshot. They do not
see proposed creates. Mixed responses receive query answers and mutation
acknowledgements with `kind: "queued"` and `applied: false`. Commands accumulate
across responses. They do not run on the canonical story during collection.

A model's mistake doesn't end the run. Each mutation is planned at once, as the
last of the commands queued so far (`planProposal`). If the plan refuses it, the
model gets `{ ok: false, tool, error: { kind, message } }` as that call's result
and the run goes on. That covers arguments that don't parse, a ref to a record
that neither exists nor was created by an earlier call, a record or ID in Trash,
a taken ID and a tool that isn't offered. A refused query is answered the same
way. A refused call stays in the saved steps but never enters `calls`, so it is
no part of the review. The IDs and arguments in the conversation follow the live
runner's `conversationCalls`: a repeated call ID is renamed, and arguments that
aren't JSON go back as `{}`, while the saved response keeps what the model wrote.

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
before `state: "pending"` is saved. A record is created before anything links to
it, and successive edits on one target keep their order.

An attempt ends without an acceptable set when the provider fails or cuts its
response short, on Stop or pause, at the step limit or 256 tool calls, or when
the record would pass the size limit. A model that keeps repeating a mistake
reaches the step limit, and the saved reason says so in words for the writer.

The saved `review` contains ordered command indices, dependency indices,
field/identity guards and full canonical before/after record effects, including
command defaults. Display these actual effects and related records. There is
no partial selection API. Keep the original writing intact on both decisions.

## Acceptance and identity

`transactStory` uses the story store's existing writer queue for short local
transactions. Acceptance reloads and validates the proposal inside that queue,
compares target fields (including absent fields and no-op edit intentions),
relationship endpoints (including their identifying names or text), ownership
and Trash, then simulates the set again. Semantic endpoints include scene
titles, knowledge actors, belief state, start and end events, nested subjects,
and version events and authors. When an existing fact or belief refers to
a candidate answer, review checks the owning question and the referenced
answer, including its selection and rejection status. Editing a different
answer remains possible. Commands still cannot introduce candidate links.
Existing article filing and folder ancestry do not
become semantic dependencies. Explicit filing destinations and defaults that
actually file new articles are guarded. Unrelated notes and folder renames
survive; repairing a dangling folder does not invent a command dependency.
The resulting field effects must match the review. Unrelated edits survive.
Authoring timestamps are not field-conflict checks. Commands never remint IDs.

`transactStory(storage, prepare, now, beforeCommit)` passes `prepare` a second
argument: the adapter for that attempt. Use it for every collection read and
any companion write; do not capture the outer connected adapter for those
operations. The optional `StorageAdapter.guardedWrite` capability retries the
whole callback once for storage failures. Adapters without it run once. A
read-only connected adapter refuses before preparation. Unguarded collection
writes, ordinary batches and document saves retain their existing single
reopen/retry policy.

Preparation can run again after either an aborted or committed attempt. It must
revalidate the immutable reviewed change against the freshly loaded story and
recognize its own durable outcome. Reserve effect IDs before joining the queue.
Do not mint replacement IDs, infer authorship from matching field values, make
provider calls or enqueue story work inside preparation. Without an unambiguous
saved outcome, refuse an uncertain collision and let the writer inspect the
saved record. A future Bookkeeping approval must supply that reconciliation;
this hook alone does not make a producer idempotent.

Staging reserves its run ID before joining the queue and pins its initial
proposal, story identities and active prose when first prepared. Reopen retains
that frozen snapshot even if the initial batch did not commit. An exact saved
initial record reconciles a lost acknowledgement; exclusive runs still check
for any other outstanding or unsupported review. Each later staging transition
pins its last confirmed predecessor and intended successor. It writes only over
that exact collecting predecessor, or returns the exact committed successor
without another batch. A changed same-ID record is refused, including at an
identical clock. This covers request saves, collected answers, pending, failed,
cancelled and the size-limit fallback. Providers run outside preparation, so
storage recovery never resends a request. Stop or Pause before publication ends
collection; a signal arriving after pending was durably published leaves that
review available and cannot rewrite the committed outcome.

`beforeCommit` is a synchronous live-state check for unfinished editor fields,
source content, active alternatives or departed controls. It runs after
preparation and again after asynchronous story-write preparation, immediately
before the batch, on both initial and reopened attempts. Returning an error
prevents that attempt's batch. It cannot undo an earlier committed attempt.
Use the app's watched Bible adapter to retain normal story notifications and
the producer's operation guard through settlement and refresh.

Stored story envelopes keep their original strict shape: `id`, `kind`, `data`
and `updatedAt`. Identity tokens live in separate inert `agentRecords` of kind
`story-identity`, at `story-identities/<URI-encoded-story-record-id>`. If the
encoded marker would exceed the sync key limit, its key uses
`story-identities/long/<hashRecord(recordId)>`. Readers verify the key against
the full record ID in the marker. The payload is `{ recordId, token }`. The
story store writes them in the same batch as creation or deletion.
Ordinary edits leave tokens unchanged. Recreation
gets a new token even with identical data and a fixed clock. Legacy records
retain marker absence across edits; recreation introduces a token. Unchanged
starter records need no marker, and staging itself creates no markers. JSON,
the history and sync retain these records using the existing generic agent envelope.
Restoring or switching a World version doesn't take a proposal back: one that
was applied stays applied, even where the restored story lacks its records.

The applied story records and the proposal's applied outcome are companion
writes in one adapter batch. An aborted batch leaves both pending; an
interruption after commit leaves both applied. Accepts and declines serialize
across service instances using the same adapter. A transaction that changes
only a proposal writes no story records, including in a previously empty world.
Provider waits hold no story queue. A competing writer can keep editing.

These are local guarantees for one adapter. Separate tabs using different
adapters and sync still reconcile independent records. This contract does not
claim cross-device transactions or authorize live services.

## Individual Bookkeeping approvals

Bookkeeping keeps one Apply and Dismiss decision per suggestion. Its typed
`updateScene`, `setArticleMetadata`, `addFact` and `addOpenQuestion` commands
join `planStoryCommands` below tool parsing, through
`app/src/agent/bookkeeping-approval.ts`. They do not expand
`PROPOSAL_MUTATIONS`, `PROPOSAL_TOOLS` or Scratchpad's `PROCESS_TOOLS`.
Saved Process sets keep their own validation and are decided at once.

Collection captures the canonical story, identity generations and active owned
prose under the story queue. Subject resolution, references, queries and each
suggestion's plan use that snapshot. A private memory adapter holds the canonical
story; each query derives its active read projection. Projections are never
serialized or saved. Only active owned documents enter the copy, with the selected
document's prose supplied by a valid paragraph block from the captured live editor.
Scratchpad, loose unrelated documents and trashed prose are excluded. Query answers
omit suspended links and hidden records. `show` reports the live scene's word count;
`mentions` and `scenes` retain their Bible-text and relationship query contracts.
A check before every model turn refuses further sends if snapshot material was
removed or recreated, including a remove/restore with unchanged fields. It
also checks the source's current ownership and availability. An edit during
inference does not move the query baseline forward. Its old summary suggestion
is checked against the original field values when applied.

Each suggestion holds a frozen command and plan, source fingerprint, original
owner and a separately reserved application ID. The shared planner captures
exact field presence, semantic labels, related endpoints and record identity.
Typed plans also guard the generation of each affected record's separate Trash
record, and the source document's Trash record. A restored owner or referenced
record therefore cannot revive the old review. An unrelated Trash change does
not invalidate the approval. Existing candidate references pin the referenced
answer, selection and rejection status; generic staged tools still cannot
introduce candidate links. Pre-existing canonical links to hidden records remain
intact and do not block a review. Their record identities and present Trash markers
are guarded, including an endpoint's document marker and nested candidate touches.
Restoring a suspended link invalidates that review; introducing a new hidden
reference remains refused.

`applyBookkeepingApproval` uses the watched Bible adapter and `transactStory`.
Every initial or reopened preparation reads the canonical story, owner and
identities, checks the frozen guards, and simulates the same command again.
Only the reviewed field effects may be written; unrelated notes and metadata
survive. The final synchronous callback checks the mounted review, world/version,
active alternative, live prose and any unfinished article summary draft after
asynchronous preparation. A version read inside the queued attempt checks the
stored catalog too. Requests and decisions hold the application's operation
guard through settlement, and decisions await Bible refresh even after failure.

The command effect and an inert `agentRecords` receipt, kind
`bookkeeping-application` at `<application-id>/applied`, commit in one batch.
Its version-1 payload holds the exact immutable approval and the result note;
it contains a source fingerprint rather than another copy of the manuscript.
A lost acknowledgement is reconciled only by that attributable receipt. An
explicit retry after two storage failures reads it before checking pending
field effects, so later writing is preserved. Matching story text cannot
establish authorship. A collision without that receipt is refused for inspection.
Neither recovery nor a deliberate retry remints the fact/question ID. Oversized
receipts refuse before writing instead of exceeding the sync record limit.
The existing strict story envelopes and local storage formats are unchanged.

A refusal leaves the suggestion and its explanation visible. Save or discard
unfinished summary typing and re-review to authorize a changed field or source.
An uncertain save can be checked in the active Bible and retried from the same
review. Dismiss writes nothing, and another independent suggestion remains
separately actionable. Automatic review stays off by default with its existing
turn, tool, idle and usage limits. Page departure permanently invalidates the
current review and aborts inference. A persisted `pageshow` permits a fresh review,
without reviving pre-departure approvals or callbacks. Inference and Apply release
the operation guard on errors and show retry or re-review guidance. Pending
suggestions remain in memory; keeping
them across navigation is a separate producer-lifetime item.

The regression tests cover memory and fake-indexeddb, actual IndexedDB reopen,
simulated model turns, queue waits, field absence and no-op intentions, notes,
source/subject recreation at a fixed clock, Trash generations, frozen queries,
removal during inference, final live editor checks, double Apply, failed writes,
lost acknowledgements and two-failure explicit retry. They establish local
adapter behavior. Browser trials, live providers and cross-tab/device behavior
need their own evidence.

## Records and compatibility

The only staged agent record is `agentRecords`, kind `proposal`, at
`<dedicated-run-id>/proposal`, with the run ID as `sessionId`. The payload's own
version is 2 and its mode is `stage`. It keeps source, prompt, snapshot,
generations, requests, raw responses, queued calls, tool answers, review state,
derived plan and applied outcome. Requests exclude profile credentials.

Version 1 is what builds before `worldcrafter-5y4f` saved. Its calls may link to
records a later call creates, no call in it was refused, and every step holds
its whole request. Those records still load, replay and can be accepted, by
their own rules. The version also picks the staging instructions in the system
message (`STAGE_RULES`), which loading compares with the saved request. Changing
those instructions, or a story tool's schema, makes saved reviews unreadable, so
different instructions need a new version. A build from before version 2 shows a
version 2 review as unsupported.

Every proposal load validates kind, version, mode, shape, identity, bounds,
offered tools, commands and snapshot. A completed review must equal a fresh
simulation of its queued mutation calls. Every intermediate response must have a
complete finish reason and exactly one matching answer per call. A call answered
as queued or as a query must be valid and offered. A refusal is taken as
recorded, since it can put nothing in the set. Total query and mutation calls cannot exceed 256.
The first request must offer the actual supported schemas and contain the exact
source and prompt. A single final tool-free `stop`
response completes the recording; early final responses and partial runs are
refused. Replay consumes recorded query answers, rebuilds requests against the
chosen binding, and cannot reach the live adapter. Unknown versions or extra
payload fields fail closed. Failed responses remain inspection data and confer
no execution authority.

Live session and step records stay at v1. Their readers skip `proposal` and
`story-identity` kinds. Ordinary resume of a proposal run ID returns `no_session`
without calling
a provider. Staged requests and unanswered calls never become live records.
World JSON keeps its existing outer formats: ordinary worlds write
v3, Scratchpad ownership requires v4 and Trash requires v5. No database upgrade
is needed. Strict previous JSON and sync readers accept the unchanged
story envelopes and generic inert records. Pinned older files and histories
remain readable. This change does not add discussion scopes or require v6.

The focused tests cover both adapters, JSON import into an empty new world,
a backup with its history, going back to an earlier moment in IndexedDB and
reopening, failure
before and after the acceptance batch, structured-clone abort, fixed-clock
identity reuse, stale fields and ownership, Trash, interruption while staging,
late answers after decline, duplicate decisions, ordinary v1 logs and isolated
replay. They do not establish live-model quality, cross-device sync or UI
behavior. Those remain integration and later-item work.


## Scratchpad Process requests

`app/src/app/scratchpad-selection.ts` is the reusable selection boundary for
Process and later explicit Scratchpad discussions. It retains an exact range
across blur, refuses absent/collapsed ranges, and invalidates a captured choice
on content or range changes. It never relocates by text search or substitutes
the whole page. Independent editor observers survive adoption by the first-save
DocumentSession. Only the live writable Scratchpad mounts the producer.

`createScratchpadProcess` keeps private copies before handing presentation
copies to the preview. It uses the configured Agent profile, with its model
and sampler, and a fresh stage-mode ID for every confirmed run. It does not
read Talk defaults, previous attempts, the rest of a selected pad, or ordinary
context assembly. It offers every command in `PROPOSAL_MUTATIONS`, and `list`,
`show`, `backlinks` and `wiki` to read the world's records, so the model can use
the records that exist, change them, and avoid making a second one. None of the
four sends a scene's or an article's text: `show` counts a scene's words. The
Scratchpad is never in the snapshot they read.
The preview says that the model can read the world's records and shows the
complete first request, which holds none of them. Later steps carry only this
attempt's model messages, queued acknowledgements, refusals and query answers.

Choosing a scope immediately revokes any open preview, even when the new
choice fails. A changed source needs another explicit choice. The editor
captures the browser range on blur and reconciles a stale selection before
editing so returning to the pad cannot replace the submitted passage.
An arriving review says so in the notice at the foot and takes no focus.
Returning to the pad never reopens a closed review. Reload never sends,
and interrupted proposals remain outside live session/step readers and resume.
Only the tab that started an attempt can finish it, so the next exclusive
attempt declines a `collecting` one it didn't start itself. A set that proposes
nothing is declined at once, because there is nothing to decide. Failed and
cancelled attempts cannot contribute commands or history to a retry.

`again()` prepares the last attempt once more. The choice follows its words
through later edits (`follow` in `scratchpad-selection.ts`), and it is refused
if they no longer say the same. It reports whether the destination and model
are still those the writer was shown; if not, the dialog asks again. Model calls and all stage
writes remain under `services.reviews.stage`'s operation guard through inventory
refresh. Stop and decisions preserve the source, including edits made while the
model was working. The ordinary discussion policy is unchanged.

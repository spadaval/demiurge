# Review story changes and discuss the writing

The [authoring brief](../../../docs/shaping/demiurge-ia-authoring-rework.md) sets the direction. Use the current story commands, active views and storage adapters. Do not change the source text while processing a Scratchpad. A writer can rename a discussion inline after sending its first message.

## Baseline at 9564156

On memory and IndexedDB with a simulated model, an approved rename survived a failure recording the tool result. Resuming after a writer rename applied the old suggestion again. Two runners reported success on one session but only one of their new messages survived. Even before resumption, approval replaced a newer name. A failed membership link left a new person behind. Reversing the order created the person without the requested link.

An ordinary discussion offered story mutations by default. Its article request contained the writer's question but omitted the linked prose. A failed send followed by another Send stored two copies of the question. Renaming retained the topic ID. At 320, 860 and 1,400 pixels the World Talk link opened a list, New topic focused a required title, and reloading an unsent draft reopened a missing topic.

## 1. What happens if a save or a run is interrupted?

Save the mutation, tool answer and session position together. The [story store](../../../app/src/story/store.ts) already accepts companion writes when saving a document. Keep command validation, Trash holds and rollback there. The [runner](../../../app/src/agent/runner.ts) owns the log and supplies its writes. Report success only after commit. For a legacy unanswered mutation, stop and offer decline without silently rerunning it. In a test with a fixed clock, interrupting immediately before or after the story commit and then saving the same writer edit produced identical JSON backups on both adapters. The old approval flag and current values cannot prove which call ran.

Keep version 1 session and step readers. Distinguish new live calls with an explicit `mode: "execute"` in session data and provenance for the current batch of calls. Unmarked logs remain readable. Do not bless old unanswered calls when opening a session. Preserve the current live tool policy for ordinary sessions and the explicit approval pause where configured. The live runner rejects stage mode and unknown modes. Only the proposal service can start or continue a staged run.

Hold one run per adapter and session ID, including start and configuration, across runner instances. Release it on every exit. Keep the [story queue](../../../app/src/storage/queue.ts) for short local transactions. Holding that queue while a provider answers would block unrelated writing and could deadlock a tool that queues its own command.

## 2. What exactly does a writer accept?

One review covers a connected set. Stage the offered and validated commands against a private copy of the canonical story. Use the canonical string IDs supplied to the existing add commands. Validate each ID against the story, including Trash, and the other proposed creates. Refuse collisions instead of minting a replacement. Resolve dependencies before applying, including forward references. Reject a set with missing, ambiguous or cyclic dependencies. Keep the order of successive edits on the same target. Display the actual changes, including related records and effects implicit in a command. Partial selection can strand dependencies and is outside this mission.

A set spans one bounded run through its final tool-free response. Mixed steps answer allowed queries from the active snapshot and acknowledge validated mutations as queued, never as applied. Accumulate the commands across steps. Resolve the whole dependency graph and simulate it before offering anything for review. Stop, pause, provider errors, a step limit, invalid commands or unresolved dependencies leave an inert attempt with no acceptable subset. Retry starts a fresh attempt. Replay uses an isolated copy and cannot commit. Test a query and a link in the first response, its creators in a second and a final response.

Capture the original values of affected fields and relationship endpoints, including absence, before they can change during review. Recheck inside the writer queue and compare the proposed effects again. Keep unrelated edits. Refuse stale changes, altered ownership, reused IDs or a target in Trash. A timestamp alone cannot distinguish a changed name from a change to notes. Never remint an ID on acceptance.

Use a separate `agentRecords` kind `proposal`, keyed by a dedicated run ID with a `/proposal` suffix. Its own versioned payload carries `mode: "stage"`, source, review state, calls, dependencies, field baselines and outcome. For staged runs keep requests, responses and any pending commands inside this record. Never write them as unanswered tools on a live session or step, even temporarily. The existing [session readers](../../../app/src/agent/records.ts) skip this kind. A synthetic proposal with a legacy log survived JSON and Git round trips on memory and IndexedDB at b46a69b. The reader saw one legacy session and its step. Resume of the proposal returned no session and made zero model calls. Apply through the writer transaction and mark the set applied in that same batch. Serialize competing accepts and declines, including across panes. Pending proposals must be inert on ordinary resume, replay and import. Validate kind, mode, shape, identity and allowed commands on every load and reject unknown versions. An imported record cannot authorize a live tool call. Keep earlier files and checkpoints readable. This is local atomicity. Sync still reconciles records independently.

### Which readers can open the records?

Keep ordinary session, step, topic and message records at v1 with additive fields for live execution and recovery. Check the current step and call identity before trusting an execute marker. A pre-change log cannot establish atomic completion. Staged attempts use a separate proposal kind with its own v1 payload. Neither change needs a new outer file format.

worldcrafter-6fs0 introduces v2 for topics and sessions with new scopes. Read both versions, including v1 steps and messages. worldcrafter-tcct extends the v2 readers for explicit excerpts. Require World file v6 only when these new scopes are present. Keep writing v3 for ordinary records, v4 for Scratchpad ownership and v5 for Trash when no higher version is needed. Accept JSON v1 through v6 and Git manifests v3 through v6 explicitly, including mixed histories. Refuse a lower manifest hiding newer records. Check import, restore, sync validation and saved links. Protect local v8 writers with the existing lease before advancing IndexedDB to v9. Preserve older worlds in place. An older client cannot be assumed to understand new scopes received by sync.

### Version boundary implemented by worldcrafter-6fs0

Articles reuse the existing record scope and v1 logs, adding their full canonical linked prose. Chapters use `{ kind: "chapter", chapter: <durable ID> }` in v2 topics and live sessions. Existing scope writers, messages and steps stay v1. Both topic and session readers check the scope against its payload version, including saved run and pending packets; a v1 chapter is invalid. New packets cannot commit a question for another subject. Profile defaults still exclude generated topic instructions, and ordinary discussion tools and approvals stay unchanged.

A World file containing v2 topic/session records requires v6. Export otherwise keeps v3, v4 Scratchpad ownership or v5 Trash. JSON reads v1–v6, and Git explicitly accepts v3, v4, v5 and v6 so raising the latest version cannot drop v5 Trash histories. Import and historical restore refuse a lower manifest hiding newer logs. Device and Worker validation refuse invalid scope/version combinations at the sync boundary. The regression case is a v2 chapter topic or session hidden in a v3, v4 or v5 wrapper; those wrappers now fail before import.

IndexedDB advances from v8 to v9 without changing stores. Keep the original world writer lock name and acquire its lease before opening storage. A reader inspects v8 in place and refuses without requesting an upgrade or disconnecting that writer. After it closes, the writer can upgrade in place with records intact, and a v8 open gets VersionError. This protects local storage, not old devices receiving new scopes through sync; use the updated app on all syncing devices.

### Leaving a review

worldcrafter-70wn supplies a shared guard for Versions and world departure. worldcrafter-t0jq connects it to the actual review state before exposing any acceptance control. An open review or an in-flight stage, accept or decline blocks both paths before and after flush. The writer can close a saved review without deciding. That detaches its controls and releases the guard. Merely having a durable proposal does not trap a writer in a world. A stale callback must fail. Reopen only from the active world's current version and validate its stored proposal again inside acceptance.

## 3. What does Process send?

Use the configured agent profile for Process. Keep one outstanding Process attempt per world. Show a saved pending set on return and require acceptance or decline before another run. Closing it leaves the pad editable. Explicitly choose selection or whole page. Capture the selected text before toolbar focus moves. If it is unavailable, ask for a fresh choice. Show the chosen text, any additional context and the model before sending. Start a fresh session for each run. A shortened preview over a full stored packet would still retain the rest of the pad. Construct the packet from the chosen text and keep the rest out of tools, history, retries and profile defaults.

Use only reviewable creation and linking commands for Process. Never apply a partial response or modify the source. Make pending review reachable from the Scratchpad after reload. Decline and Stop must leave writing intact. Explain that requests already sent cannot be recalled and that saved requests travel with the world. A changed selection or new source needs a new explicit choice. Refuse stale acceptance without erasing later writing.

## 4. How does a conversation start and survive a retry?

Use one Discussions entry with a composer and accessible lists. Keep the [existing routes](../../../app/src/app/tab-routes.ts) and saved keys, including topic IDs, resolved and archived lists and scoped links. Old Inbox links still reach raised topics and retained contradictions. Count contradictions in Continuity independently of raised topics.

Keep a new unsent message on its subject. For a passage, host the draft on the scene discussion route. Keep the precise anchor and quote in memory. A second selection must return to an unfinished composer with an explanation instead of retargeting its text. Let the writer send or explicitly discard before changing the selection. Keep open-beside behavior. Only a stored topic gets an individual topic URL. A separate persisted draft tab points to nothing on reload. Guard dirty departure and keep typing across tab changes. Create a topic with the first durable message and a short title derived from its normalized text. Let the writer rename it inline after sending. Preserve earlier titles, edited prompts and requests. Keep generated topic context out of profile defaults.

Identify an unanswered turn by its durable message and run, never by matching text. A retry can start the missing run, resume one in progress or attach a finished reply. Recheck that the subject is still active and the chosen context is safe before sending. Never send on reload alone.

Use chapter IDs and active scenes in telling order. Include full active linked article prose. Keep passage anchors and fallback. An explicit Scratchpad discussion binds the chosen excerpt to its thread. Show what history will accompany replies and start a separate thread for a different excerpt. An ID or old link alone grants no access to the pad.

Ordinary discussions currently have mutation tools. The question of routing those edits through review is reserved for the owner. Neither the direct retry fix nor the new scopes confer new permissions. Review for Scratchpad Process is required regardless.

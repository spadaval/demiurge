# Review story changes and discuss the writing

The [authoring brief](../../../docs/shaping/demiurge-ia-authoring-rework.md) sets the direction. Use the current story commands, active views and storage adapters. Do not change the source text while processing a Scratchpad. A writer can rename a discussion inline after sending its first message.

## Baseline at 9564156

On memory and IndexedDB with a simulated model, an approved rename survived a failure recording the tool result. Resuming after a writer rename applied the old suggestion again. Two runners reported success on one session but only one of their new messages survived. Even before resumption, approval replaced a newer name. A failed membership link left a new person behind. Reversing the order created the person without the requested link.

An ordinary discussion offered story mutations by default. Its article request contained the writer's question but omitted the linked prose. A failed send followed by another Send stored two copies of the question. Renaming retained the topic ID. At 320, 860 and 1,400 pixels the World Talk link opened a list, New topic focused a required title, and reloading an unsent draft reopened a missing topic.

## 1. What happens if a save or a run is interrupted?

Save the mutation, tool answer and session position together. The [story store](../../../app/src/story/store.ts) already accepts companion writes when saving a document. Keep command validation, Trash holds and rollback there. The [runner](../../../app/src/agent/runner.ts) owns the log and supplies its writes. Report success only after commit. An older unanswered mutation whose outcome is unknown needs a clear refusal and a way to decline it. Inferring success from matching current values would confuse a writer edit with a tool result.

Hold one run per adapter and session ID, including start and configuration, across runner instances. Release it on every exit. Keep the [story queue](../../../app/src/storage/queue.ts) for short local transactions. Holding that queue while a provider answers would block unrelated writing and could deadlock a tool that queues its own command.

## 2. What exactly does a writer accept?

One review covers a connected set. Stage the offered and validated commands against a private copy of the canonical story. Allocate stable IDs once. Resolve dependencies before applying, including forward references. Reject a set with missing, ambiguous or cyclic dependencies. Keep the order of successive edits on the same target. Display the actual changes, including related records and effects implicit in a command. Partial selection can strand dependencies and is outside this mission.

Capture the original values of affected fields and relationship endpoints, including absence, before they can change during review. Recheck inside the writer queue and compare the proposed effects again. Keep unrelated edits. Refuse stale changes, altered ownership, reused IDs or a target in Trash. A timestamp alone cannot distinguish a changed name from a change to notes. Never remint an ID on acceptance.

Store the proposal with a stable identity and recoverable state in the existing agent records. Apply through the writer transaction and mark the set applied in that same batch. Serialize competing accepts and declines, including across panes. Pending proposals must be inert on ordinary resume, replay and import. Validate before use and version any incompatible representation so earlier code cannot run a proposal as an unanswered tool. Keep earlier files and checkpoints readable. This is local atomicity. Sync still reconciles records independently.

## 3. What does Process send?

Explicitly choose selection or whole page. Capture the selected text before toolbar focus moves. If it is unavailable, ask for a fresh choice. Show the chosen text, any additional context and the model before sending. Start a fresh session for each run. A shortened preview over a full stored packet would still retain the rest of the pad. Construct the packet from the chosen text and keep the rest out of tools, history, retries and profile defaults.

Use only reviewable creation and linking commands for Process. Never apply a partial response or modify the source. Make pending review reachable from the Scratchpad after reload. Decline and Stop must leave writing intact. Explain that requests already sent cannot be recalled and that saved requests travel with the world. A changed selection or new source needs a new explicit choice. Refuse stale acceptance without erasing later writing.

## 4. How does a conversation start and survive a retry?

Use one Discussions entry with a composer and accessible lists. Keep the [existing routes](../../../app/src/app/tab-routes.ts) and saved keys, including topic IDs, resolved and archived lists and scoped links. Old Inbox links still reach raised topics and retained contradictions. Count contradictions in Continuity independently of raised topics.

Keep a new unsent message on its subject. A separate persisted draft tab points to nothing on reload. Guard dirty departure and keep typing across tab changes. Create a topic with the first durable message and a short title derived from its normalized text. Let the writer rename it inline after sending. Preserve earlier titles, edited prompts and requests. Keep generated topic context out of profile defaults.

Identify an unanswered turn by its durable message and run, never by matching text. A retry can start the missing run, resume one in progress or attach a finished reply. Recheck that the subject is still active and the chosen context is safe before sending. Never send on reload alone.

Use chapter IDs and active scenes in telling order. Include full active linked article prose. Keep passage anchors and fallback. An explicit Scratchpad discussion binds the chosen excerpt to its thread. Show what history will accompany replies and start a separate thread for a different excerpt. An ID or old link alone grants no access to the pad.

Ordinary discussions currently have mutation tools. The question of routing those edits through review is reserved for the owner. Neither the direct retry fix nor the new scopes confer new permissions. Review for Scratchpad Process is required regardless.

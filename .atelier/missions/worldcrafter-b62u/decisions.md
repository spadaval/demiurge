# Protect newer writing and explain what goes into a request

## What the writer needs

The [authoring brief](../../../docs/shaping/demiurge-ia-authoring-rework.md#5-reconciling-documenttools-and-night-edition) keeps beats, alternatives, presets, links and citations alongside inline continuation. The writer needs to know what went into a request, which changes are still safe to accept and what a scene has established so far.

## Observations at 8c324a9

Only the Mission 3 result changed between this build and 3f6b3da. The following local Chromium trials used synthetic writing and simulated responses at 320, 860 and 1,400 pixels.

- On a new article, Bookkeeping suggested a summary. After the writer saved a different summary, Apply remained enabled. Reload showed the older suggestion in place of the writer's summary at all three widths. The prose had stayed the same. The same failure reproduced through the story commands for an actor, object and entity.
- In a saved scene, switching to World home and back discarded a Describe preview and its direction. The saved prose survived. The same trip removed a pending Bookkeeping suggestion. On a new article, the first letter kept editor focus but moved the writing down by 116, 59 and 42 pixels respectively.
- Write & revise showed raw request JSON. The fresh-scene Prompt slip correctly said “Facts as of this scene” without an empty card list. In the unified context fixture with zero manual pins, the saved viewer called the linked Brass Lamp “pinned”. Manually pinning it produced the same reason. The builder recorded the matching aliases Old Salt and the Red Queen but the viewer only said “mentioned”.

## Additional storage trials at 3f6b3da

- On a person, object and place, the writer's summary was first in the queue. Apply read the earlier summary while the writer's batch waited, then overwrote the completed edit. This reproduced in all six trials across memory and simulated IndexedDB.
- During an interrupted saved proposal decision, closing the review while the connection reopened still let Accept or Decline commit after a failed first batch. The connected adapter retries the batch below the story transaction's last validity check.
- With the review still open, replacing the saved proposal during the same pause let the retry overwrite the replacement. Both proposals used the same ID. This was a simulated replacement inside a local adapter.

## Decisions

### 1. Authorize only the reviewed change

Keep per-suggestion Apply and Dismiss. A Process set is indivisible. Turning an ordinary Bookkeeping pass into one such set would couple unrelated suggestions and expand that producer's vocabulary. Instead share the proposal planner's field, identity and effect checks with a single immutable plan for each suggestion. Make the first delivery an end-to-end fix from a simulated review through Apply and reload. Word comparisons later use those exact values.

Start from the typed StoryCommand that Bookkeeping has already constructed for one suggestion. Factor out checks shared with the proposal planner below tool parsing. Keep both the generic PROPOSAL_MUTATIONS list and the explicit PROCESS_TOOLS list unchanged. Scratchpad Process supplies its own list, while generic staging can default to the broader vocabulary.

A connected adapter can replay a batch after a failed attempt. For guarded decisions, keep the writer queue held and revalidate the exact reviewed content, live source and authorization before retrying a write. If the first attempt committed, reconcile the saved outcome without repeating the effect. Preserve normal reconnect behavior elsewhere.

Bind the target, referenced identities and labels, source document, active alternative, field values including absence, and intended effect to what was reviewed. At the serialized story write, compare the active target and expected effects with canonical records and generation markers. Preserve unrelated fields, including notes. Refuse an unfinished edit to the target field. Check the live editor and branch again at the last write boundary, including a retried batch after reconnect. A React check before queuing misses that gap.

Use the same active story snapshot for the review and its queries. Stop further disclosure if the source becomes unavailable. A restored owner can still have the same identity marker and fields. Compare the generation of the separate Trash record for each affected identity too. This catches a remove and restore between reads. A change to some other record’s Trash state alone does not invalidate an approval.

In memory, preparing and applying the same fact twice produced two IDs. The same happened with a discrepancy. Reserve the proposed identity once. A collision or uncertain acknowledgement must never allocate a replacement on retry. Prefer refusing an ambiguous outcome with a clear way to check the saved record over guessing that a matching value proves who wrote it. Preserve the ordinary story write notifications and guards. Do not give a model a live edit tool.

### 2. Follow the document across panes

Start tracking anchors with each eligible writable document session. A toolbar effect runs too late for edits before mount. Exercise slow annotation reads and the adopted first article editor. Keep a stable space for the responsive controls and save status before the first keystroke, without creating an empty document. Keep all four tools in reach.

Hold unfinished work in memory in the current workspace, separated by world, version and document. A tab, editor instance or component can disappear while work remains. Keep explicit requests and their Stop controls reachable on return. Never start another request just because a pane mounted. Keep background review opt-in and respect its limits. Do not retain every old editor or store new copies of private writing in backups.

Revalidate the source content, ownership, branches and target on return and before use. Neither JavaScript object identity nor a surviving block ID proves that a preview still applies. Leave stale drafts available to copy or discard. Link unfinished work to a reachable recovery action even after a tab closes. Protect departure, checkout and removal, invalidate late callbacks and release guards on settlement. Active writes also guard automatic checkpoints. An idle comparison alone need not stop them.

Show a pending indicator when a tool is collapsed. World home should lead straight back to the document and tool even after the tab closes. Protect affected requests, insertions and writes from removal. Idle previews and reviews alone allow removal when the existing save and editing guards permit it. On a failed removal restore the previous working state. On success withhold the removed text and suggestions. Leave only restore guidance and explicit discard in recovery. For a missing target allow discard without requiring restoration. After restoration the writer can copy or discard the stale work, but must review again before applying. Stale results must not start new model calls.

### 3. Explain the stored request

Share the read-only parts of Prompt's breakdown and bible sections with Write & revise. Show the actual task from `instruction.text`, including a beat brief when present. Write & revise supplies a task with a null writer instruction. A viewer that shows only `instruction.writer` would leave it out. Keep editing, pinning sections and Send in Prompt. Distinguish the original assembly from later edits and let the writer read the actual messages or completion text.

For new cards, capture manual pin and scene link separately as optional, validated display data alongside the existing version 3 fields. Retain both if they overlap. Use the stored mention name for matches, including aliases. Record reasons while assembling, before deduplication loses the distinction. A viewer-only relabel would guess wrong. The current app supplies no manual card pins, but the builder accepts them and older saved records cannot distinguish them from links. Use a neutral explanation for ambiguous old records. Keep older parsers able to read new requests and leave old records untouched.

Keep the priority and budget rules intact. In particular, scene links compete after prose window growth, and a mention can lose its place to a more recent one. Use the actual saved decisions to explain cuts, exclusions and limits. Compare the outbound payload before and after adding explanations. Opening one must not gather today's world or send again.

### 4. Check the scene without inferring new facts

Offer a compact, on-demand check on the scene record in the inspector. Planned scenes and readers must be able to open it without creating a document or mounting a writable toolbar. Link to the same check from written prose. Read saved beat annotations without creating a mutating controller. Keep the four toolbar buttons unchanged. Read active records for that scene. Use story time for events and the viewpoint character, and telling order for the reader. Show the opening state separately from the scene's depicted events, disclosures, withheld material and changes of belief. Use existing learning and chronology functions, with evidence and names for the records shown. Distinguish an uncertain time or missing viewpoint from a known state.

A direct check of `viewpointGap` on one fact returned `undefined` in three cases. The fact was untracked, explicitly known, or believed. Consult the underlying knowledge and version records before labelling it. Show untracked information explicitly for relevant facts. Missing evidence must never become a claim of knowledge or ignorance. Keep the knowledge model question in worldcrafter-lfyv open.

Show beat intentions alongside the typed record. A note saying what to reveal or hold back is the writer's plan. It cannot establish what the reader or character knows. Never infer references from the wording, persist a second timeline, change prompts or contact a model to open the check.

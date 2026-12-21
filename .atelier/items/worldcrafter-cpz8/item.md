---
schema: atelier.item
schema_version: 3
id: worldcrafter-cpz8
title: Process a Scratchpad selection or the whole page without changing the original
status: changes_requested
mission: worldcrafter-ygt7
labels: []
priority: medium
blocked_by:
- worldcrafter-t0jq
implementers:
- thread:delegated-task:command%3Amcp%3Ab9b2666f-9f91-429a-8f99-ef883d0ec4a2%3Adelegate-task%3A60031e6a-a130-458c-b218-e7686938cb15
- mcp:8a68f758-f2c4-4115-a4b8-de1ef162f891
ready: null
trivial: null
caused_by: null
created_at: 2026-12-21T03:23:59.773Z
---

## Goal

Offer Process on the live Scratchpad for a selection or the whole page. Let the writer see what will be sent and review the resulting set before changing the story.

## Done when

- [x] Preserve the chosen text across toolbar focus. A lost selection cannot send the whole page. Exercise selection after an earlier whole-page run. Verify outgoing calls, saved packets, history, tool results and retries exclude unselected pad text.
- [x] With a simulated model create linked entries, facts and drives through the shared review. Test failure, cancel, retry, reload, switching and edits during generation. Never replace or clear the source. Retain first-save and ordinary context isolation.
- [x] Check keyboard, touch, split ownership and reader restrictions. Update PRODUCT.md, DESIGN.md and the relevant request documentation.
- [x] Start a stage-mode proposal through the shared service. Include model work and stage writes in the departure and checkout guards. No interrupted Process run can reach live execution on resume.
- [x] Use the configured agent profile and one outstanding set per world. Show the pending review before another run. Test mixed steps with forward references, caller-supplied IDs, a failed final response and isolated retry using the staged contract.
- [x] Run `bun run check` in app.

## Scope

Scratchpad input, explicit payload preview, isolated run and return to review. No automatic submission or new chat destination.


## Report

The live writable Scratchpad now offers Process selection and Process whole page.
Both open a full chosen-text preview with the configured Agent model, destination,
instructions, tool schemas and model options. Send for review is explicit. The
preview records that additional context and earlier conversation are absent,
that requests already sent cannot be recalled, and that saved requests travel
with the world. Readers and split mirrors have no producer. The existing saved
review UI handles acceptance and decline offline without changing the pad.

Process uses `services.reviews.stage` and the shared staged contract. It offers
only `addActor`, `addMembership`, `addDrive`, `addFact`, `addObject`, `addEntity`,
`addFolder`, `fileArticle` and `addEvent`. It offers no queries, updates to existing
fields, removal, source replacement or prose commands. Each confirmed run and
retry has its own fresh stage ID and no earlier attempt's messages or commands.
Forward references and supplied canonical IDs use the shared graph validation.
Ordinary discussion policy and profile defaults are unchanged.

The reusable `scratchpadSelection` boundary captures an exact cross-block range
through keyboard or pointer toolbar focus. Missing, collapsed, out-of-bounds,
changed or disposed choices cannot authorize a broader request. Whole page is
always a separate explicit choice. Preview changes need a fresh choice. Closing,
unmounting and pagehide invalidate an unsent preview. The second round below revises how
the writer returns to a completed review.

The confirmed source/spec and model binding are copied synchronously before the
story queue, including nested sampler options and the tool offer. The preview
receives separate presentation copies. The reported baseline is covered on both
memory and IndexedDB: decline a whole-page proposal, hold the story queue, start
a selection, mutate the caller's source, context, system prompt, offered tools,
step limit and binding, then release. The outgoing request and the durable
selection record retain the original choice and model. JSON and Git round trips
also retain that record without the unselected sentinel. Earlier whole-page
records still contain their explicitly sent source, as expected.

The initial collecting write checks exclusivity under the story queue. Concurrent
producers, panes and a new workspace cannot start around a pending or collecting
set. Either Process button opens an existing outstanding review first. A recovered
collecting set is inert and can only be inspected or declined. Unsupported saved
reviews refuse another Process run until opened in a compatible app. Failed and
cancelled attempts allow a new explicit choice; they supply no acceptable subset.
The model wait, stage writes and final inventory refresh remain guarded through
settlement. A last callback immediately before publication prevents Stop after
the queue-time check from publishing a pending set.

A mounted first-save regression found that adopting the draft editor into a
DocumentSession replaces its primary onChange callback and previously dropped
independent selection observers. Independent observers now belong to the editor's
stable change hook. Sources keeps its existing subscribeEditor API through that
hook. The original editor, first-save document identity and autosave remain intact.

Validation:

- `NODE_OPTIONS=--max-old-space-size=4096 bun run check` passed on the submitted
  code: TypeScript, Biome (398 files) and 2,944 tests across 139 files, with zero
  failures. `atelier check`, `atelier check --staged` and whitespace checks pass.
- Simulated Process tests on memory and fake IndexedDB create linked people,
  membership, a fact and a drive over multiple steps with forward references.
  They inspect actual outgoing fetch bodies, confirm no story mutation before
  review, accept once offline, reject overlapping/reopened producers, fail the
  final response, Stop, invalidate, refuse live resume, and retry with a fresh
  isolated source. Public preview mutation cannot change the sent request.
- Mounted Strict Mode tests run at 320, 860 and 1600px. They cover first save,
  whole-page preview followed by a new selection, toolbar focus and lost range,
  Escape and return focus, continued writing without focus theft, full operation
  guards before and after flush, source preservation, reload without sending,
  pending-review return, readers, mirrors, edited previews and pagehide.
- All new actions and disclosure summaries have at least 44px targets. The parent
  owns Chromium keyboard, pointer/touch and layout trials; happy-dom does not
  establish actual browser layout or physical phone behavior.
- The existing proposal suite checks mixed query/mutation steps, field staleness,
  atomic/idempotent decisions, unsupported readers, JSON/Git history, Trash,
  failed saves and replay isolation. The saved-review test's terminal-state
  assertion now scopes decision controls to its own panel, allowing the separate
  Process toolbar on the same sheet.

No server, watch, build, live model, live service, delegation, independent review,
merge or push was used. The parent owns independent review, Chromium trials and
merge. Tests do not establish provider quality, cross-device sync, deployments,
service-worker behavior or physical phone behavior.

### Exact reviewer task

Run `atelier review worldcrafter-cpz8` in /home/supadava/projects/demiurge in a
fresh review thread. Read AGENTS.md, worldcrafter-ygt7 decisions sections 2-3,
this item, docs/rebuild/story-proposals.md and the full branch diff. Independently
reproduce the held-queue mutation regression after declining a whole-page set on
both memory and IndexedDB. Check that changing the caller's source, binding,
nested model options and offered tools cannot alter outgoing requests or saved
selection packets, including JSON/Git history, queued answers and fresh retries.
Test a new pad's first save, exact cross-block selection through keyboard/pointer
focus, stale/lost/collapsed ranges, whole-page choice, preview edits, Stop, failed
final response, model failure, overlap, reload, continued typing and focus. Check
that Process uses only the configured Agent profile, previews its exact first
request, offers only reviewable creation/linking tools, and keeps one outstanding
set per world across panes and reload. Exercise multi-step forward references and
canonical supplied IDs through the shared saved review, stale acceptance, readers,
split mirrors, and full departure/Versions guards through model and save lifetimes.
Confirm interrupted staged records cannot enter live resume and ordinary discussion
policy is unchanged. Check keyboard/touch and 320/860px behavior, run the required
app check, and issue an independent Atelier verdict. Keep servers, builds, live
services, delegation, merge and push out of the review's changes. The parent owns
separate Chromium trials and merge.

### Round 2

I took over after 1-kcbx. Both blocking findings reproduced in Chromium.
Closing a declined review and returning to the pad reopened the panel and
showed a stale "Ready to review" message. Now only a new completion can open
a review automatically. The saved list owns the outcome. Pending, declined
and accepted reviews stay closed across navigation and release the Versions
and departure guards. A writer who is typing can finish and open the review
from the saved list.

After a whole-page preview, choosing Process selection with a collapsed
range showed a refusal but left Send for review active. Pressing it sent the
whole page to a simulated provider. Choosing a scope now immediately revokes
the prior preview, including when the new choice fails. The selection
observer also records the range left by a batch that edits and selects
together. A regression test confirms it survives blur (1-kcbx.3).

Chromium exposed a separate way to lose the passage. While the response was
held, I clicked back into the pad, pressed Ctrl+End and entered text. Slate
inserted at the browser caret but restored the old selection. The next input
replaced the passage. At 320px a completed review also pushed the editor to
a position more than 3,900px below the top of the viewport while it still
had focus. The writable pad now reads the browser range on blur and
reconciles a stale expanded selection before input. This also captures a
selection immediately after first save. An incoming review leaves the caret
visible while the writer types.

An immediate arrow after Ctrl+Home or Ctrl+End also moved from Slate's older
position. The pad now checks that position before a horizontal arrow. I used
Shift and the arrow keys in both directions to select across two paragraphs
at each width. I checked the actual selection before activating Process.
Each preview and first request matched those words.

I ran isolated Chromium trials at 320, 860 and 1,400px. I declined a whole
page, set a two-paragraph DOM selection and tapped Process selection. I
failed the last response, then used Shift+Tab and Enter to retry with a
reverse DOM selection. The preview matched the first outgoing body. The
selection requests and saved proposals excluded both surrounding markers.
Nothing changed in the story until acceptance after reload. Two actors, a
membership, a fact and a drive appeared together, and the original pad
survived reload. Changing the preview source or refusing a selection sent
nothing. Stop and continued typing preserved later edits. At 320px the caret
stayed inside the 720px viewport after the set arrived. In split panes one
editor owned Process and a second browser tab could inspect the saved set
without creating or accepting one.

These trials used synthetic writing, intercepted responses and disabled
service workers. They do not verify physical phones, Safari, live providers,
deployed service workers or cross-device sync.

The revised submission passed the 32 focused tests and the full app check.
TypeScript and Biome passed. All 2,951 tests passed across 139 files.
The existing React act warnings remain. The held queue trials on memory
and fake IndexedDB again kept both the original model and the selection
in the outgoing calls and stored attempt.

For re-review, check both refusals and ordinary choices when changing scope
mid-preview. Check closing pending and terminal panels across navigation
and pane changes. Exercise rapid first-save selection, mixed edit and
selection batches, a collapsed caret in a previously selected passage,
intentional replacement of selected text, and typing through completion.

### Responses

- 1-kcbx.1: fixed in b375a2c078b58e5dd9ecb56d442e9d5bfaf6b37e
- 1-kcbx.2: fixed in b375a2c078b58e5dd9ecb56d442e9d5bfaf6b37e

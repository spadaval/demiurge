---
schema: atelier.mission
schema_version: 3
id: worldcrafter-ygt7
title: Review story changes, process Scratchpad ideas and discuss the writing in place
status: open
labels: []
lead: mcp:8a68f758-f2c4-4115-a4b8-de1ef162f891
planners:
- mcp:8a68f758-f2c4-4115-a4b8-de1ef162f891
ready: null
created_at: 2026-12-21T03:22:02.930Z
---

## Why

On 19 December 2026 the owner asked for a free place to collect ideas and a way to discuss the writing where it lives. On 20 December the owner chose inline renaming after the first message. At b46a69b an interrupted agent can repeat a rename over newer writing. A failed link can leave half an idea in the story. A discussion requires a title before the writer can ask anything.

## Outcome

The writer can turn a chosen passage or the whole Scratchpad into a reviewable set of linked story changes. Acceptance applies the set once. Declining leaves the writing alone. The writer can ask a question from the relevant page, get back to it from Discussions, rename it and follow earlier links.

## Success criteria

- With a simulated model, inject failures around each mutation commit and reopen on memory and IndexedDB. Prove that the story and recorded answer agree, resuming cannot repeat a committed edit, and two runners on one adapter cannot lose a message. Exercise earlier logs, replay and ambiguous pending edits.
- Propose a person, group and membership out of order. Verify no story change before acceptance. Test one atomic acceptance, missing and cyclic references, duplicate acceptance, cancel, failed writes, restart, stale fields, unrelated edits and Trash. Check accepted and pending state through JSON and Git history. Older readers must not silently run pending calls.
- In the editor, Process a selection across blocks and then the whole Scratchpad. Inspect simulated outgoing requests and saved steps with distinct text inside and outside the selection. Check a fresh selection after a whole-page run, empty selection, provider failure, Stop, retry, reload and continued typing. Both acceptance and refusal leave the source intact.
- Start with a question, rename it inline after send and reload. Interrupt the first and later sends before and after starting a run. Retry once, then deliberately repeat the question. Verify stored counts, links, edited requests, legacy prompts, archived and resolved threads, and no dead draft tab.
- Exercise World, scene, passage, article, chapter and explicit Scratchpad discussions. Inspect the actual request for article prose and active chapter order. Check stale passages, hidden owners and missing documents. Follow saved tabs and old Talk, Topics and Inbox links. Verify the pending contradiction count and open the retained contradictions through Continuity.
- Run `bun run check` for each item and assembled master. Check focus, error recovery, read-only and split panes, checkout protection and world isolation. Walk the new controls at 320, 860 and desktop widths. Update PRODUCT.md and DESIGN.md as behavior changes. Leave review density and discovery to the owner. Simulated providers and local tests cannot verify live models, cross-device sync, deployments or physical phones.

## Scope

- **Enablers.** worldcrafter-a8dl commits edits with agent results. worldcrafter-t6ke stages connected changes. worldcrafter-70wn protects checkout during pending work. worldcrafter-221a ties a retry to its unanswered turn.
- **First complete path.** worldcrafter-t0jq presents a saved set for review. worldcrafter-cpz8 connects Process to that contract. Land both safety items before Process.
- **Discussions.** worldcrafter-598n starts and names a discussion. worldcrafter-6fs0 supplies active article and chapter text. worldcrafter-tcct reuses the Process selection boundary for a Scratchpad discussion. worldcrafter-owhi consolidates navigation and keeps contradictions visible.

Keep the existing story commands and the two primary places. Exclude a global chat sidebar, new models, automatic Scratchpad disclosure, passage rewriting, migration of bookkeeping suggestions, authoring tool changes, global search, counts, manuscript export and purge. No model-raised topic tool is required.

## Authority

The owner delegated implementation of the [authoring brief](../../../docs/shaping/demiurge-ia-authoring-rework.md), local tests, independent reviews, Atelier merges and pushes to master. The lead decides reversible engineering details. Scratchpad Process always requires review. Changing the approval policy of ordinary discussions needs the owner's answer. Leave that behavior unchanged until decided and continue independent work. Pause any affected step for product judgment, irreversible changes, credentials, spend, security or data loss. No deployment, live service changes, dev servers or watches.

## Result

A writer can turn a Scratchpad excerpt into linked story changes, review them offline and accept or decline the set. Discussions open on the writing itself. All ten items reached master. An independent checkpoint verified all six criteria at 8c324a9 and repeated the full app check.

- **Interrupted edits.** In memory and simulated IndexedDB, a failed commit left the story unchanged and recorded no answer. A retry applied the edit once. Losing the acknowledgement after commit left one answer, and resuming preserved a writer's later rename. Four older logs with uncertain completion refused automatic execution. The suite also checked simultaneous runners, recorded replay and conflicting execution IDs.
- **Review.** Out-of-order calls produced a linked person, group, membership, fact and drive. Accept saved the five changes together. Decline saved none. The suite covered cycles, missing references, stale fields, unrelated changes, Trash and repeated acceptance. JSON and Git round trips preserved pending and applied reviews. The live runner could not resume a proposal as a session. All nine keyboard trials reopened a decided review without another decision button.
- **Process.** After declining a whole page and forcing collection to fail, the writer chose text across two blocks. The new request included the selection and excluded the surrounding text. Acceptance left the original pad unchanged. A discussion of the excerpt and one of the new article kept separate histories. Tests also covered Stop, retry, a lost selection, typing through completion and reload.
- **Conversations.** The first question supplied the title. Renaming during a held reply kept the same link, and resolving or archiving during a title save preserved both changes through reload. Across 24 interruptions on the two adapters, recovery left one saved question and reply per turn. Four cases needed a second provider call when the first answer failed to commit. Local recovery cannot guarantee single delivery to a model. The suite also exercised deliberate repetition, edited requests and earlier prompts.
- **Context and navigation.** Inspected simulated requests for articles and a chapter with a slash and Unicode in its ID. Its scenes followed telling order, including the unwritten scene. A failed article save kept the question and sent nothing. Seven old links survived the upgrade. Resolving one raised discussion cleared its badge and left the retained contradiction accessible in Continuity. Back opened the topic in the focused pane and kept the other pane's Scratchpad text.
- **Checks.** Each merge passed its check. On master, TypeScript, Biome and all 3,163 tests across 143 files passed. The suite exercised Versions, departure and automatic checkpoints during pending work. Chromium at 320, 860 and 1,400 pixels covered keyboard use, recovery, read-only tabs, separate worlds and split panes where available. PRODUCT.md and DESIGN.md describe the shipped interactions.

The ten items took 23 review rounds. The median time from starting a review to its verdict was 6 minutes 9 seconds. Four new findings appeared after the first rounds. All were resolved. The existing React test warnings remain tracked in worldcrafter-d93c.

The owner can judge whether the review shows enough detail before expanding a change, how easy it is to discover the two Scratchpad actions and whether the lists below the Discussions composer are easy to find on a phone. Ordinary discussion tools retain their existing permissions pending the owner's decision. These checks used local data and simulated models. They do not verify physical phones, Safari, deployed service workers, live models or cross-device sync.

## Plan responses

- 1-ttkm.1: fixed in 413ae963abc312ba894f2e297d1bdf1471d4ebcc
- 1-ttkm.2: fixed in 413ae963abc312ba894f2e297d1bdf1471d4ebcc
- 1-ttkm.3: fixed in 413ae963abc312ba894f2e297d1bdf1471d4ebcc
- 1-a44f.1: fixed in 1fdf9e366ae3edcc1d9fc08244ac6b1a01a407ae
- 1-a44f.2: fixed in 1fdf9e366ae3edcc1d9fc08244ac6b1a01a407ae
- 1-a44f.3: fixed in 1fdf9e366ae3edcc1d9fc08244ac6b1a01a407ae

## Authorization

- Go-ahead from owner for the plan at fecbb60c9bad910453b092000dffe175c201ac75, relayed by mcp:8a68f758-f2c4-4115-a4b8-de1ef162f891, 2026-12-21T03:34:14.175Z: Execute the program across its five sequenced, bounded Atelier missions. Mission 3 covers the shared staged-proposal contract, Scratchpad Process and anchored Discussions. Allow inline renaming after send. Leave any change to ordinary discussion approval for the owner.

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

## Plan responses

- 1-ttkm.1: fixed in 413ae963abc312ba894f2e297d1bdf1471d4ebcc
- 1-ttkm.2: fixed in 413ae963abc312ba894f2e297d1bdf1471d4ebcc
- 1-ttkm.3: fixed in 413ae963abc312ba894f2e297d1bdf1471d4ebcc
- 1-a44f.1: fixed in 1fdf9e366ae3edcc1d9fc08244ac6b1a01a407ae
- 1-a44f.2: fixed in 1fdf9e366ae3edcc1d9fc08244ac6b1a01a407ae
- 1-a44f.3: fixed in 1fdf9e366ae3edcc1d9fc08244ac6b1a01a407ae

## Authorization

- Go-ahead from owner for the plan at fecbb60c9bad910453b092000dffe175c201ac75, relayed by mcp:8a68f758-f2c4-4115-a4b8-de1ef162f891, 2026-12-21T03:34:14.175Z: Execute the program across its five sequenced, bounded Atelier missions. Mission 3 covers the shared staged-proposal contract, Scratchpad Process and anchored Discussions. Allow inline renaming after send. Leave any change to ordinary discussion approval for the owner.

---
schema: atelier.mission
schema_version: 3
id: worldcrafter-9t1b
title: One co-author in a sidebar beside every page, with history that opens on the real app
status: open
labels: []
lead: c932b11b-bcb7-4e7a-bc88-f7e897f0783c
planners:
- c932b11b-bcb7-4e7a-bc88-f7e897f0783c
ready: null
created_at: 2026-12-24T18:33:55.065Z
---

## Why

Sumeet asked for this mission on 2026-12-24, after a morning of using the app: "yes, write it up as a mission and start on the tools."

The Scratchpad's Process hides what it is doing, keeps no history the writer can find, and shows its result in a column with no background or edge. Versions is a small dialog with a second, worse copy of the app inside it. Discussions is a complete agent chat, but it opens in a tab, away from what is being discussed. Behind them are three agent loops: the story agent's, Process's and the bookkeeping review's.

Sumeet's words on what to do about it: "we've kinda built a generic assistant chat sidebar but worse, haven't we? If that's what works, then we probably should just lean into it."

## Outcome

The writer has one co-author, in a sidebar beside whatever page is open. It says what it is doing as it does it, changes the world directly, and shows what it changed. A turn can be taken back whole.

Discuss and Process are still there as ways in, on the pages, passages and records where they are now. Both start a conversation with the same co-author.

A conversation follows the writer from page to page, or is pinned to one subject. Either way it is listed on every page it was about.

The writer can look at any past moment on the app's own pages, with the differences marked, and go back to it. A page's history is in the sidebar. The world's history is a tab. The version being written is chosen under the world's name.

All of it looks designed on Sumeet's two screens: a full 4K desktop window, and the Galaxy Z Fold 7's inner display.

## Success criteria

1. **Six tools, and scripts that call them.** The co-author is offered `search`, `read`, `write`, `editProse`, `remove` and `check`, and `run`, which runs a short script that calls those six. There are no others. A test counts them. Another shows that every story command an agent could give before can still be reached, or is on a list in `docs/rebuild/story-agent.md` with the reason it is not.
2. **One write, many records.** One `write` call creates people with goals, groups and knowledge, events with participants and causes, and scenes that name them, in any order. It is one change in the history. If any part is refused, nothing is written and the answer names the part.
3. **Models can use them.** Real models that Sumeet uses each turn at least three Scratchpad pages into records through the new tools. The report gives rounds, refused calls and mistakes for each, and what was changed in the tools because of them.
4. **One loop.** Discuss, Process and the bookkeeping review run on the same agent, built on `pi`. The other loops are deleted, and a search for their entry points finds nothing.
5. **Long conversations go on.** A scripted conversation several times longer than the model's window continues after compaction, and what the writer sees of it is still whole.
6. **Conversations belong to the world.** They survive a reload in the middle of a turn. What was said travels in a backup with history. `bun run check:sync` starts a conversation in one profile, reads it whole in the other, and goes on with it there. Discussions from before can be read and carried on, those another device wrote with today's build included, and a device on today's build and one on the new one don't damage each other's.
7. **Nothing waits for approval.** No accept or decline step is left on what the co-author does. A test takes back a turn that wrote many records, after later writing, and keeps the later writing.
8. **The past is the real app.** Any change in the history opens the app's own pages at that moment, read-only, with differences marked. Restore goes to the moment shown.
9. **Two screens.** `bun run shots` takes every main page and the sidebar at the 4K window's and the Fold inner display's sizes, and an independent design review of those pictures finds nothing that looks broken or cramped.
10. `cd app && bun run check`, `bun run build` and the browser checks for the changed pages pass on each item and on assembled master.
11. **A script is one change, and can reach nothing else.** What a script did lands as one change with one Undo, or not at all if it fails or runs too long. A check in the built app shows that a script can't reach the network, the browser's storage or the page, and that one that never ends is stopped while the app goes on answering.

**For Sumeet to judge:** whether the co-author is good to work with, whether he can tell what happened and go back, and whether it looks right on his desktop and his Fold.

**Not proven when this closes:** that the co-author does as well on a second device, where it has what was said but not its earlier tool results; that its ideas are good; models Sumeet doesn't use, and screens between his two.

## Scope

In order:

1. **Enabler: the tools.** worldcrafter-ref9. The story agent that runs Discussions today gets them first, so they are used and tested before anything else changes.
   Then worldcrafter-saek adds the script tool to them. Nothing else waits for it.
2. **Walking skeleton: the agent.** worldcrafter-2tw1. One conversation on `pi-durable`, with the new tools, kept in the world.
   Then worldcrafter-9gxz: each message can say what it is about, which the sidebar needs.
3. **The sidebar.** worldcrafter-f31n. Following, pinned, Discuss, live progress, taking a turn back, and the layout for the two screens.

   **Stop here for Sumeet.** He uses the sidebar on both screens and says to go on before worldcrafter-qltf deletes anything and before worldcrafter-kdz0 is built in its frame.
4. **Process.** worldcrafter-qltf. Process and the bookkeeping review become messages to the co-author, and the old loops go.
5. **History.** worldcrafter-kdz0. It needs only the sidebar's frame from worldcrafter-f31n.
6. **Versions.** worldcrafter-swgq. The dialog goes once history has its new places.

Out of scope:

- Changing what kinds of record a world has. worldcrafter-khao decides about `Fact`.
- Generated text inside a scene: Generate, Write & revise and beats stay as they are.
- Story trees, MCP access for outside agents, and agents working while the app is closed.
- Layouts made for windows between the two screens. They have to work there, not look their best.

The choices and why are in [decisions.md](decisions.md). What was checked in the code is in [architecture.md](architecture.md).

## Authority

Sumeet decided on 2026-12-24:

- No approval, versioning instead. "That's a general policy everywhere."
- Text may move when a panel opens. "Things shifting is a _very_ small price to pay for well designed interfaces."
- The two screens above are the only targets.
- Discussions and Process are replaced underneath, "but we still want the affordances".
- `pi` runs the agent.
- A tool that runs code: "Should we just introduce a code-mode tool? That would likely be better than whatever is in there..." It runs in a sandboxed iframe, not on Cloudflare: "I guess the iframe will do for now then."
- Build it: "Implement both the versioning thing and this tool simplification misison."

The lead decides reversible engineering and layout. Ask Sumeet for the Fold's inner size before worldcrafter-f31n starts, and to try the sidebar once it lands (Scope, 3). Ask him before deleting a world's saved conversations or history, spending on models or using credentials beyond what he gave for the test in criterion 3, and widening the scope. Pushing `master` deploys the live site, so every item leaves the app usable. No dev servers, watches or skipped checks.

## Plan responses

- 1-4ute.1: fixed in e4a901987b0fd4c6f2a7e8b24b35629e371f4d55
- 1-4ute.2: fixed in 9ce969fde8f0c48f5228b9ef0b0c980d0be75bc0
- 1-tdi4.1: fixed in 922d4beb50500561319cb4b6ea9f9d62e89085a8
- 2-jrqt.4: fixed in ed7a6645a2cfa0757e4470686934e0f6d3c2b29c
- 2-jrqt.5: fixed in c941e804e7156f747a26be4760fe6107642cedb0
- 2-jrqt.6: fixed in c6996446188d2d7efebbe37c9ba6bde5e2c47e8a
- 3-z0ie.1: fixed in 4e71eacf4b43c7b24031721c8f46c6a4fbc08c60
- 3-z0ie.2: fixed in 4e71eacf4b43c7b24031721c8f46c6a4fbc08c60

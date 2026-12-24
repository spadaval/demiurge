# Decisions

## 1. Six tools, shaped like records

The story agent is offered 111 tools, 96 of them edits, because each story command became a tool. Their definitions are about 13,000 tokens in every request. Adding a person with a goal, a group and something they know takes four calls with four IDs.

In the five story trials the model had a shell instead, and wrote its own helpers to batch: about 27 to 32 commands in each outline call (`docs/rounds/round-3` to `round-5`, "Shape of use").

Options:

- **Load tools on demand** (`pi-durable` has a tool search). Rejected: it hides the bloat and adds a step where the model guesses what to look for. Sumeet: "it's okay if our tool schema is bloated, tool search will fix it? Really?"
- **One tool for each kind of record.** Kept as the fallback if models handle one large `write` badly.
- **Six tools, chosen.** `write` takes what records should say, and code works out the commands. What belongs to a person or an event is a field on it. The first draft is [tools-draft.txt](tools-draft.txt); worldcrafter-ref9 owns the final shape.

`write` is compiled to the existing commands and saved by one transaction. So the story's rules, the history, undo and the report of what an edit made stale all go on working.

## 2. `pi-durable` runs the agent

Three loops do one job today. `pi-agent-core`, which the bookkeeping review uses, has the loop and message queueing but no compaction or storage. `pi-durable` adds saved conversations, compaction, sending a message during a turn, and resuming after a crash. In a trial in Chrome with a scripted model it ran two tools, compacted a conversation to under half its size, and still had the summary after a reload. The bundle was 117 kB compressed, some of which the app already ships.

It is marked experimental and changes without notice. So its version is pinned exactly, one module of ours imports it, and nothing it defines is a storage format of ours that we can't read without it.

If the skeleton shows it can't keep conversations in the world's own storage, the fallback is `pi-agent-core` with our storage and `pi`'s compaction approach.

## 3. Conversations are kept in the world

`pi-durable` comes with an IndexedDB store of its own. Left there, conversations would miss backups, sync and the link from a change to the turn that made it. worldcrafter-2tw1 settles how they are kept in the world's records. worldcrafter-qzzq, in mission worldcrafter-ezlm, is building sync for today's sessions, so the shape is agreed with that mission's lead before it is built.

## 4. One co-author, and a subject for each message

Sumeet asked what one would be chatting with: the world, the page, a character or a co-author. It is always the co-author. The rest is what the message is about.

- **Following** is the default. The message box shows the page that is open, and the next message is about it.
- **Pinned** is what Discuss starts on a passage, a record or a chapter. The conversation stays on that subject.
- A conversation is listed on every page it was about.
- The co-author has no memory between conversations but the world itself.
- The Scratchpad's text goes to the model only in a message whose box shows the Scratchpad when it is sent.

This replaces the rules in `docs/rebuild/talk-pages.md` that every discussion has one subject and that there is no general chat.

## 5. No approval

Process stages its changes for review, and the bookkeeping review asks. Both go. What the co-author does lands, is shown under the turn, and can be taken back whole with Undo. A turn stopped halfway leaves what it had done, with the same Undo.

Undo takes back one turn and keeps later work. Restore, in the history, takes the page or the world to a moment.

## 6. Two screens

Pages were designed and checked at 1440 by 900 and at phone widths, and a check failed any panel that moved the prose. New things were squeezed into margins and popups. That rule and its check go. `bun run shots` takes 4K and the Fold's inner display by default. Public figures for the Fold disagree, at 984 by 1092 and 750 by 832 CSS pixels, so its size has to be measured on the phone before worldcrafter-f31n settles the layout.

# Decisions

## 1. Six tools, shaped like records

The story agent is offered 111 tools, 96 of them edits, because each story command became a tool. Their definitions are about 13,000 tokens in every request at four characters a token, or 26,000 by the app's own estimate, which counts two bytes a token. Adding a person with a goal, a group and something they know takes four calls with four IDs.

In the five story trials the model had a shell instead, and wrote its own helpers to batch: about 27 to 32 commands in each outline call (`docs/rounds/round-3` to `round-5`, "Shape of use").

Options:

- **Load tools on demand** (`pi-durable` has a tool search). Rejected: it hides the bloat and adds a step where the model guesses what to look for. Sumeet: "it's okay if our tool schema is bloated, tool search will fix it? Really?"
- **One tool for each kind of record.** Kept as the fallback if models handle one large `write` badly. The bar: after the tools have been revised once for what a model got wrong, it still needs more than three refused `write` calls on two of its three pages.
- **Six tools, chosen.** `write` takes what records should say, and code works out the commands. The first draft is [tools-draft.txt](tools-draft.txt); worldcrafter-ref9 owns the final shape.

`write` is compiled to the existing commands and saved by one transaction. So the story's rules, the history, undo and the report of what an edit made stale all go on working.

Building it (local branch `draft/six-tools`) changed the draft in these ways:

- `write` takes a list for each kind of record (`actors`, `events`, `scenes`) instead of one mixed list. Each list then has its own plain schema, where a mixed list needs a union, which providers support unevenly.
- Refs and field names are the ones the bible already prints (`actor:mara`, `pressures`), so what a model reads it can send back.
- Drives, versions, knowledge and candidates stay records of their own, not fields of a person or event. A list that is given replaces the old one, so as fields they could be deleted by leaving one out.
- `remove` can also restore. A deliberate gap is given in `write`, not `check`.
- `editProse` also starts the text of a scene or article that has none, so the co-author can make a new scene and write it. `docs/rebuild/story-agent.md` left that to the writer; Sumeet decided on 2026-12-24 that it should be a capability. It still quotes the words of the writer's message that ask for the prose, and Undo takes back the scene and its text together.
- The six definitions are about 5,950 tokens by the app's estimate, or about 2,900 at four characters a token. The limit of 4,000 first written here mixed the two measures up.

## 2. `pi-durable` runs the agent

Three loops do one job today. `pi-agent-core`, which the bookkeeping review uses, has the loop and message queueing but no compaction or storage. `pi-durable` adds saved conversations, compaction, sending a message during a turn, and resuming after a crash. In a trial in Chrome with a scripted model it ran two tools, compacted a conversation to under half its size, and still had the summary after a reload. The bundle was 117 kB compressed, some of which the app already ships.

It is marked experimental and changes without notice. So its version is pinned exactly, one module of ours imports it, and nothing it defines is a storage format of ours that we can't read without it.

If the skeleton shows it can't keep conversations in the world's own storage, the fallback is `pi-agent-core` with our storage and `pi`'s compaction approach.

## 3. What was said syncs, what the agent needs to go on stays

`pi-durable` comes with an IndexedDB store of its own. Left there, conversations would miss backups, sync and the link from a change to the turn that made it.

Sync of discussions is live (worldcrafter-qzzq and worldcrafter-p3ud, merged 2026-12-24). It keeps two things apart, and the new agent keeps to that:

- **What was said** is topics and messages, in talk records. They sync through the log, one record for each message. `app/src/sync/combine/talk.ts` relies on a message never being edited. So compaction never touches them, and what the writer reads is always whole.
- **What the agent needs to go on** (tool calls, results and the compacted history) is agent records, which is where `pi-durable`'s store goes. They are too big for the log: a heavy year is about 422 MB, against 4 MB for the world. They go to the server's bucket, and only the device that wrote one goes on with it.

So a conversation begun on the desktop is there on the Fold, whole, and can be gone on with. The agent there starts from what was said and reads the world again, without the earlier tool results. That is how it works today, and it is enough, because the world is the co-author's memory.

Two things have to change. Today a session is one body, sent again whole at every step, which is too much for a conversation that goes on for weeks, so the new store is kept in pieces that are sent once. And bodies written by today's build are already on the server, so they have to go on opening.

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

`approveMutations` in `runner.ts` stops a discussion before any edit. It is off by default, and goes too, with worldcrafter-2tw1.

Check scene has "Auto on idle", which the writer turns on. It stays opt-in. What it does then lands like any other turn: it is in a conversation the writer can open, with the same Undo.

Undo takes back one turn and keeps later work. Restore, in the history, takes the page or the world to a moment.

## 6. Two screens

Pages were designed and checked at 1440 by 900 and at phone widths, and a check failed any panel that moved the prose. New things were squeezed into margins and popups. That rule and its check go. `bun run shots` takes 4K and the Fold's inner display by default. The Fold's inner display is 875 by 971 CSS pixels at a ratio of 2.25, read from Sumeet's own phone for another project of his in 2026. Public figures (984 by 1092, 750 by 832) are for other display settings. The browser's own bars take some of the height.

## 7. A script tool beside the six

`write` can only say what records should say. "In every scene where Mara appears before chapter 4, change her title" takes a round of searching, one of reading and one of writing, with every scene passing through the model. Models with a shell wrote loops for this without being told to. Sumeet asked for a code-mode tool on 2026-12-24.

So `run` takes a short script that calls the same six as functions. Choices:

- **Beside the six, not in their place.** Their schemas already describe the arguments, so `run` adds only what a script gets back. That is about 500 tokens of definition: `search` gives refs, `read` gives records in the fields `write` takes, and the rest give what they changed. A weaker model can go on filling in a schema. The trial in worldcrafter-saek does the same Scratchpad pages both ways. If one way is clearly worse for every model, that way goes.
- **In the browser, in a worker inside a sandboxed iframe.** The world's storage on the app's origin holds API keys, so the script gets an origin of its own with no storage, and a content policy that allows no connection. An iframe alone could still navigate itself to an address with the world's text in it, and could freeze the page with an endless loop. A worker inside it can do neither, and can be stopped. A JavaScript engine compiled to WebAssembly was the other choice: it is as safe, but adds a large download. Cloudflare's Dynamic Workers need a paid plan and the network. Sumeet chose the iframe for now.
- **The script never holds the world.** It gets a message port. The app runs each call against its own copy of the world in memory, so everything a script can do is what the six can do.
- **One change at the end.** What the calls did is saved through the same one-transaction path as `write`. If the writer changed the world meanwhile, the script runs again on the new state instead of being merged. That happens at most twice, since open editors save while the writer types. Then the call is refused and says why. Each run has 15 seconds. A script that throws, or runs past its time, changes nothing.
- **Its own item**, worldcrafter-saek, after worldcrafter-ref9. The six tools are finished and worldcrafter-2tw1 needs only those, so neither their review nor that item waits for a sandbox.

## 8. Trash doesn't end a conversation

Today a turn in which the co-author moves anything to Trash ends there. A conversation that quotes something now in Trash can't go on until it is restored (`docs/rebuild/talk-pages.md`, `app/src/talk/retry.test.ts`). The rule was made by an agent for short discussions of one subject, so that removed writing isn't sent to a model again. One long conversation about a whole world would soon be blocked for good, and "remove Mara and fix her scenes" can't be done at all.

So Trash takes something out of the story, and is not a promise that a model never sees it again. Removing something doesn't stop the turn. The next message says what has gone to Trash since the last one, so the co-author doesn't go on as if it were there. What it reads anew never includes Trash, as now. Words already in the conversation stay in it until compaction or a new conversation leaves them behind.

The same goes for what the conversation itself is about. Today a message is refused when its subject is in Trash, and when its passage was rewritten or its scene is gone (`buildContextPacket` in `app/src/agent/context.ts`, `safeContext` in `app/src/talk/talk.ts`). So asking for Mara's removal on Mara's page would block that page's conversation. Instead the message goes, and in place of the subject's context it says in a line what became of it: "Mara is in Trash", or that the passage now says something else. The co-author can offer to restore it.

The other choice was to cut the quotes out of the conversation. It costs a rule for every kind of record and every tool answer, and the model has already been sent them.

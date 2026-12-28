# The story agent runner

The co-author is a conversation in which a model reads and changes the story with tools (`app/src/agent/`). The app decides everything the model sees: the system prompt, the context, the tools, and which model and sampler each kind of work uses. Every step is logged in storage. The runner touches no DOM, so it runs headless in tests against a stub server and the memory adapter.

Two modules share the work:

- `runner.ts` makes each request, calls the model through the app's own client, runs each tool, and keeps what came of it in [records of our own](#sessions-in-pieces).
- `durable.ts` drives [pi-durable](https://www.npmjs.com/package/@earendil-works/pi-durable), a library that does the going round: call the model, run the tools it asks for, call it again. It takes in a message sent meanwhile, decides when to sum up, and takes up what a closed page cut off. It is the only module that imports the library, which Biome checks, and the library's version is pinned exactly. Nothing the library defines is needed to read a session.

Process and bookkeeping don't run here. Process has a loop of its own (`conversationCalls` in `proposals.ts`).

## Sessions and roles

A session has a role and a scope, fixed when it starts, and a system prompt, model and sampler the writer can change.

- **Role.** `plan` is structural work and talk: outlining, reworking, weighing open questions. It offers all [the tools](#the-tools) by default. `prose` is drafting a scene, and offers no tools by default. Each role is bound to its own backend profile and sampler (`ProfileBindings` in `profiles.ts`), so planning can go to a reasoning model and drafting to a finetune or a local model. A binding can narrow or widen its tools (`all`, `queries`, `none`) and can stream. Bindings are browser configuration like the backend profile: the runner is given them, and a session records only its role, so no API key is stored.
- **Scope.** The whole story, one scene, or one bible record (`drive:keep-light`). A scope the bible doesn't have is refused when the session starts. A message can be about something else: `send` takes the context of that, whose scope the run keeps ([talk pages](talk-pages.md#what-a-message-is-about)).
- **History.** A session can start with a conversation already under way (`history`: writer and model turns without packets), as a talk page that the model raised does.
- **System prompt, model and sampler.** A session starts with its profile's defaults for the role (`defaults.ts`: what the writer saved as "Profile default", else the built-in prompt, the profile's model and no sampler of its own). `configure` changes any of them for the session's next model calls and keeps the change on the session record. The session's model replaces its profile's, on the profile's server; its sampler is laid over its binding's. Earlier steps keep the requests they sent. The built-in default for `plan` teaches the tools and the rules for editing prose. In Settings, expand Co-author and choose Story Sketch / Brainstorm to add the craft advice from `.agents/skills/story-sketch/craft.md` for new conversations. A test keeps that text in step with the skill. The default for `prose` is drafting guidance drawn from the skill's "Writing a scene".

## The context packet

Each writer message is sent with a context packet assembled from the store as it stands (`context.ts`). Every section is the output of a story query, the same lines the CLI prints. A scene's packet has the scene record; `reader-order --before` the scene, which holds what the reader has been told and what is held back, the viewpoint character's marks and each count as the scene opens; each event it depicts; each person in it; what it touches (`touches`); and its prose so far. Prose generation reads the same packet without the prose, which the open editor supplies, and without what the scene touches, which is for planning. A world's packet has the premise, the scenes, the open questions and the contradictions. A record's has the record, what it touches and the scenes that touch it. The packet is deterministic: the same world gives the same text, byte for byte, which is what makes replay work.

The packet goes at the top of the writer's message, not in the system prompt, so the conversation's prefix stays fixed and a local server can reuse its cache. Earlier messages keep the packet they were sent with; tool results after them are newer.

The writer can edit the next turn's packet before sending it. `send` then takes the packet they were shown and the text they left it as, sends that text, and keeps it on the run as `editedContext` beside the packet it came from. A run is never changed once stored, so it holds both what was assembled and what was sent, and a replay sends the edit again (`replayOptions`).

## Running, stopping and the log

A run is one message of the writer's and all that came of it. It starts with `send`, or goes on with `resume`. The model is called, the tools it asks for are run, and it is called again until it answers without a tool call. A run stops early, and `resume` goes on, when it has made `maxSteps` model calls or when a call fails. Aborting the signal cancels it: the call in flight is dropped, calls not yet run are answered as cancelled, and the session waits for the writer.

No edit asks first. Each is made at once, and one Undo takes back everything a message led to.

One runner at a time owns a session on a storage adapter. While a run goes on, a competing `start`, `send`, `configure` or `resume` on that ID returns `busy`. Other sessions and manual story edits can continue. This lock does not coordinate separate adapters or devices.

### A message sent during a run

`join` gives the run a message while it works. The model sees it with the results of the calls it is making, under "The writer adds, while you work". It has a context packet of its own only when it is about something the run has no context of. If the model was about to finish, it is called once more. Each step records how many of the added messages its request held (`joined`), taken from the messages' IDs when the request is built. An answer ends the run only when its request held all of them. So a message still waiting when the writer presses Stop is sent with Try again, also when its words repeat an earlier one's. Undo takes back what came of it together with the run's own work. `join` answers false when no run can take the message any more, and the caller sends it as the next one.

### Summing up a long conversation

When the conversation no longer fits the model's window, the older part is replaced by a summary, which the session's own model writes (`SUMMARY_PROMPT` in `runner.ts`). The most recent messages stay as they were. Later the summary and what followed it are summed up again. The summary is kept as a step, so Request can show what was sent. The writer sees every message all the same: those are in the discussion's own records, which summing up never touches. If no summary can be made, the run stops with the reason, and Try again tries once more.

The default planning prompt and eight tools take about 8,000 tokens by the app’s estimate, before the topic instructions and world context. See [the evaluation](coauthor-eval.md) for exact character counts.

### Sessions in pieces

A session is kept in the `agentRecords` collection as pieces that are written once (`conversation.ts`), so a step of a long conversation adds, and sends to the server, only what is new:

| Record | Holds |
|---|---|
| `<session>/start` | Role, scope, step limit, and what was said before it began |
| `<session>/settings/000001` | The prompt, model and sampler from then on |
| `<session>/run/000001` | A message of the writer's and its context |
| `<session>/joined/000001` | A message sent during a run, with its context if it has one |
| `<session>/step/000001` | A model call: the request, the answer, and the result of each tool call |
| `<session>/conversation` | The head: how many there are of each, and the next move |

Only the head is written again, and the step whose calls are being answered. A step's request names the messages it shares with the step before by their place and holds the new ones. `loadSessionLog` gives every request whole again.

Beside these is the library's own state, `<session>/state/000001` and on, one record for each of its commits. It says only how far the library has got. If it is lost, or lacks the newest answer in the pieces, it is made again from them. The change log doesn't name it and sync doesn't send it. Nothing deletes it yet. In a heavy year it takes about 260 MB on the device ([sync](sync.md), "What requests and sessions cost").

### Recovery after interruption

An edit commits the changed story records, the head and the step with the call's answer in one storage batch. Only then does the runner announce the answer. A script's edits are one such batch.

After a closed page or a failed save, `resume` opens the library's state and goes on. It asks again for whatever it can't tell was done, and the runner looks in the pieces first: a kept model answer isn't asked for twice, and an answered call isn't run twice. So no edit is made twice, and none is lost. A call cut off before its batch runs again from the start. `talk/turn.test.ts` closes the page at every save of a turn, with that save landed and with it lost. For a turn with an added message it also presses Stop at every save, then tries again with and without opening the page anew. This covers what the device keeps, not the provider: a request whose answer never arrived may have been charged.

### Sessions from before

Builds up to `c84bbb1a` kept a session whole: `<session>/session` with the conversation, and steps with full requests. Those are read and never written again. Going on with one starts a new session that takes the whole conversation up (`takeUp`), tool calls and settings included, and its unfinished run too. A call such a build left without an answer isn't made by itself: the model is told that it did not run. Sessions from before `mode: "execute"` saved an edit before its answer, so there it is told that the edit may have been saved, and to read before it tries again.

A session keeps its prompt, so an old one still teaches the old tools. The runner adds a paragraph saying which tools there are now to what it sends (`promptForTools`), and leaves the stored prompt alone. An old call to a tool that is gone stays in the conversation, and a new one is refused with the names of the ones there are.

### Replay

`replayModel` answers with a log's recorded responses and refuses a request that differs from the recorded one. Replay on a separate copy of the starting world to compare the results.

## The tools

The agent has seven tools (`agent/co-author-tools.ts`), and `run`, which calls them from a script ([Scripts](#scripts)). They replaced one tool for each story command and query, 111 in all, because one outline then took about 30 commands (`docs/rounds/`, rounds 3 to 5) and the definitions alone came to about 26,000 tokens in every request. With `run` they come to about 6,900 tokens, by the app’s conservative estimate of two bytes a token. The model sees full nested schemas for actors, events, knowledge and facts. For other records, the same parser supplies compact field descriptions, with required keys marked `!`, choices separated by `|` and lists in brackets. All kinds can refer to each other in one atomic call. The parser still checks every field.

| Tool | What it does |
|---|---|
| `search` | Finds records and prose by words, or lists a kind. One line each, with its ref. |
| `read` | Gives records in full with everything that names them, and a scene's or article's prose. `rules` gives how to write a rule. With `at`, what the reader has been told before a scene, or by the end. |
| `write` | Creates and changes any number of records of any kind in one call. |
| `editProse` | Replaces, inserts and deletes paragraphs of a text, or starts one ([Editing prose](#editing-prose)). |
| `remove` | Takes records away, to Trash where there is one, and restores from it. |
| `check` | Lists contradictions, what breaks the world's rules, and gaps. For given records, also what may depend on them. A rule's ref runs that rule, on or off ([World rules](world-rules.md)). `pacing` gives what turns in each scene and what has gone quiet instead ([Pacing](story-model.md#pacing)). `suppose` takes an edit as `write` does, with `remove` for refs, and says what it would break, fix or move, saving nothing ([Supposing an edit](story-model.md#supposing-an-edit)). |
| `simulate` | Plays a moment forward: each character by a model that has only what they know, then a director who proposes beats or changes upstream ([Simulation](simulation.md)). Saves nothing, and costs a call for each character and one more. A script can't call it. |
| `run` | Runs a script that calls the others, and saves all it did as one edit ([Scripts](#scripts)). |

**What `write` takes** (`story/write-schema.ts`). A list for each kind of record, each record under its ref with the fields it should have. The fields are named as `read` prints them. A ref that exists is changed and a new one is created. A field left out stays, `""` clears one, and a list replaces the whole list. Replacing a list never deletes another record: drives, versions, knowledge and candidates are records of their own, taken away only with `remove`.

**How it is worked out** (`story/write.ts`). `planWrite` compares what was asked with the story as it is, and gives the story commands for the difference. Records are made bare first and linked after, so they can name each other in any order. Every mistake in the call is found in one go, each with the path of its field and the ref most likely meant. With any mistake nothing is saved.

**How it is saved.** `executeStoryPlan` (`story/store.ts`) plans and saves in the story's queue, so no other edit comes between. The records, the session and the step go in one batch, which is one entry in the change log. The answer covers the whole set once: what was created and changed, what the lists dropped, what a text that was written over used to say, contradictions it added, and what may still say the old version. The model gets it as plain lines.

**Beats** go in the same way, under `beat:scene-id/its-id`. A new one goes last unless `after` places it, and `after` names a beat of the same scene. Beats that an older build left with the scene's document are read like any other, and a write or removal that names one moves them into the story in the same batch ([history](history.md), "Beats"). Reading them, or a write that changes nothing in them, moves nothing.

**Rules** go in as code under `rule:its-id`, on unless `enabled` is false. What a rule can read is told in full only when the model reads `rules` (`story/rule-help.ts`), so that requests which write none don't carry it: rules added 300 characters to the 14,293 of the prompt and tools. A staged review can neither write a rule nor refer to one, because it is judged on what its commands say, and code can't be judged so.

The one-per-command tools (`STORY_TOOLS`) are still what Process, bookkeeping and the story CLI use.

### Commands no tool gives

Every other story command can be reached through `write` or `remove`; a test compares this list with the commands.

- `moveBook`, `moveChapter`, `moveScene` and `setSceneChapter`: a book, chapter or scene is put in its place with `after`, `chapter` and `book`, which make one `arrangeManuscript`.
- `setSceneDocument` and `setArticleDocument`: which document holds a record's text is the app's to say. `editProse` makes and links one when it starts a text.
- `removeDocument` and `restoreDocument`: these are for loose text the bible has no record of, which the agent isn't shown.

Three queries have no counterpart. `span` is answered by the dates `read` prints, `render` was for the CLI's own output, and `check` on a record says what `touches` did, with the prose besides.

## Scripts

A change to every scene Mara is in would take a call for each batch of records read, and then all of them written out again. With `run` the model writes JavaScript instead, which finds the records, changes them and writes them back, and it reads one short answer.

**What a script has.** The tools as functions, except `simulate`, and `console`. They take the arguments the tools take, and throw where a tool would refuse. `search` and `read` give data instead of lines. `read` gives a record as `write` takes it (`story/as-written.ts`), so a script changes a field and hands the record back. A test hands back every record of two full worlds and nothing changes. What a record leaves out is its place in the telling: moving a scene takes `after`. `read` with `at` gives lines, and takes no refs in a script.

**What the answer says.** What the script returned or printed, at most 30,000 characters of it, then one report of the whole edit, in the words `write` and `editProse` use. A text the script only read doesn't count as read by the model, so it has to `read` that text before it edits it with `editProse` itself.

**How it is run** (`agent/script.ts`). The script never has the world. Each call is answered in the app, by the tool itself, on a copy of the world in memory that has unsaved typing in it. When the script ends, the commands and texts its calls made on the copy are saved to the world as one edit, with the session and its step in the same batch. A script that throws, is stopped, or runs past 15 seconds saves nothing, and the answer names the line.

**When the world changed meanwhile.** The writer can go on writing while a script runs. Nothing is merged then: the script runs again on the world as it is, at most twice more. If it changes each time, the call is refused with `changed`.

**The order of a save.** What goes to Trash is prepared first, then open editors are held, then the batch is written in the story's queue. Preparing a removal waits for every open editor to save, so doing it while one is held would wait forever.

**What keeps a script in** (`agent/script-sandbox.ts`). It runs in a worker, inside a sandboxed frame made for it and thrown away after.

- The frame has an origin of its own, so there is no storage behind it. The app's storage holds API keys.
- The frame's policy allows no connections, and the worker is under it too.
- A script in the frame itself could still send the frame to an address with the story in it, which no policy stops, and a loop could freeze the app. In a worker it can do neither.

`bun run check:script` tries all of this in the built app. A script still has what any tool call has: it can change the story, and one Undo takes that back.

Outside a browser there is no such sandbox. `agent/script-in-place.ts` runs scripts with nothing around them, for tests and for trials whose scripts you trust. A runner made without `scripts` doesn't offer `run`.

## Editing prose

Asked for a change to the text, the agent makes it. There is no accept step: the line under its turn undoes everything the message led to, and a mark stands beside each paragraph it wrote (`history.md`, "The agent's mark").

`read` gives a scene's text, or an article's that has some, under its record: one block to a line with its ID (the `addressable` projection). With the document open, it gives what the editor holds, unsaved typing included. `editProse` replaces, inserts and deletes blocks of one scene or article by ID. One call applies whole or not at all.

**Starting a text.** For a scene or article that has none, one insert with `after` null makes the document and links it, in one batch. So the agent can make a scene with `write` and then write it, and one Undo takes back both. A text that was opened but never written holds one empty paragraph, which what is put in replaces. An article whose first text the writer is typing at that moment is refused with `busy`. `write` can also give an article its first text, as `body`, in the same call as its record; where there is prose it is refused, and `editProse` is the way to change it.

**An article's notes are its text until it has one** (`story/article-text.ts`). The first edit, by the writer or an agent, makes a document of them, a paragraph for each line, and clears the notes in the same batch. The document is `doc:article:<kind>:<id>` and its blocks `blk-<document>-<n>`, where any character of the document's ID other than a letter, a digit or `-` is its code between underscores, as in `blk-doc_3a_article_3a_actor_3a_mara-0`. Builds from before this refuse to save a block ID with a colon in it. The IDs are the same everywhere, so two devices that do this while apart make one document. If both changed it before they synced, one text of each paragraph stands and the other is listed to settle, even when each changed a different one: the merge has no agreed text of a document that neither had. Nothing is converted until it is edited. An article that let go of such a document gets `doc:article:<attempt>:<kind>:<id>` (starting at `2`), so a retry never collides with another article whose ID ends in `:2`, and the old text stays as it was.

Both live in `agent/prose-tools.ts`, apart from `STORY_TOOLS`, so proposals and bookkeeping never have them. A binding that allows only queries has no `editProse`.

**What can't be reached.** Neither tool gives the Scratchpad, anything in Trash, or a passage alternative that isn't on the page. Writer notes (`[[ ]]`) are cut from what is read. Replacing a block keeps its notes in place, deleting one leaves its notes behind, and new text can't contain one.

**Text that changed.** The session keeps a hash of each block as it was last shown (`shownProse`). An edit is refused with `changed` if a block it names says something else now, or if other text now stands where an insert would go. The agent is told which blocks, and can read again and retry. Its own edits count as read. An edit is also refused with `busy` while text is generating in the document or its typing can't be saved.

**Only when asked.** The prompt and the tool's description say when prose may be changed. As a check on that, `editProse` must quote the words of the writer's latest message that ask for it, and a quote that isn't there is refused with `not_asked`. The check can't judge what the words mean: a model that quotes a question as if it were a request gets through, and Undo is the answer to that.

**What an edit keeps** (`content/block-edits.ts`). Old and new text are compared word by word. Words in both keep their marks and links, new words take the marks they stand among, and a block keeps its ID and type. An edit builds the new content from the old rather than by editor commands, so it can't duplicate a paragraph at an AI segment's edge. Inside an AI segment the paragraph stays in it; elsewhere an edit never makes one. Beats and alternatives follow the edit: a new paragraph takes the beat and joins the reading of the one it is put after, and a deleted one leaves it. A passage whose text is all deleted closes, as it does when older text is put back (`undo/passages.ts`): with no text on the page, there is no place to put another version. The agent is told so, and Undo brings the passage back with every version. A passage that had lost its text before the edit is left as it was.

**How it is saved.** Open editors are held and updated through `Workspace.writeOutside` (`history.md`, "Writing under an open editor"). The document, its beats and alternatives, the session and its step are one batch. New block IDs come from the session, the call and the document, so a log replays.

## The agent slip

The context viewer (`app/src/generate/context-viewer.tsx`, `kind: "turn"` and `kind: "next"`) shows a session's turns, as DESIGN.md's Agent Slip describes. `inspect.ts` reads the log for it: the steps of each writer message as one turn, each tool call in order with how long it ran, the contradictions its edits kept, the records and prose its edits suspect may now be stale, and the records each call wrote. The next turn's slip holds the writer's edits until the composer sends them, with `sendNextTurn` (`next-turn.ts`): a "Profile default" edit is saved first, then the session is changed, then the message goes.

In the sidebar, What was sent opens the saved request and What is sent opens the next one. Tool schemas shows the serialized array with its exact character count. The composer’s model menu uses the same edits as this slip, with choices from the active provider. Other model opens the Model section for a custom ID. A topic's session starts from the profile defaults (`defaults.ts`) with the topic's own part (`topicPrompt`, under "# This talk page") after them; a "Profile default" prompt edit made on a topic saves the prompt without that part, so the next topic gets its own.

## What it does not do yet

- Running sessions in the Worker (`worldcrafter-ji5d`). Scripts would need a sandbox there.
- A running turn's slip: the slip opens on a turn once it is recorded, not while it runs.
- Putting the prose role's answer in the document: it is in the log and the conversation, and placing it is the editor's job. The `plan` role starts texts with `editProse`.
- Completion-endpoint models: every role uses chat. A finetune served only as raw completions would need a prompt layout for the conversation.

## Staged proposals

The separate [story proposal contract](story-proposals.md) stages a complete
connected run for review without writing pending tools into a live session.
Only those are reviewed first. What the co-author does in a discussion is done
at once.

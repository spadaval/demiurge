# The story agent runner

The app runs its own tool-calling loop between a model and the story bible (`app/src/agent/`, `worldcrafter-667u`) instead of handing the conversation to a vendor's agent framework. The app decides everything the model sees: the system prompt, the context, the tools, and which model and sampler each kind of work uses. Every step is logged in storage. The runner touches no DOM, so it runs headless in tests against a stub server and the memory adapter.

## Sessions and roles

A session has a role and a scope, fixed when it starts, and a system prompt, model and sampler the writer can change.

- **Role.** `plan` is structural work and talk: outlining, reworking, weighing open questions. It offers every story tool by default, and the two that read and edit prose ([Editing prose](#editing-prose)). `prose` is drafting a scene, and offers no tools by default. Each role is bound to its own backend profile and sampler (`ProfileBindings` in `profiles.ts`), so planning can go to a reasoning model and drafting to a finetune or a local model. A binding can narrow or widen its tools (`all`, `queries`, `none`) and can stream. Bindings are browser configuration like the backend profile: the runner is given them, and a session records only its role, so no API key is stored.
- **Scope.** The whole story, one scene, or one bible record (`drive:keep-light`). A scope the bible doesn't have is refused when the session starts.
- **History.** A session can start with a conversation already under way (`history`: writer and model turns without packets), as a talk page that the model raised does.
- **System prompt, model and sampler.** A session starts with its profile's defaults for the role (`defaults.ts`: what the writer saved as "Profile default", else the built-in prompt, the profile's model and no sampler of its own). `configure` changes any of them for the session's next model calls and keeps the change on the session record. The session's model replaces its profile's, on the profile's server; its sampler is laid over its binding's. Earlier steps keep the requests they sent. The built-in default for `plan` is `.agents/skills/story-sketch/craft.md` word for word, then that skill's mechanics rewritten for the tools; a test fails when craft.md changes and the copy in `prompt.ts` doesn't. The default for `prose` is drafting guidance drawn from the skill's "Writing a scene".

## The context packet

Each writer message is sent with a context packet assembled from the store as it stands (`context.ts`). Every section is the output of a story query, the same lines the CLI prints. A scene's packet has the scene record; `reader-order --before` the scene, which holds what the reader has been told and what is held back, the viewpoint character's marks and each count as the scene opens; each event it depicts; each person in it; what it touches (`touches`); and its prose so far. Prose generation reads the same packet without the prose, which the open editor supplies, and without what the scene touches, which is for planning. A world's packet has the premise, the scenes, the open questions and the contradictions. A record's has the record, what it touches and the scenes that touch it. The packet is deterministic: the same world gives the same text, byte for byte, which is what makes replay work.

The packet goes at the top of the writer's message, not in the system prompt, so the conversation's prefix stays fixed and a local server can reuse its cache. Earlier messages keep the packet they were sent with; tool results after them are newer.

The writer can edit the next turn's packet before sending it. `send` then takes the packet they were shown and the text they left it as, sends that text, and keeps it on the run as `editedContext` beside the packet it came from. A run is never changed once stored, so it holds both what was assembled and what was sent, and a replay sends the edit again (`replayOptions`).

## Running, stopping and the log

A run starts with a message (`send`) or a `resume`. It calls the model, runs the tools it asks for, and calls it again until the model answers without a tool call. It stops early, and `resume` goes on, when the writer asks it to pause (checked before each model call and each tool call), when it has made `maxSteps` model calls, when the session asks for approval before edits (`resume` with `decline` refuses them and tells the model why), or when a model call fails. Aborting the signal cancels instead: the call in flight is dropped, calls not yet run are answered as cancelled, and the session waits for the writer.

One runner at a time owns a session on a storage adapter. While a model answers, a competing `start`, `send`, `configure` or `resume` on that ID returns `busy`. Other sessions and manual story edits can continue. This lock does not coordinate separate adapters or devices.

### Recovery after interruption

The session (`<id>/session`) holds the conversation and its next move. Each step (`<id>/step/000001`, etc.) holds the request, response and tool results. A successful mutation commits the changed story records, session and step in one storage batch. Only then does the runner announce the answer. After a failed batch, resume can run the unanswered call. If the write completed but the app missed the acknowledgement, the stored answer tells resume to skip that call. Each call commits separately. This guarantee covers local edits, not delivery to a provider.

Version 1 logs remain readable. Live sessions use `mode: "execute"`. Each new tool turn pairs its session and step with an execution ID. Before executing a mutation the runner checks the ID, step, calls and recorded answers. Staged and unknown modes cannot run here.

Older unanswered edits may have committed without their log. Even a step stopped for approval can be ambiguous. Check the current story before proceeding. Ordinary resume returns `not_ready`. At the runner API, `resume(id, { decline: "Checked the earlier edit" })` refuses the outstanding calls and lets the model respond. This leaves already committed edits intact. New turns on a legacy session use the same atomic save as new sessions.

`replayModel` answers with a log's recorded responses and refuses a request that differs from the recorded one. Replay on a separate copy of the starting world to compare the results.

## Editing prose

Asked for a change to the text, the agent makes it. There is no accept step: the line under its turn undoes everything the message led to, and a mark stands beside each paragraph it wrote (`history.md`, "The agent's mark").

| Tool | What it does |
|---|---|
| `readProse` | Gives a scene's text, or an article's that has some, one block to a line with its ID (the `addressable` projection). With the document open, it gives what the editor holds, unsaved typing included. |
| `editProse` | Replaces, inserts and deletes blocks of one scene or article by ID. One call applies whole or not at all. |

They live in `agent/prose-tools.ts`, apart from `STORY_TOOLS`, so proposals and bookkeeping never have them. A binding that allows only queries has `readProse` alone. "Ask before edits" covers `editProse` as it does any edit.

**What can't be reached.** Neither tool gives the Scratchpad, anything in Trash, or a passage alternative that isn't on the page. A scene or article without prose is refused: starting one is the writer's. Writer notes (`[[ ]]`) are cut from what is read. Replacing a block keeps its notes in place, deleting one leaves its notes behind, and new text can't contain one.

**Text that changed.** The session keeps a hash of each block as it was last shown (`shownProse`). An edit is refused with `changed` if a block it names says something else now, or if other text now stands where an insert would go. The agent is told which blocks, and can read again and retry. Its own edits count as read. An edit is also refused with `busy` while text is generating in the document or its typing can't be saved.

**Only when asked.** The prompt and the tool's description say when prose may be changed. As a check on that, `editProse` must quote the words of the writer's latest message that ask for it, and a quote that isn't there is refused with `not_asked`. The check can't judge what the words mean: a model that quotes a question as if it were a request gets through, and Undo is the answer to that.

**What an edit keeps** (`content/block-edits.ts`). Old and new text are compared word by word. Words in both keep their marks and links, new words take the marks they stand among, and a block keeps its ID and type. An edit builds the new content from the old rather than by editor commands, so it can't duplicate a paragraph at an AI segment's edge. Inside an AI segment the paragraph stays in it; elsewhere an edit never makes one. Beats and alternatives follow the edit: a new paragraph takes the beat and joins the reading of the one it is put after, and a deleted one leaves it. A passage whose text is all deleted closes, as it does when older text is put back (`undo/passages.ts`): with no text on the page, there is no place to put another version. The agent is told so, and Undo brings the passage back with every version. A passage that had lost its text before the edit is left as it was.

**How it is saved.** Open editors are held and updated through `Workspace.writeOutside` (`history.md`, "Writing under an open editor"). The document, its beats and alternatives, the session and its step are one batch. New block IDs come from the session, the call and the document, so a log replays.

## The agent slip

The context viewer (`app/src/generate/context-viewer.tsx`, `kind: "turn"` and `kind: "next"`) shows a session's turns, as DESIGN.md's Agent Slip describes. `inspect.ts` reads the log for it: the steps of each writer message as one turn, each tool call in order with how long it ran, the contradictions its edits kept, the records and prose its edits and `trace` queries suspect may now be stale, and the records each call wrote. The next turn's slip holds the writer's edits until the composer sends them, with `sendNextTurn` (`next-turn.ts`): a "Profile default" edit is saved first, then the session is changed, then the message goes.

Topic sheets host it (`worldcrafter-ywt3`, `app/src/app/topics.tsx`): a model turn's "Request" opens that turn's slip in the gloss column beside it, and "Context" on the composer line or in the masthead opens the next turn's slip beside the composer. A topic's session starts from the profile defaults (`defaults.ts`) with the topic's own part (`topicPrompt`, under "# This talk page") after them; a "Profile default" prompt edit made on a topic saves the prompt without that part, so the next topic gets its own.

## What it does not do yet

- Running sessions in the Worker (`worldcrafter-ji5d`).
- A running turn's slip: the slip opens on a turn once it is recorded, not while it runs.
- Starting a scene's or an article's text (`worldcrafter-h0zg` for articles): the prose role's answer is in the log and the conversation, and putting it in the document is the editor's job.
- Completion-endpoint models: every role uses chat. A finetune served only as raw completions would need a prompt layout for the conversation.
- Timeline values the model writes are asserted, as the CLI's are. Whether they should carry an `inferred` authority is a product call.

## Staged proposals

The separate [story proposal contract](story-proposals.md) stages a complete
connected run for review without writing pending tools into a live session.
Ordinary sessions retain the execution and approval policy described here.

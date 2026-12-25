# What the code allows

Read on 2026-12-24 at master `c837dae0`. "Conversations and sync" was read at `0afd5f56`, after session sync merged.

## Tools

- `STORY_TOOLS` in `app/src/story/tools.ts` has 13 queries and 96 mutations. A `StoryTool` is a query with `run` or a mutation with `command`, which makes exactly one `StoryCommand`. `PROSE_TOOLS` in `app/src/agent/prose-tools.ts` has `readProse` and `editProse`.
- `applyStoryCommands` (`commands.ts`) applies a list to a story in memory. `executeStoryCommands` (`store.ts`) saves a list in one transaction, with removals prepared first. It takes no agent records to save alongside.
- `runMutation` (`tools.ts`) saves one command with the session's own records (`MutationLog`), so an edit and the log of it land together. `write` has to keep that for a list.
- `editReport` reports on one command. Its `EditBatch` already leaves out what earlier edits in a batch created or rewrote.
- `planProposal` and `planCommands` (`app/src/agent/proposal-plan.ts`) sort creates before the links that need them. They are Process's, know 17 of the commands, and go with it in worldcrafter-qltf.
- Users of the tools: `runner.ts`, `proposals.ts`, `proposal-plan.ts`, `bookkeeping.ts`, `prose-tools.ts` and `scratchpad-process.ts`. Until worldcrafter-qltf, Process and the bookkeeping review keep the tools they have, and only the story agent changes.
- `TOOL_MECHANICS` in `app/src/agent/prompt.ts` teaches the current tools by name.
- Saved sessions hold calls to the old tools. They have to stay readable, and a conversation that has them can carry on.

- `executeStoryPlan` (on `draft/six-tools`) already saves planned commands, documents and the session's log in one transaction, and prepares removals so open editors close. A script's calls can be tried on `createMemoryStorage` and then saved through it once. `Workspace.writeOutside` holds the open editors of the documents it changes.
- Assumption: a worker made from a blob in an iframe with `sandbox="allow-scripts"` inherits its content policy and its lack of storage; verified by worldcrafter-ref9's check in the built app.

## The agent

- `runner.ts` keeps sessions and steps in agent records, one transaction with each edit. `app/src/talk/talk.ts` keeps topics and messages in talk records and refuses a session whose subject differs from its topic's.
- Each message already carries its own context packet, and earlier messages keep theirs. That is most of what decision 4 needs.
- `app/src/agent/bookkeeping-transport.ts` already connects `pi`'s `StreamFn` to the app's model client, so provider settings and the Worker proxy work.
- `pi-durable` 1.11.0 takes a custom storage backend, and has a conformance suite for one. The app has `pi-agent-core` and `pi-ai` at 1.10.0.
- `pi-durable` commits a tool call's intent before running it. If the page dies during the call, it runs again only if the tool is declared safe to repeat. Assumption: a `write` can be made safe to repeat by naming its change after the call; verified by worldcrafter-2tw1.

## Conversations and sync

- Topics and messages are talk records and sync through the log. Sessions and steps are agent records. The log only names them, and their bodies go to an R2 bucket (`app/src/sync/bodies.ts`, `docs/rebuild/sync.md`, "Requests and sessions").
- A session is one body, sent again whole each time it gains a step, and at most 10 MB compressed.
- Only the device that wrote a session goes on with it. A reply elsewhere starts a new session from the topic's messages (`docs/rebuild/talk-pages.md`).
- `app/src/sync/combine/talk.ts` keeps both devices' messages, because a message is never edited. Changing that rule needs the trial sweeps `AGENTS.md` names.
- What a conversation is about is checked in four places: topic and session versions, world JSON, IndexedDB's version, and the Worker. A subject for each message (decision 4) changes all four, and every syncing device needs the new build first. A new file in `app/migrations/` has to be applied before `master` is pushed.

## The past

- `storage.history.worldAt` rebuilds a version after any entry. The app runs whole on in-memory storage (`?demo`) and read-only (a second tab).
- A trial put the two together: the demo world, rebuilt at an earlier entry, opened beside the live one in 132 ms with every write refused. Assumption: a real world of Sumeet's size opens quickly enough; verified by worldcrafter-kdz0.
- An accepted proposal's change starts when the run was asked for and ends when it was accepted (`proposalOrigin` in `proposals.ts`), so its row spans both.

## Shared files

`DESIGN.md`, `app/src/app/shell.tsx`, `app/src/app/services.ts` and `app/scripts/shots.ts` are touched by worldcrafter-f31n, worldcrafter-kdz0 and worldcrafter-swgq. Those three run one after another. worldcrafter-qltf also touches `services.ts` and `shell.tsx`, and can run beside worldcrafter-kdz0. Whichever lands second merges `master` first and has that merge reviewed.

Mission worldcrafter-mtnr (planned 2026-12-24) adds actions to `app/src/app/versions-dialog.tsx`, which worldcrafter-swgq deletes, and changes what a version is under worldcrafter-kdz0's screens. Its `architecture.md` names the seam, and its `docs/glossary.md` defines the words. Whichever of the two reaches the dialog second moves the other's actions to the new place.

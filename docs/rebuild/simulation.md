# Simulation

A model asked for a whole scene writes characters who act on what the author knows. Here each character is played by a call that is given only what they have to go on, and one more call, the Narrative Director, turns their moves into beats for the scene, or suggests what to change upstream so that another turn becomes believable. The idea is in [Philosophy](../philosophy.md#simulate-forward-check-backward). The engine saves nothing it proposes. The page adds the beats as one change with Undo, and the co-author's tool leaves them to the co-author.

| Where | What |
|---|---|
| `app/src/story/actor-sim.ts` | what one character has to go on (`ActorContext`) |
| `app/src/story/director-board.ts` | what the Director sees (`DirectorBoard`) |
| `app/src/story/simulation.ts` | reading the answers, and `proposalCommands`, which turns a proposal's beats into story commands |
| `app/src/agent/simulate.ts` | the calls: `simulate`, and `directAgain`, which asks only the Director |
| `app/src/agent/co-author-tools.ts` | the co-author's `simulate` tool |
| `app/src/app/simulations.ts` | runs on the page: starting, stopping, landing the beats, regenerating, changes upstream |
| `app/src/app/simulation-plan.ts` | the commands of a landing, and which beats nobody has touched since |
| `app/src/app/simulation-setup.ts` | who was chosen and what was typed, per world and page, in the key-value store |
| `app/src/app/simulation.tsx` | the strip at the foot of a scene ([DESIGN.md](../../DESIGN.md#simulate)) |

`bun run check:simulation` tries the page in the built app.

## When it is

A run needs `atEventId`, the event that is about to happen, or a scene whose own events or placement say when it opens. A scene that has neither is refused as `unplaced`, naming what to add. The app elsewhere assumes that a scene without a time follows the ones told before it. That is a guess, and a guess here could give a character the future.

Everything is read just before that event. It is about to happen, so nobody knows it, and what it changes hasn't changed.

## What a character is given

`ActorContext` is words only. No ref or ID leaves, because an ID such as `the-guild-framed-her` says as much as a name. A test compares every path of it with this list, so a new field fails until somebody says why the character may have it.

| Field | Why they may have it |
|---|---|
| `name`, `kind`, `summary` | their own. `notes` are the author's and never go |
| `wants[].want`, `.stakes`, `.method` | their motivations that hold now |
| `pastWants[].want`, `.how` | motivations that ended before now, and how. Not the turn's note or what came of it |
| `state[].attribute`, `.value` | their own state that holds now |
| `carries[]` | what is recorded as held by them now |
| `groups[]` | groups they belong to now |
| `happened[]` | events surely over that they know, as decided below. A version they hold stands in for the event |
| `facts[]` | facts they have a holding knowledge record of |
| `known[]` | other records they have a holding knowledge record of, and events not known to be over that a dated record gives them |
| `situation` | what the writer lets every character see |

- **Whether they know an event** is decided in the order that the reader's view of a scene uses (`standing` in `story/learning.ts`). Their own records of the event come first: if one holds they know it, and if none does they don't, even if they were there. Then comes a version they hold. Then having taken part, themselves or in a group they belonged to, or having been shown it in a scene.
- **A held version hides the event**, both its summary and its label, since "The guild sinks the ship" is a label too. While it isn't certain that they have heard the version, they are given neither. Nothing tells the player that the character only believes something. If they have a record of the event itself, they get the truth, and the version as something that is also said.
- **A record that says since when is taken at its word**, so a character can foresee an event. It is given as still to come. A record without a date gives nothing of an event that isn't over.
- **What somebody else knows** goes through the same check as what the character knows. `allowed` in `actor-sim.ts` is the one place that gives a record's words.
- **What is uncertain is left out**, whatever the reason for the doubt.
- **A secret known to be kept** is given as "Tam knows something that you don't", unless the character has the secret too.
- **Scenes, beats and rules are never given**, even where a knowledge record names one. They belong to the telling.
- **Left out, and for `situation` to say:** relationships (nothing records whether both sides know of one), who else is there, what other people look or act like, who else took part in an event, and an event that is still going on.
- `situation` and an actor's `summary` are free text. A secret written into either is given away.
- A record the character may see is passed on as it is written, so one whose words repeat a secret, such as a later event's label or a drive's stakes, gives it away.

### Where the app says otherwise

The reader's view (`viewpointGap`) puts all events in one line, even where nothing orders them. The simulation leaves out what isn't sure. So it doesn't give an event that the app says is known when:

- their record starts at an event that nothing orders with this moment, or that is simultaneous with it
- they took part in an event that nothing orders with this moment, or in the one about to happen
- their record has no date and the event isn't over
- they were told of it in a scene that has no time

A test runs both over a table of cases and lists each that differs. The simulation never gives an event that the app says isn't known.

### What isn't recorded isn't known

A fact without a holding knowledge record is one the character doesn't know. This is a default of the simulation alone. The rest of the app doesn't read a missing record as ignorance, and how knowledge should work in general is still open (`worldcrafter-lfyv`). In a world with few knowledge records, characters will know little.

## What leaves

A Player's request is a fixed system prompt and the context, with no tools, no conversation, no session prompt and none of the profile's guidance. Of the sampler only a list of known settings goes along, each checked for its type (`SENT`): numbers, `stop` and two other lists of words, and OpenRouter's `provider` and `reasoning`, which its router reads and the model doesn't. The rest is left out, `grammar` and `response_format` included, since the prompt asks for the JSON in words. The Director's call is the same. The tests read the requests as they are sent: `story/fixtures/blindfold.ts` is a world in which every word says who may have it.

The Director is given the whole board, secrets and `directorNotes` included, and the moves. A rule goes as its name and description, not its code.

Both use the model of the co-author's session. It is reasoning that ends in JSON, and the model set for prose may only complete text.

## What comes back

An answer is text from a model. One that is empty, cut off or not the JSON asked for is a typed problem. In a proposal, a beat without a name or a ref to a record that doesn't exist is left out and listed in `dropped`.

- If one Player fails, the others' moves stay, and the Director is told whose is missing and to leave it open. If all fail, the Director isn't asked. Nothing is tried twice.
- Stopping drops the calls in flight and keeps what had come.
- An edit the Director suggests is run through `evaluateCounterfactual`, so it comes with what it would break, fix or move ([Supposing an edit](story-model.md#supposing-an-edit)). One that can't be made is kept as an idea and marked as not checked.
- `proposalCommands` makes the commands that add the beats, planned as the co-author's `write` plans them. Saved together they are one change, with one Undo.

## On the page

A run from What happens next adds the scene, its event, what was typed as its plan and the Director's beats, all in one change. A run on a scene adds only the beats, after those it has. The new scene's title is what was typed, or the first sentence of the Director's summary, which becomes its synopsis. A run without a beat writes nothing. Stopping after the Director has answered still adds the beats, because the answer had come.

**Regenerate Director** asks the Director alone, over the same moves and situation, with the notes now in the field. It isn't shown the beats it replaces.

| When | What it does |
|---|---|
| a beat is as it landed: same words and links, not moved, nothing written under it, no open edit, nothing else linking to it | it is replaced |
| a beat was changed, moved, written under, linked to, or is being edited | it stays, and is named. The new beats go after it |
| text is being generated in the scene | every beat stays |
| the call fails, is stopped or can't be read | nothing changes, and the failure is shown |
| the answer has no beats | the old beats stay, and that is said |
| the run was undone | the scene and the beats are added again |

Beats the writer made are never touched. Of two beats that were swapped, both count as moved. Replacing is one change, and its Undo brings the old beats back.

A change upstream is planned again on the story as it is when it is pressed. What it says it would do is from when the run ended.

## What is stored

Each call's request, in `requests`, in the shape that generation has always stored, so older builds read it. It is stored before it is sent, and one that can't be stored isn't sent. The answers are in what `simulate` returns, and in the tool result when the co-author ran it. On the page the moves, the summary and the changes upstream are in memory and are gone after a reload. `simulate` itself writes no story record.

## Known limits

- One run plays at most eight characters, once each. They don't hear each other.
- Running again without Undo adds more beats after the earlier ones, and the strip then has only the newest change's Undo. History has the earlier one.
- A reason why an edit wasn't checked is the one the co-author would get, so it can name a field or a ref.
- A long list on the board is cut at 80 lines and says so. A very large world can still be more than a small model takes, and then the Director's call fails.
- `replayModel` replays a session's own steps and not the calls inside `simulate`.

# Simulation

A model asked for a whole scene writes characters who act on what the author knows. Here each character is played by a call that is given only what they have to go on, and one more call, the Narrative Director, turns their moves into beats for the scene, or suggests what to change upstream so that another turn becomes believable. The idea is in [Philosophy](../philosophy.md#simulate-forward-check-backward). Nothing it proposes is saved by itself.

| Where | What |
|---|---|
| `app/src/story/actor-sim.ts` | what one character has to go on (`ActorContext`) |
| `app/src/story/director-board.ts` | what the Director sees (`DirectorBoard`) |
| `app/src/story/simulation.ts` | reading the answers, and `proposalCommands`, which turns a proposal's beats into story commands |
| `app/src/agent/simulate.ts` | the calls, and `simulate` |
| `app/src/agent/co-author-tools.ts` | the co-author's `simulate` tool |

No page shows it yet. That is `worldcrafter-0tvf`.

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
| `happened[]` | events surely over that they took part in or have a record of knowing. A version they hold stands in for the event |
| `facts[]` | facts they have a holding knowledge record of |
| `known[]` | other records they have a holding knowledge record of |
| `situation` | what the writer lets every character see |

- **A held version hides the event**, both its summary and its label, since "The guild sinks the ship" is a label too. It does so even if the character also has a record of knowing the event, and while it isn't certain that they have heard the version. In the second case they are given neither. Nothing tells the player that the character only believes something.
- **What is uncertain is left out**, whatever the reason for the doubt.
- **A secret known to be kept** is given as "Tam knows something that you don't", unless the character has the secret too.
- **Scenes, beats and rules are never given**, even where a knowledge record names one. They belong to the telling.
- **Left out, and for `situation` to say:** relationships (nothing records whether both sides know of one), who else is there, what other people look or act like, who else took part in an event, and an event that is still going on.
- `situation` and an actor's `summary` are free text. A secret written into either is given away.

### What isn't recorded isn't known

A fact without a holding knowledge record is one the character doesn't know. This is a default of the simulation alone. The rest of the app doesn't read a missing record as ignorance, and how knowledge should work in general is still open (`worldcrafter-lfyv`). In a world with few knowledge records, characters will know little.

## What leaves

A Player's request is a fixed system prompt and the context, with no tools, no conversation, no session prompt and none of the profile's guidance. The profile's sampler goes along, without any key that could carry tools or text (`NOT_SENT`). The tests read the requests as they are sent: `story/fixtures/blindfold.ts` is a world in which every word says who may have it.

The Director is given the whole board, secrets and `directorNotes` included, and the moves. A rule goes as its name and description, not its code.

Both use the model of the co-author's session. It is reasoning that ends in JSON, and the model set for prose may only complete text.

## What comes back

An answer is text from a model. One that is empty, cut off or not the JSON asked for is a typed problem. In a proposal, a beat without a name or a ref to a record that doesn't exist is left out and listed in `dropped`.

- If one Player fails, the others' moves stay, and the Director is told whose is missing and to leave it open. If all fail, the Director isn't asked. Nothing is tried twice.
- Stopping drops the calls in flight and keeps what had come.
- An edit the Director suggests is run through `evaluateCounterfactual`, so it comes with what it would break, fix or move ([Supposing an edit](story-model.md#supposing-an-edit)). One that can't be made is kept as an idea and marked as not checked.
- `proposalCommands` makes the commands that add the beats, planned as the co-author's `write` plans them. Saved together they are one change, with one Undo.

## What is stored

Each call's request, in `requests`, in the shape that generation has always stored, so older builds read it. It is stored before it is sent, and one that can't be stored isn't sent. The answers are in what `simulate` returns, and in the tool result when the co-author ran it. No story record is written.

## Known limits

- One run plays at most eight characters, once each. They don't hear each other.
- A long list on the board is cut at 80 lines and says so. A very large world can still be more than a small model takes, and then the Director's call fails.
- `replayModel` replays a session's own steps and not the calls inside `simulate`.

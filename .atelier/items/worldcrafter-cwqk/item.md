---
schema: atelier.item
schema_version: 3
id: worldcrafter-cwqk
title: Build epistemically blindfolded actor simulator and Narrative Director multi-pass engine
status: changes_requested
mission: worldcrafter-whvh
labels: []
priority: high
blocked_by:
- worldcrafter-zdud
- worldcrafter-meyc
implementers:
- thread:delegated-task:command%3Amcp%3A8bfddc54-6042-4b31-a14d-e7f77c6aee0b%3Adelegate-task%3A1bac50d7-1d19-4c87-adc7-a36e0491db9f
ready: null
trivial: null
caused_by: null
created_at: 2026-12-28T06:57:07.281Z
---

## Goal

Build the forward D&D-style simulation engine: mechanically blindfolded character passes ("Play actor X") followed by a Narrative Director (GM) synthesis pass that combines honest actor moves with unresolved promises, clocks, active Fronts, canon anchors, and pacing diagnostics.

See [decisions.md](../../missions/worldcrafter-whvh/decisions.md) Fork 5 and [architecture.md](../../missions/worldcrafter-whvh/architecture.md) §8.

Owes mission criterion 9:
- Build pure `app/src/story/actor-sim.ts` with a strict mechanical epistemic blindfold:
  - `buildActorContext(story, chronology, { actorId, atEventId, sceneId?, situation })` requires an explicit `atEventId` or a scene with a resolved opening event (`sceneWorldContext.opens`); returns a typed `err` if neither is placed (never guesses chronology).
  - Applies `learning.ts:278-295` Version precedence: if `actorId` holds a `Knowledge` record of a `Version` of event `E`, passes ONLY that `Version`'s text and suppresses `event.summary`.
  - Strips future `DriveTurn`s (keeps only turns strictly before `atEventId`), includes only `status === "holds"` `EntityState` and `inventory` (excludes `uncertain` candidates), applies a closed-world default for `Fact`s lacking a holding `Knowledge` record (explicitly tested; leaves `worldcrafter-lfyv` open for Sumeet), and excludes `Actor.notes` by default (uses `Actor.summary`).
  - Separates actor-visible `situation` from author-only `directorNotes` (passed exclusively to the Director, never to Player actors).
- Build `app/src/agent/simulate.ts`:
  - **Player passes:** Runs parallelizable model calls (one per selected actor) with `tools: []` and empty chat history regardless of active role defaults (`agent/profiles.ts:15-38`), `AbortSignal` cancellation, and stored inspectable requests, parsing `{ intent, action, spokenOrInternal, reasoning, wouldChangeMindIf }`.
  - **Director (GM) pass:** Feeds Player outputs + full author board (`sceneWorldContext`, `directorNotes`, unresolved `ReaderQuestion`s, unused `plants`, `Count`s near thresholds, active `Etude`s with `trajectory` Fronts, upcoming `canon` events, `analyzePacing` signals, and enabled `StoryRule` summaries) to produce a reviewable `SimulationProposal` (`summary`, proposed typed `Beat` drafts, optional `retconSuggestions`). Never writes to canon automatically.
- Expose a clean `simulate` tool to Co-author (requiring `atEvent` or a placed `scene`, plus `actors`, `situation?`, `directorNotes?`) within the `<= 16,500` char mission ceiling.

## Ready for review

- [x] `app/src/story/actor-sim.ts` requires an explicit `atEvent` or placed scene (returning a typed error when unplaced) and enforces all epistemic blindfold rules. Named unit tests verify: (a) participant holding a false `Version` never receives the true `event.summary`, (b) future `DriveTurn`s are stripped, (c) uncertain `inventory`/`EntityState` candidates are excluded, (d) unrecorded `Fact`s are excluded under the closed-world default, (e) `Actor.notes` and `directorNotes` never appear in Player context.
- [x] `app/src/agent/simulate.ts` runs Player calls with `tools: []` and empty conversation history (tested directly on the final outgoing `LlmRequest` even when the configured profile is `plan`), supports `AbortSignal` cancellation, logs inspectable requests, runs the Director pass returning structured `SimulationProposal` (`summary`, typed `Beat` drafts, `retconSuggestions`), and never mutates canon on its own.
- [x] Co-author exposes the `simulate` tool, verified by stub-LLM runner tests (`app/src/agent/stub-llm.ts`), with `eval-coauthor.ts --measure-only <= 16,500` chars.
- [x] `cd app && bun run check` and `cd app && bun run build` pass.

## Scope

In: `actor-sim.ts`, `simulate.ts`, Co-author `simulate` tool wiring, request logging/inspection, and adversarial outgoing-request/stub-LLM tests.
Out: Scene / "What happens next" UI (`worldcrafter-0tvf`) and full assembled mission verification (`worldcrafter-2qic`).

## Report

### Round 2

Both of Gemini's findings held, and so did what the second reader found about the sampler, event tags and counts. Nothing was rebutted. The rest of the Report is brought up to date.

- **Nested knowledge (`1-6p83.1`).** One function, `allowed` in `actor-sim.ts`, now gives a record's words, whether the character holds it or only knows that somebody else does. The guild in the fixture has a record of every kind that knowledge can name, and Mara and Tam know that it has. The compiler asks for an entry when a kind is added. With the gate taken out of nested records, 20 tests failed.
- **What they know of an event (`1-6p83.2`).** `viewpointGap` and the simulation both call `standing` in `learning.ts`: their own records of the event, then a version, then having taken part or been shown it. Taking part through a group counts, and so does being shown it in a scene. Someone who has the truth and a version gets the truth, and the version as "It is also said: ...".
- **The sampler.** An allowlist (`SENT`), each value checked for its type. The Director's call uses the same and needs no more.
- **A dated record.** `viewpointGap` gives an event wherever a record of it holds, over or not. So does the simulation now, where the record has a `since`. Round 1 left out an event surely still to come. It is given as "Still to come", not as something that happened.
- **The board** has event tags, and a count near its threshold when two unordered changes agree on its value.
- **The second reader's cases** are in `simulate-review.test.ts`. Four expect otherwise by the lead's rulings: the two about the flood (a dated record gives the event), the held event and version (the truth, with the version beside it), and the label that repeats a secret (a known limit).

The simulation and `viewpointGap` still differ in six cases of the 25 in `actor-sim.test.ts`. In each the app says the character knows, and the simulation leaves it out:

| Case | Why |
|---|---|
| Their record starts at an event nothing orders with the moment | the app puts all events in one line |
| Their record starts at an event simultaneous with the moment | the same |
| They took part in an event nothing orders with the moment | the same |
| They take part in the event about to happen | the app counts the scene's own event as seen |
| Their record of an event still to come has no date | it doesn't say that they knew beforehand |
| A scene without a time revealed it | the app takes such a scene to be over once it is told |

The co-author can now play a moment of the story forward. Each character is played by a model call that gets only what that character knows, and a Director call turns their moves into beats or suggests changes upstream. No page shows it yet; that is `worldcrafter-0tvf`. No live model ran, so nobody has seen whether real moves and proposals are any good. The design is in `docs/rebuild/simulation.md`.

### Known limits

- In a world with few knowledge records, characters will know little. A fact without a holding record counts as unknown, in simulations only; `worldcrafter-lfyv` stays open.
- A character isn't told their relationships, who else is there, who else took part in an event, or an event still going on. No record says whether they know. The writer puts it in `situation`.
- Secrets typed into `situation` or an actor's summary are given away.
- A record the character may see is passed on as written, so one whose words repeat a secret, such as a later event's label, a drive's stakes or a fact's text, gives it away.
- The sampler's `grammar`, `response_format` and any setting not on the list in `simulate.ts` don't go with a simulation, though they do with everything else the profile sends.
- A failed call isn't tried again. A very large board can be more than a small model takes, and then the Director's call fails and the moves are kept.
- `simulate` reports nothing until it ends, and `replayModel` can't replay the calls inside it.

### What was missing from the plan or named wrongly

- `sceneWorldContext` has no `opens`. `sceneMoment` in `world-state.ts` gives a scene's own place in time instead. The usual chronology assumes that an unplaced scene follows the ones told before it, so only a scene's events or its saved placement count here.
- An event's label gives the truth away as well as its summary, and so does an ID. Players get neither refs nor IDs.
- Saying that a character "believes" something tells the player it may be false. Nothing in the request says so.
- A profile's sampler goes into the body as it is, so one with `tools` or `plugins` would give a Player tools. `simulate.ts` sends only the settings it lists.
- Adding a beat also takes `setBeat`, besides the four commands the plan names.

### Which model

Both calls use the model and sampler of the co-author's session, which is the `plan` binding. They reason and end in JSON, and the model for prose may only complete text. The session's prompt, conversation and tools, and the profile's guidance, aren't sent.

### What a run stores

One record in `requests` for each Player and one for the Director, saved before it is sent, in the shape generation already stores (version 3). There is no new kind of record or field, and no migration. `documentId` is the scene's document, or the scene's ID, or the event's. The change log gets one entry for each, which names the request and no story record. When the co-author ran it, the answers are also in that step's tool result, under `data.calls`. Older builds read version 3, by reading their code; I didn't open such a world in one, and `sync-builds-trial.ts` wasn't run because no stored shape changed.

### Every field, and why it may be there

A Player's context (`CLASSIFIED` in `actor-sim.test.ts` fails on any other path):

- Their own: `name`, `kind`, `summary`, `state[].attribute`, `state[].value`, `carries[]`, `groups[]`, all holding now.
- Their motivation: `wants[].want`, `wants[].stakes`, `wants[].method`, holding now; `pastWants[].want`, `pastWants[].how`, ended before now.
- What they learned: `happened[]`, `facts[]`, `known[]`, each from a holding knowledge record, or for an event from taking part or being shown it.
- From the writer, for every character: `situation`.

The Director's board (`BOARD` in `simulate.test.ts` fails on any other part). `situation` is the only part Players are given too; the rest is the author's: `premise`, `moment`, `directorNotes`, `scene`, `beats`, `told`, `cast`, `beliefs`, `state`, `ties`, `questions`, `setUps`, `clocks`, `fronts`, `canon`, `pacing`, `rules` (name and description, no code), `events`, `accounts`, `facts`, `drives`, `undecided`, `things`.

### Evidence

- **Blindfold.** `simulate.test.ts`, "holds none of what the character can't know, in any part of the request": over 70 marked secrets in `fixtures/blindfold.ts`, searched for in the whole request each Player call sent. The Director's request has all its parts. To see them fail, I added a field, which the classification test caught, and sent `notes` as `summary`, which the request test caught.
- **No tools or history.** "is two messages with no tools and no history, whatever the profile says". The body has no `tools` key at all, since `buildRequest` leaves an empty list out. The runner test checks the same over HTTP from a `plan` session.
- **Nothing written.** "is its requests: no story record, document or story change is written".
- **Unplaced.** "an unplaced scene is refused with what to place, never guessed", and the same through the tool.
- **Bad output.** "answers that can't be used": empty, prose, wrong shape, cut off, server error, invented refs.
- **Stop and failure.** "stopping", four tests, one of which sees the connections closed. If one Player fails, the Director is told "No move came back. Leave what they would do open." If all fail, it isn't asked.
- **Applying.** "is one batch and one change, the same as the co-author's write", with one Undo. "changes upstream" has edits checked and not checked.
- **Co-author.** "is called, read and written up through the runner".
- **Size.** `eval-coauthor.ts --measure-only` gives 15,951, from 14,907: 1,044 more, of 1,300 allowed. The two tests that held it at 15,000 now hold it at 16,000, and the one on tool definitions went from 6,700 to 7,000 estimated tokens. About 540 are left under the ceiling of 16,500.
- Round 2: `bun run check`: "7043 pass, 1 skip, 0 fail. Ran 7044 tests across 290 files. [346.89s]". The skip was there before. `bun run build`: "built in 1.82s". `bun run check:co-author`: "PASS". The size is still 15,951.
- `bun run check:script`: "PASS" in round 1, not run again, since no script or rule code changed.

### A worked example

The lighthouse fixture at the spring tide, with a true summary added to the wreck, the tide made canon and a record that Mara knows of the wreck. The answers are scripted.

Ivo's request, after the system prompt:

```
You are Ivo.

What has happened, as you know it:
- The guild says the keeper let the lamp go dark.

Where you are now, and what is going on:
The causeway is open. They stand in the lamp room.
```

He was in the wreck, but holds the guild's version of it, so he isn't given "The guild withheld the oil, and the lamp died at midnight." Mara is. His move:

```
Intent: Get an answer out of her
Action: Asks Mara why she let the lamp go dark
Says or thinks: You were on watch. I nearly drowned.
Why: I was in the wreck, and I was told the keeper let the lamp go dark.
Would act otherwise if: I saw that there was no oil to burn
```

Some of the Director's board:

```
## The author's notes for you alone. No character knows these
He must leave alone.

## Set up and not paid off yet
object:lamp ("The lamp"), in scene:arrival

## Counts near a value that matters
count:hands ("Hands at the light"): 2 of 3, reaching more than half (2)

## Fixed events still to come. The story has to be able to reach them
event:tide ("The spring tide") (now): The causeway opens.

## Events, as they really happen
event:wreck ("The wreck") (before): The guild withheld the oil, and the lamp died at midnight.
```

What the co-author reads of the proposal, with one retcon and one invented ref (its lines on pacing are left out here):

```
The director's proposal: Ivo accuses her, and the empty barrels answer him before she does.

Beats:
{"ref":"beat:confession/the-accusation","name":"The accusation","summary":"Ivo asks why the lamp went dark.","depicts":["event:tide"],"reveals":["version:guild-account"]}
{"ref":"beat:confession/the-barrels","name":"The barrels","summary":"She has him count them.","reveals":["event:wreck"],"paysOff":["object:lamp"]}

Change upstream 1: Mara already believes the guild's account of the wreck when the storm begins. Why: She would blame herself and stay.
Edit: {"knowledge":[{"ref":"knowledge:mara-blames-herself","actor":"actor:mara","how":"believes","what":"version:guild-account","since":"event:storm"}],"events":[{"ref":"event:wreck","causes":["event:tide"]}]}
Supposed only: nothing was saved.

It would break:
- "The wreck" happens before "The spring tide", which is recorded as its cause.

Fixed events (canon) it touches:
- event:tide ("The spring tide"): its causes or effects change: event:wreck ("The wreck")

Left out of the director's answer:
- beats[1].reveals[1] (event:the-theft): there is no such record
```

### Responses

- 1-6p83.1: fixed in 0f2181822d3c5b3f862990aef5673d845bfe63b4
- 1-6p83.2: fixed in 0f2181822d3c5b3f862990aef5673d845bfe63b4

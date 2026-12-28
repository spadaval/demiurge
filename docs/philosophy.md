# Philosophy

Demiurge is an AI-native worldbuilding and story tool. This page says what belongs in the story model, what stays in prose, and how AI takes part. Read it before you add a record, a field or a check. [The story model](rebuild/story-model.md) describes the records themselves, and [PRODUCT.md](../PRODUCT.md) describes what the app does.

Most of this describes the app today. Anything under a heading that says "planned" is the direction of mission `worldcrafter-whvh` and isn't built yet.

## AI in the app

### An agent can do what the user can

An AI agent should be able to perform actions in the app in the same way that the user can. This also makes the app easier to test.

### AI-generated blocks are marked and kept apart

There are two reasons:

1. It makes it easy to give these blocks special capabilities, such as a regenerate button and a token view.
2. It shows that the content is AI-generated and needs further scrutiny.

When AI-generated content is ready to be part of the document, it can easily be turned into regular paragraphs. That removes the marking from the page. The record of the request that wrote it stays outside the text, so History can still show where the words came from.

### Agents do the bookkeeping

A role-playing game such as a CRPG tracks who holds what, who knows what and what has already happened. Keeping that state by hand is too much work for most writers, which is why plain text usually wins. Here an agent can do it: it works on the same records as the writer, through the same commands, and its changes can be undone. The test is that a structured story should feel as easy to work on as plain text. If a feature makes the writer fill in forms, give that work to the agent or drop the feature.

## The story model is a specification

The story model is an executable behavioral specification: "TLA+ for stories". TLA+ is a language for stating how a system must behave, separately from the code that implements it, so that a program can check the statement. The story model does the same for a story. It records what happens, what is true when, and who knows it, and code can answer questions from it.

It is not a syntax tree of the prose: nobody should be able to rebuild the text from it. It is also not a diagram that only people can read. `worldStateAt` works out who holds an object as an event opens, and `storyContradictions` lists places where the records disagree.

### Specification and implementation

The story bible is the specification, and the prose is the implementation. The bible holds what scenes must agree on. Within that, the prose is free, and it always holds more than the bible does.

- **Prose is anchored to the model, never compiled from it.** A passage belongs to a scene or a beat, and many different passages could satisfy the same one. An AI can draft or adjust a passage from a beat, but the result is ordinary text that the writer can change or replace.
- **Either side can be wrong.** When a scene contradicts the bible, decide which one to change. Drafting often shows that the plan was the mistake.
- **A broken rule is a finding, not a refusal.** Contradictions are normal while a story is being worked out, so the app keeps them and lists them.

### What to model: local and non-local

Ask one question before you record something: **could another scene be wrong because of this?** If so, it is non-local, and it belongs in the model. If it only matters inside its own scene, it is local, and it stays in the prose.

| Model it (non-local) | Leave it in the prose (local) |
|---|---|
| Events, their order and their causes | Emotional texture and mood |
| Changes of state, such as a death or a move | Sentence rhythm, diction and imagery |
| Who owns or holds a thing | Gestures and small business |
| Counts, such as days of food left | How a line of dialogue is phrased |
| What someone knows or believes, and since when | Ambiguity that each reader settles for themselves |
| What the reader has been told, and what is held back | |
| Laws of the world | |
| Events the story must arrive at | |

For example, "Mara gives Ivo the knife" is non-local, because a later scene can't have Mara draw it. "Mara hesitates before she lets go" is local. If the hesitation is there because she knows what Ivo will do with the knife, that knowledge is non-local and the hesitation is still prose.

A beat that only sets a mood is a good beat. It needs no links.

### Formalize gradually

A sketch with nothing connected to it is normal, and a complete model is not a goal. Record a commitment when something is about to depend on it. Leave the rest as a sentence, or leave it out.

This was learned from use. The app used to report a person with no drive, and sessions deleted minor characters to clear the report. It reported each fact linked to nothing, and a writer linked every fact just to empty the list. Those kinds of gap are now in `RETIRED_GAP_KINDS` in `app/src/story/story.ts` and are no longer reported. The gaps that remain are optional prompts, and any of them can be marked as deliberate. Don't add a check whose easiest fix is to delete something true or to add a link that means nothing.

### Subtext and perception

The model doesn't parse prose for meaning. It records what is true and what each scene does with it, and subtext is the gap between the two.

- **Authorial subtext** is what the model holds as true and the surface of the prose doesn't say. A scene's `implies` names a record the reader can infer, and `withholds` names one kept from the reader where they would expect it. If a subtext matters to no other scene, leave it in the prose.
- **Ambiguity meant for the reader stays open.** An open question marked `leftOpen` stays unanswered in the telling on purpose, whether or not the author knows the answer. Don't choose an answer to tidy the model.
- **Characters who see one event differently** are modeled as competing accounts. The event's own summary is what really happened, each `Version` is one account of it, and a `Knowledge` record says which account someone believes and since when. Don't try to work this out from how the prose is worded.

## Simulate forward, check backward

A writer should be able to change the world upstream and see what follows, instead of moving each character by hand to where the plot needs them. If a character wouldn't do what the plot needs, change what they want, what they know or what happened to them.

Backward checking exists in part. `storyContradictions` finds a fixed set of problems, such as an effect placed before its cause, and `traceDependents` lists the records and prose that may still state the old version after a change.

### Planned

Mission `worldcrafter-whvh` adds the rest. The app has no page for any of this yet:

- **Typed beats.** Beats become records in the story bible, with optional links like the ones scenes have. Today a beat is free text kept beside its document, and none of the checks above read it.
- **World rules.** A writer or the co-author writes a world's own laws as small TypeScript checks, run in a sandbox. Today such a law is only text, in a fact or an article.
- **Characters played blind.** The co-author can already do this and the next (`simulate`, [Simulation](rebuild/simulation.md)), and no page shows them yet. A model plays one character and is given only what that character knows or believes at that moment, not the author's secrets or the future.
- **A Narrative Director.** A second pass takes those honest moves and the whole story, including its open promises and the events it must arrive at. It proposes beats, or changes upstream that would make the needed turn believable. The writer accepts them or doesn't.
- **Pacing signals and what-if checks.** The app points out stretches where nothing structural changes, and shows what a hypothetical change would break or fix. The co-author can already ask for both (`check`), and no page shows them yet.

The loop is: change something upstream, let the characters act on what they know, check the result against the rules, and change something again.

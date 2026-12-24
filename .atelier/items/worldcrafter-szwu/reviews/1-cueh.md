---
schema: atelier.review
schema_version: 3
round: 1
commit: 406e221768239d96c6b117f7fe41b2462e17b0c5
reviewers:
- thread:delegated-task:command%3Amcp%3A8101d211-2ed5-4d56-acab-03afb09839b0%3Adelegate-task%3Abcb91e35-079f-45b9-946e-518daadfb1a8
model: claude-opus-5-6
verdict: changes
created_at: 2026-12-24T01:32:49.373Z
---

## Summary

The one field works as a plan, and it stays simple: a title, beats, people and Only add all do what the Goal asks. One Done when line does not hold: Undo pressed as a beat's text lands leaves the rest being written. Two more problems lose or miss something the writer said. All three have small fixes.

- **Complexity:** medium. The field gains its own state for links, and adding a scene now runs beat creation and beat drafting in turn.
- **Value:** high. Directing the scene before it is written is the outcome itself.
- **Risk of merging it:** medium. Undo can go on sending paid requests, but no stored writing is lost and a revert undoes the change.

The size fits the value, so there is nothing to shrink or reject.

What I checked:

- I read the whole source diff, and followed it into `beat-drafting.ts`, `writing-work.ts`, `passages-controller.ts`, `scene-creation.ts`, `objects.ts` and `generation.ts`.
- `bun run check:fast` (types, Biome and all tests) and `bun run build` pass.
- All seven Chrome checks pass. `check:regenerate` first failed at 320px, waiting for focus on Next version, while other checks ran beside it. It passed alone.
- `bun run shots` passes for the three `scene-next` shots at 1440x900 and 390x844. I looked at the planned scene at both sizes: the field grows, and the people, the beat count and the buttons fit. I did not repeat the other 127 shots.
- With temporary tests in `what-next.app.test.tsx`'s setup, since removed, I tried Undo at different moments, a double press, the pencil over a typed plan, people taken out and named again, and a person as a set-up.
- The deferred finding from worldcrafter-ab2l is fixed: `builder.ts` now looks at the whole scene's text, with a test.

What I could not check: the writing with a real model, and any browser but Chrome.

## Finding 1: Critical: Undo as a beat's text lands doesn't stop the beats after it

Recommendation: fix now

The Done when line "Undo stops the beats still to be written, moves the scene to Trash and goes back" does not hold between two beats.

Undo calls `slot.state.get().stop?.()` (`app/src/app/what-next.ts`). `runWriting` clears `stop` once a reply ends, and the next beat sets a new one. In between, while the finished text is put in the page and saved, there is nothing to call. The loop in `draftUnwritten` never learns of the Undo, so it goes on to the next beat. Undo then waits on `await written`, which is every beat left.

Reproduced with three beats: I pressed Undo when the first draft was being applied, after 1 request. All 3 requests were sent before the scene went to Trash. Pressing it just after the draft was applied did the same.

The writer sees a beat appear, presses Undo, and nothing seems to happen until the whole scene has been written and paid for. The existing test presses Undo only while a reply is streaming. The stop has to belong to the whole run, for example a signal that `draftUnwritten` checks before each beat. A test should press Undo while a draft is being applied.

## Finding 2: Important: "Change first" replaces a plan the writer has typed

Recommendation: fix now

The case: the writer asks for ideas, types a scene and its beats, then presses the pencil on an idea, perhaps to borrow from it. The ideas and their pencils stay on the page while the field has text. The pencil calls `whatNext.type(documentId, idea)`, which overwrites everything typed, with no question and no Undo.

Reproduced: a field with three lines held only the idea afterwards. The text is kept nowhere else. I did not try Ctrl+Z in Chrome, but the value is set by React, which normally leaves the browser nothing to undo.

The typed plan should survive the press, for example by offering the pencil only while the field is empty, or by giving the press an Undo.

## Finding 3: Important: someone taken out of one plan is left out of the next one that names them

Recommendation: fix now

The people and things added or taken out are kept apart from the text they were chosen for, and `type` never clears them. The Done when line says people the words name are put in the scene.

Reproduced: I typed "Ivo hides", took Ivo out, then pressed the pencil on the idea "Ivo rings the bell". The field names Ivo and no one is shown as in the scene. Emptying the field and typing "Ivo comes home" gives the same result. By the same code, something added for the first plan stays on the second.

The missing name can be noticed, but nothing says why it is missing. Choices should be dropped when the field is emptied or an idea replaces its text.

## Finding 4: Useful: a second press before the scene before has saved makes every beat twice

Recommendation: defer

`make` checks `manuscript.creation.get().pending` before `await session.flush()`. Two presses in that gap both get through. `createScene` gives both the same scene, and then each adds the beats.

Reproduced with two Enter keys in a row on "Storm", "Beat a", "Beat b": one scene, with the beats a, a, b, b, and 4 writing requests instead of 2. Before this change a double press was harmless, because `generateNext` ignores the second.

The gap lasts only as long as the save, and I did not measure that in a browser, so a double click may seldom hit it. The fix is small: refuse a second `make` for a document while one is running.

## Finding 5: Useful: a person that an earlier scene set up can't be paid off

Recommendation: defer

A scene can plant any record, a person included, so `unusedSetUps` can return one. The menu then lists that person under both "Who is in it" and "Pays off", and the two rows turn on and off together. `make` sorts links by kind, so the person goes to `actors` and never to `paysOff`.

Reproduced with a scene that plants Ivo: after choosing him, the new scene had `actors: ["ivo"]` and an empty `paysOff`. He stays listed as unused. Either leave people out of the "Pays off" list or keep the two choices apart.

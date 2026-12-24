---
schema: atelier.review
schema_version: 3
round: 2
commit: d32d06e8ee2180429932ab568c5d2ecb78319d8c
reviewers:
- thread:delegated-task:command%3Amcp%3A8101d211-2ed5-4d56-acab-03afb09839b0%3Adelegate-task%3A077bbeb7-f93a-4b2b-bdc7-6b5f1450c85e
model: claude-opus-5-6
verdict: approve
created_at: 2026-12-24T01:54:47.956Z
---

## Summary

The three round 1 findings are fixed, and I found nothing that should block the merge. One small problem remains in how the field decides that a plan is a new one, and it can wait.

What I checked:

- I read the fix commit 0bf462c5 in full, the rest of the source diff, and the drafting path it runs through in `beat-drafting.ts` and `writing-work.ts`.
- `bun run check:fast` (types, Biome and all tests) exits 0, and `bun run build` passes.
- All seven Chrome checks pass. I ran the three with time limits one at a time.
- `bun run shots` passes with 130 shots at 1440x900 and 130 at 390x844. I looked at the planned scene at both sizes: the people, the beat count and the buttons fit.
- With temporary tests, since removed, I pressed Undo at each of the first 24 changes of state in a run of four beats, and I cut a plan's beats after choosing who is in it.
- Round 1's two deferred findings are fixed as well. A second press while the scene is being added does nothing, and a person can be paid off without being put in the scene. Both have tests that pass.

What I could not check: the writing with a real model, and any browser but Chrome.

## Finding 1: Critical: Undo as a beat's text lands doesn't stop the beats after it
Recommendation: fix now
Was: 1-cueh.1
Response: fixed in 0bf462c520c48009a95bd6076d02af76038e86f5
Now: fixed

The run now has its own signal, which `draftUnwritten` checks before each beat. I pressed Undo at 24 successive points: before the first request, during replies, and while finished text was being put in the page. No further request was sent after any of them, and the scene went to Trash each time.

## Finding 2: Important: "Change first" replaces a plan the writer has typed
Recommendation: fix now
Was: 1-cueh.2
Response: fixed in 0bf462c520c48009a95bd6076d02af76038e86f5
Now: fixed

The pencil shows only while the field is empty or holds an unchanged idea, so it can no longer replace a plan the writer typed. The test covers it.

## Finding 3: Important: someone taken out of one plan is left out of the next one that names them
Recommendation: fix now
Was: 1-cueh.3
Response: fixed in 0bf462c520c48009a95bd6076d02af76038e86f5
Now: fixed

`type` now drops the choices when the field is emptied, when an idea replaces its text, or when one edit keeps less than half of it. Tests cover emptying the field and replacing its text. That last rule has a side effect, which is finding 4.

## Finding 4: Useful: cutting most of a plan's beats at once undoes who was taken out and what was added
Recommendation: defer

`goesOn` in `app/src/app/what-next.ts` takes an edit that keeps less than half of the text for a new plan. Selecting the beats and deleting them is such an edit, though the scene on the first line is the same.

Reproduced: I typed "Mara meets Ivo at the gate" with two beats, took Ivo out and added the lamp as paid off. Then I removed both beats in one edit. Ivo was back in the scene and the lamp was gone, with the first line unchanged. Write would then save the scene that way.

The buttons under the field do show the change, and two presses put it right, so this need not hold the merge. Counting a plan as the same while its first line is unchanged would fix this case.

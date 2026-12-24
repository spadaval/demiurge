---
schema: atelier.review
schema_version: 3
round: 2
commit: b9cbf829da22d19e3c4e2ba35efc86f8e3d4637c
reviewers:
- thread:delegated-task:command%3Amcp%3A8101d211-2ed5-4d56-acab-03afb09839b0%3Adelegate-task%3A7223187d-23c5-4f92-9f63-4c59a64ee3c4
model: null
verdict: approve
created_at: 2026-12-24T01:02:04.954Z
---

## Summary

Both blocking findings from round 1 are fixed, and nothing new blocks the merge.

What I checked:

- I read the fix commit `124a8b12` in full, and the parts of the whole change it touches.
- **Ended wants:** I gave a person one want that was satisfied, one renounced and one replaced in scene one, and put them in scene two. The writing packet for scene two lists only the replacement. Scene one, where the wants end, still lists all four, which is right because they are alive as it opens. The story agent's packet still lists all four, as the Report says.
- **Requests with a task:** I compared the 30 captured inputs with master's `builder.ts`, using the text "The rain fell." and no earlier scenes. With no task, with a task naming Saltcombe, and with that task plus a title naming Saltcombe, all 30 were identical to master's. The one exception is Finding 3.
- **Round 1's two deferred findings** were also taken up. A scene added while the writer clicks elsewhere is now opened in the background and written, with a test. `scene-next` and `scene-next-written` are new shots. I looked at the first at 1440x900 and the second at 390x844: the ideas fit, and the long title wraps in full.
- `bun run check:fast` and `bun run build` pass. `bun run shots` passes with 129 pages at each of 1440x900 and 390x844.
- All seven Chrome checks pass. `check:story-trees` failed once, on its time limit ("unfold took 120 ms"), while I ran other browser checks beside it. It passed on a second run, with a worst unfold of 74 ms.

What I could not check: the prompts with a real model, and any browser but Chrome.

## Finding 1: Critical: a want that was met still reaches the model when its owner is in the scene
Recommendation: fix now
Was: 1-duzn.1
Response: fixed in 124a8b1299776d486f4bb060755d06b12f09122d
Now: fixed

## Finding 2: Important: requests with a task changed even where there are no earlier scenes
Recommendation: fix now
Was: 1-duzn.2
Response: fixed in 124a8b1299776d486f4bb060755d06b12f09122d
Now: fixed

## Finding 3: Useful: a scene with text still brings in who its title names when the caret is on an empty line above that text

Recommendation: defer

The Done when line says a scene with its own text and none before it gets the same request as before. `buildContext` decides that a scene has no text from `prose`, which is only the text before the cursor (`app/src/context/builder.ts:501`).

Reproduced: the content is an empty paragraph followed by "The rain fell.", with the cursor on the empty paragraph and `about` set to "Saltcombe burns". 24 of the 30 captured inputs then differ from master's. With the cursor at the end, none do.

It needs an empty first line with text under it, and all it does is bring in articles the title names, so it does little harm. Either test the whole document for text, or have the comment on `about` say "no text before the cursor". The new test covers only a cursor at the end.

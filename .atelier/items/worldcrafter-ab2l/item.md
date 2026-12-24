---
schema: atelier.item
schema_version: 3
id: worldcrafter-ab2l
title: "Write the next scene from the end of the last one: ideas, a title, and the text"
status: changes_requested
mission: null
labels: []
priority: medium
blocked_by: []
implementers:
- 665bfe62-a191-48a8-8882-ac5db44dfd96
ready: null
trivial: null
caused_by: null
created_at: 2026-12-23T23:47:21.523Z
---

## Goal

The writer should be able to grow the manuscript the way a story tree grows: from the end of the last scene, pick or type what happens next and have it written. Until now the manuscript only offered an empty "Untitled" scene, and the model wrote it without seeing any earlier scene's text. This is the first step of one manuscript that takes over what story trees do well, agreed with Sumeet ("this is worth trying. Build it out.").

## Ready for review

- [x] The last scene, once it has text, ends with "What happens next": a field, and Suggest, which streams in five ideas from the Brainstorm model. Suggest others passes over the ones already shown.
- [x] Pressing an idea, or Enter in the field, adds a scene with that name after this one in the same chapter, opens it and writes it. Without a Writing model nothing is added and the page says why.
- [x] Undo, even while the text is arriving, stops it, moves the scene to Trash and returns to the scene before, where the other ideas still are.
- [x] A scene with another after it ends with a link to that one. Articles, drafts, a blank last scene and a read-only tab have no field.
- [x] The request for a scene with little text holds the end of the scenes before it, within the same window and budget, and the context viewer shows it. A scene with its own text and none before it gets the same request as before, apart from wants that have ended.
- [x] The model is no longer told that a character wants something they have already met, given up or replaced by that scene, neither on their card nor under "People in it".
- [x] A long title wraps on the page and is never cut off, for scenes and articles.
- [x] `bun run check`, the seven Chrome checks, and `bun run shots` at 1440x900 and 390x844 pass.

## Scope

- `app/src/app/`: `what-next.ts` and `next-scene.tsx` (new), `generation.ts`, `scene-creation.ts`, `objects.ts`, `draft-title.tsx` and the CSS.
- `app/src/story/threads.ts` (new) and `drivesAt` in `learning.ts`; `app/src/context/` for the earlier scenes' text.
- `DESIGN.md` and `PRODUCT.md`.
- No branches, no change to what a world stores about its story, and story trees stay as they are. Giving the new scene people, links and beats before it is written comes next.

## Report

- The ideas are asked for with what is left hanging as the scene ends (`threads.ts`): questions the reader waits on, things set up and not used, open questions and live wants, the newest four of each. At least two ideas are told to ignore them. The writer never sees that list.
- A scene with a name and no text is now written from its name by Generate next anywhere, not only from here.
- Who a scene's title and synopsis name comes with the request while the scene has no text. Names in a task (Write & revise, beats) bring nobody in, as before.
- The story agent still sees every want, ended or not, because planning may need them.
- The first AI text on a blank page now starts the page. It used to land under an empty line.
- A stored request can now hold `window.earlier` and `mention.within`. Both are optional, so older requests read as before, and an older build reads a newer request without them.
- `bun run shots` reported a control as covered when its middle was within half a pixel of the page's edge. It now looks at whole pixels, as the browser does.
- Checked: `bun run check` (every test), the seven Chrome checks, and 129 shots, two of them new for the end of a scene, at 1440x900 and at 390x844. The end of a scene was also looked at by hand at 2560px.
- Not tried with a real model: the prompts are only tested against stubs and the demo's canned one.
- Review is by Opus 5.6, as Sumeet asked for this work.

### Responses

- 1-duzn.1: fixed in 124a8b1299776d486f4bb060755d06b12f09122d
- 1-duzn.2: fixed in 124a8b1299776d486f4bb060755d06b12f09122d

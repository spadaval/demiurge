---
schema: atelier.item
schema_version: 3
id: worldcrafter-qjr7
title: Tell the co-author the scene numbers the writer sees, so that "change 4.2" finds the right scene
status: open
mission: null
labels: []
priority: high
blocked_by: []
implementers: []
ready: null
trivial: null
caused_by: null
created_at: 2026-12-25T09:58:02.663Z
---

## Goal

A writer can name a scene or chapter to the co-author by the number on its page, and reads the same number in its answers.

Today the app calls a scene "4.2" (the second scene of the fourth chapter) and the co-author is told "Scene 6", its place in telling order. Nothing it reads holds the writer's number, so "make 4.2 shorter" leaves it to work out which scene is meant, and it can answer about "scene 6", which the writer sees nowhere. The two numbers part from the second scene of the second chapter on.

Found by the second design review of worldcrafter-f31n on 2026-12-25. `app/src/story/scene-numbers.ts` holds the writer's numbers and says on purpose that agents are told telling order, "which is what their tools take". That reason has to be checked again: the six tools of worldcrafter-ref9 name records by ref.

## Ready for review

- [ ] Wherever the co-author reads a scene or chapter with a number (what is sent with a message, the list of scenes, search, a scene it opens, the message's subject), the number is the one on the writer's page.
- [ ] Nothing it reads or sends uses the other number under the same word. If a tool still takes a place in telling order, its name and its words can't be confused with a scene's number.
- [ ] A test with two books, several chapters and a scene in no chapter gets the right scene for each number the writer could type, and says which book when a number is in both.
- [ ] Numbers are read fresh each turn: after a scene moves, the next turn has the new ones.
- [ ] `docs/rebuild/story-agent.md` and the comment in `scene-numbers.ts` say what is true.
- [ ] `cd app && bun run check`, `bun run build`, `bun run check:co-author` and `bun run check:script` pass.

## Scope

In: what the co-author is told and what its tools take and say. Out: how the app numbers scenes.

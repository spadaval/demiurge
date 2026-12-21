---
schema: atelier.item
schema_version: 3
id: worldcrafter-t4nh
title: Prompt slip says "Not a scene" and shows no world cards for a scene made with New scene
status: done
mission: null
labels:
- generate
- context
priority: medium
blocked_by: []
implementers: []
ready: null
trivial: null
caused_by: null
created_at: 2026-12-06T20:44:20.540230543Z
---

## Goal

In a real (non-demo) world, the Prompt slip on a scene made with New scene says "Budget: … Not a scene: facts as at the start of the story." and "No world cards." `gatherWorldContext` (`app/src/context/gather.ts`) takes the document's story position from the older timeline store (`timeline.sceneContext`), which a scene in the unified story bible never enters, so every scene the writer makes is treated as no scene. The story-bible part of the same slip does know the scene ("Story bible for scene:…"), so the slip contradicts itself. The world cards still come from the older `world/` entries, which a real world no longer fills either (the World Wiki writes the story bible). Seen by `worldcrafter-c3b8` at every width.

## Done when

- [ ] For a scene in the story bible, the slip's position line says the facts are as of this scene, and the request is built from that position.
- [ ] Either the world cards come from the bible's articles and facts, or the slip stops offering the empty "No world cards." line for a world that has none; the item says which.
- [ ] A test builds a request for a scene made with New scene in a fresh world and checks the position the context builder gets.

## Scope

In: `app/src/context/`, `app/src/generate/context-viewer.tsx` and tests. Out: changing what the story-bible section holds (`worldcrafter-aq1r`).

## Report

Covered by worldcrafter-w7r1 at 6c6a7f0. app/src/context/unified-context.test.tsx builds a request for a new scene, verifies its bible scene position, Wiki cards and facts, and checks that an empty world omits the empty card list. Rechecked in local Chromium on 8c324a9 at 320, 860 and 1400 pixels. Prompt showed Facts as of this scene at every width.

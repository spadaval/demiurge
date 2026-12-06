---
schema: atelier.review
schema_version: 3
round: 1
commit: a6ba875424eaff8faa2b5bcccf42e92ca7fb0d42
reviewers:
- thread:delegated-task:command%3Amcp%3Ac7cc2600-74af-46da-9387-8b03f8621fc9%3Adelegate-task%3A8e78f7b4-7480-486c-aa7c-aaefdf134a63
model: gpt-6.1-sol
verdict: changes
created_at: 2026-12-06T17:27:29.500783343Z
---

## Summary

Complexity: medium. This joins the existing story queue, bible subscriptions, workspace commands and layer preferences across several owners, without adding a subsystem.

Value: high. Creating linked scenes and showing the bible's reading order are necessary for the mission's real-world workflow.

Risk of merging: medium. The change writes persistent scenes and documents and changes existing layer preferences; failures are visible and the document/scene batch limits partial-write risk.

Reviewed `git diff master...a6ba875424eaff8faa2b5bcccf42e92ca7fb0d42`, the storage batch implementations, bible write notifications, scene commands, workspace rename path and consumers of scene names. The migration is worth its scope. The report's explanation of `main.tsx` holds: `Sheet` already reads live bible apparatus independently of `layerSource`, and the real-world app test exercises that path.

The 47 focused tests pass. Running the full `bun test` separately passes all 1,803 tests, and `bun run lint` passes. However, the report's claim that `bun run check` passes does not hold at the reviewed commit: TypeScript rejects `seedDemoWorld("w", {})` at `app/src/app/manuscript.app.test.tsx:231` because the required `allLayers` option is absent. `bun run build` stops on the same error. This is already reported by the required check, rather than a separate review finding. It must be corrected before the merge check can pass.

Bundled the current application with `bun x vite build` to independently exercise the measurement despite that test-file type error. Two simultaneous `bun run measure:layers` processes both passed: nine toggles each, maximum click-to-paint times of 32.2 ms and 31.7 ms, and 0 px prose movement in both. This also exercises the separate profiles and debugging ports. I did not manually drive the app in a browser or exercise production IndexedDB quota exhaustion; the app tests use memory storage, and the adapter implementations provide the atomic batch contract.

## Finding 1: Important: Naming a new scene leaves its bible title as Untitled

Recommendation: fix now

`app/src/story/store.ts:521` copies the newly created document's initial `Untitled` title into the scene once. The normal title field then calls `workspace.commands.renameDocument` (`app/src/app/pages.tsx:113`), which saves only the document (`app/src/workspace/workspace.ts:324`). Nothing updates the linked scene. The rail reads the document title (`app/src/app/rail.tsx:231`), while the inspector, references and agent context read `Scene.title`, so the new real-world creation path gives one scene conflicting names as soon as the writer names it.

Reproduced against the actual services with empty memory storage: call `services.manuscript.createScene()`, rename its returned document ID to `The storm` with `workspace.commands.renameDocument`, refresh the bible, then reload both records. The document title is `The storm`, the linked scene title is still `Untitled`, and `refLabel(story, { kind: "scene", id })` is `Untitled`. Refreshing or reopening does not reconcile the persisted values. Creating and naming several scenes therefore leaves the bible and agent referring to every one as `Untitled` despite distinct names in the manuscript.

Make the normal scene-naming path keep the linked scene's name consistent with the manuscript's name, and protect it with a regression that creates a real-world scene, renames it through the existing workspace/title-field path, and verifies the reloaded scene plus its inspector/agent label. Keep loose-document renames working. If bible commands can rename a linked scene independently, define and cover how that edit agrees with the manuscript title as well.

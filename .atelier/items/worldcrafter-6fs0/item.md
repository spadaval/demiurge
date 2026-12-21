---
schema: atelier.item
schema_version: 3
id: worldcrafter-6fs0
title: Discuss an article or chapter using the active writing
status: changes_requested
mission: worldcrafter-ygt7
labels: []
priority: medium
blocked_by:
- worldcrafter-598n
implementers:
- thread:delegated-task:command%3Amcp%3Aa66da4ac-5efc-41f2-8965-615d9a24907b%3Adelegate-task%3A6348fbf5-c09e-4afb-abc5-039e7fdf56db
- mcp:8a68f758-f2c4-4115-a4b8-de1ef162f891
ready: null
trivial: null
caused_by: null
created_at: 2026-12-21T03:23:42.796Z
---

## Goal

Discuss the current writing without copying it into a question. Include linked article prose and allow a chapter as the subject.

## Done when

- [x] Test scope records, saved links, validation and captured requests with simulated models. Cover active chapters with repeated names, planned scenes, unassigned material, article aliases, missing or removed owners and stale passage quotes.
- [x] Exclude Scratchpad text and keep topic text out of profile defaults. Keep old scope readers, session prompts, tabs, JSON and Git history working.
- [x] Exercise anchored launch, focus, preview, unsaved text, narrow widths and read-only access. Update PRODUCT.md, DESIGN.md and docs/rebuild/talk-pages.md.
- [x] Introduce the version boundary in decisions.md. Cover mixed v1 and v2 logs, conditional v6 export, older JSON, mixed Git v3 through v6 including v5 Trash, downgraded manifests, sync validation and v8 writer protection before IndexedDB v9.
- [x] Run `bun run check` in app.

## Scope

Context, scope, entry points and links. Leave explicit Scratchpad discussions to worldcrafter-tcct and navigation consolidation to worldcrafter-owhi.


## Report

Article discussions now include full active linked prose for people, organisations, objects and entities, resolving folded aliases. Chapter discussions use durable IDs and include their planning fields and active planned and written scenes in saved telling order. Other chapters, unassigned prose, Trash and Scratchpad text do not enter that packet. Missing or invalid prose is identified explicitly. Chapter Talk uses the existing subject composer, pane rules, scope links and saved tabs; duplicate names and escaped IDs stay distinct.

Preview and fresh sends flush current editor prose and first article writing before assembly. A failed prose save keeps the question and sends no stale text. Unedited preview context refreshes on Send; authored context edits stay intact. A packet for another subject is refused before committing the question. The first-question title, inline rename, retry identity, earlier prompts and ordinary discussion tool policy remain unchanged.

Chapter topics and sessions use v2 while existing scopes, steps and messages keep v1. World JSON writes v6 for v2 logs, otherwise retaining conditional v3/v4/v5 exports. Git accepts v3–v6 explicitly, including v5 Trash, and rejects lower manifests hiding v2 records. Device and Worker validation reject bad scope/version combinations. IndexedDB v9 changes no stores; the existing writer lease and inspect-in-place reader path protect v8 writers before upgrade. PRODUCT.md, DESIGN.md, talk-pages.md and mission decisions describe the boundary.

Validation: simulated model requests and persistence on memory and IndexedDB cover all four article families, aliases, missing/removed subjects, stale passages, planned scenes, repeated chapter names, telling order, unassigned prose, Scratchpad exclusion, profile prompt isolation and mixed v1/v2 logs. Git tests create a linked v3/v4/v5/v6 history and replace the v6 manifest with v3–v5. The synthetic downgraded topic and session cases now fail JSON validation before import. Startup tests retain the v8 writer connection during a reader attempt, preserve its records through v9 upgrade, and observe VersionError for a subsequent v8 open. Happy-dom app tests cover anchored launch, composer focus, request preview, scope links at simulated 320/860/1400px widths, readers, unsaved prose and failed saves. Existing compatibility and discussion retry/rename suites remain in the full check.

Checks: `NODE_OPTIONS=--max-old-space-size=4096 bun run check` passed TypeScript, Biome and 3,087 tests across 142 files. `git diff --cached --check` passed. Existing React act warnings in the inspector/generation suites remain; they also appeared in the earlier full run. No test failed.

Limits: these are local tests with simulated providers, happy-dom and fake IndexedDB. They do not establish Chromium layout, physical-phone behavior, live models or cross-device sync. The lead owns Chromium trials, independent review and merge. Every syncing device needs an updated app for v2 scopes. No dev server, watch, build, deployment, live service, delegation, review, merge or push was run. Explicit Scratchpad discussion and navigation consolidation remain their later items.


Reviewer task: Read AGENTS.md, this item and Report, mission worldcrafter-ygt7 and decisions sections 2 and 4, PRODUCT.md, DESIGN.md and talk-pages.md. Run `atelier status`, then `atelier review worldcrafter-6fs0`. Independently inspect the item branch against master. Verify full prose for all four article families and aliases, chapter IDs/order/planned scenes/unassigned material, current unsaved prose and failed saves, Scratchpad/Trash exclusion, missing subjects/stale passages, scope and profile-prompt safety, first-question/rename/retry behavior, mixed v1/v2 logs, conditional World v6, JSON v1–v6, Git v3–v6 retaining v5 Trash, downgraded wrappers/manifests, both sync validators and v8 writer protection through v9. Check the tests against those claims and rerun `NODE_OPTIONS=--max-old-space-size=4096 bun run check` in app. Write the independent findings and run `atelier verdict`. Do not implement, delegate, merge, push, start a dev server/watch/build or use live providers/services. The lead handles Chromium trials separately.

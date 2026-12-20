---
schema: atelier.item
schema_version: 3
id: worldcrafter-5cci
title: Make World home useful before the first scene and after the hundredth
status: building
mission: worldcrafter-ncx2
labels: []
priority: medium
blocked_by: []
implementers:
- thread:delegated-task:command%3Amcp%3A38ab21ea-325e-404d-93cf-3df792442ee4%3Adelegate-task%3A695d7d9c-5c15-4e82-a33f-e9c3318f2099
ready: null
trivial: null
caused_by: null
created_at: 2026-12-20T11:49:14.098Z
---

## Goal

The first page a writer sees should explain this world, offer a way back to the last scene and keep useful notes close. Reuse the existing Home sheet and Overview address.

## Done when

- [ ] Open an empty world, the demo and a populated world from the root and /overview. Cover restored panes, preview promotion on edit, Back and the old /world inspector routes. Use World home or the local name for the visible link and tab, including the empty pane. Keep /overview and its saved key. Check the current link against the focused page.
- [ ] Rename through the world registry. The sheet, switcher, tab title and downloaded JSON filename reflect the new name after either rename path, including before any manual reload. Refusal leaves the old name intact. An older checkout leaves the local name alone. Preserve demo and reader restrictions.
- [ ] Edit, clear and reload summary, premise, genre, style, tense, POV and era notes independently through existing commands. Verify two panes, a held write, a rejected edit, tab replacement and guarded departure to another world or version. Keep failed input visible and recoverable without overwriting newer fields.
- [ ] Retain Continue and existing creation, Talk and settings paths. Link the World Scratchpad, active Wiki entries and recent writing. Handle empty, planned-only and failing reads. Exclude hidden material, loose ownership collisions and Scratchpad text. Check titles and recency after edits.
- [ ] Exercise keyboard and narrow layouts through 860px. Update PRODUCT.md and DESIGN.md and run `bun run check` in app.

## Scope

Establish page edit and focus behavior through this one working path. Keep the existing creation actions until their direct replacements land. Folder rows can link to their own sheets once worldcrafter-3oqu lands.

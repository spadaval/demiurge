---
schema: atelier.item
schema_version: 3
id: worldcrafter-8ry7
title: Choose providers and models together on one Settings page
status: changes_requested
mission: null
labels: []
priority: medium
blocked_by: []
implementers:
- mcp:launch:55aaa6717fc206edae417b86d5f859fc4b246eb93683cf37a8b15979e322e94e
ready: null
trivial: null
caused_by: null
created_at: 2026-12-20T01:12:45.438Z
---

## Goal
Make providers and role choices easy to scan and change in a single Settings flow.

## Ready for review
- [x] Settings has left navigation and a single Models view with saved providers and all three roles. World File and existing deep links still work.
- [x] Add and edit providers in an accessible modal. Remove the availability checklist. Preserve key handling, role overrides, opt-out, deletion and read-only behavior.
- [x] Check narrow panes, keyboard behavior, tests, guidance and documentation.

## Scope
Keep the existing provider catalog and the app’s visual language.

## Report

Settings opens at Models with a left navigation for Models and World File. Narrow panes (720px and below) put both links above the content. Provider rows open the same native dialog as Add provider. Save closes it. Cancel, Close and Escape discard the draft. Changing the server still clears the key.

The first connection starts active for all three roles. Every saved provider is selectable in each role, without an availability checklist. A picker change exposes Save and Discard changes right on that row. Expand it for overrides, guidance, sampling or Talk defaults. Existing role URLs expand the matching row. Off keeps the remembered models, with a disabled flag in the browser catalog. Removing a provider requires switching or turning off its active roles first and clears remembered assignments for that provider only.

I rendered the Settings components with synthetic data in an isolated Chromium fixture. I checked desktop and phone layouts, switched to NanoGPT, saved a dummy key and checked Escape and focus return. The first layout let a general field rule stretch the role selectors and squeeze the labels. After adjusting the selector, the sheet and dialog fit widths from 320px to 1,090px without horizontal overflow. App tests cover multiple panes, guard checks on reload, deep links, switching providers, key clearing, removal, Off and read-only behavior.

From `app/`, `bun run check` passed TypeScript, Biome and 2,160 tests across 113 files.

I reproduced both stale draft paths in round 1. A successful role save now clears that role's drafts, including when switching Off. Switching back before saving restores the draft. A warning explains which edits Save will discard. The checks cover both cases and reloading after saving. The same fix (0036d76) addresses the deferred label finding 1-7s1k.2. Chromium now reads “Writing Unsaved” with a space and drops the status after Save.

### Responses

- 1-7s1k.1: fixed in 0036d762f5c33e41ade03157578993e7ee3f0e36

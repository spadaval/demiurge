---
schema: atelier.item
schema_version: 3
id: worldcrafter-lelf
title: Switch and restore named worlds without losing unsaved edits
status: approved
mission: worldcrafter-o2wm
labels: []
priority: medium
blocked_by:
- worldcrafter-wjxy
implementers:
- thread:delegated-task:command%3Amcp%3A38ab21ea-325e-404d-93cf-3df792442ee4%3Adelegate-task%3A23bd23b3-5f8c-4bb8-84ed-0a340a0fb04e
- mcp:8a68f758-f2c4-4115-a4b8-de1ef162f891
ready: null
trivial: null
caused_by: null
created_at: 2026-12-20T05:03:36.409Z
---

## Goal

Let a writer create, rename and switch worlds by guarded full-page navigation. Make removal reversible, including all versions.

## Done when

- [x] Exercise guard checks before and after flush for generation, bible saves, titles, unsent Talk, article drafts and unsaved prose. Failure leaves the current editor in place.
- [x] Test two tabs, invalid and removed IDs, interrupted creation, failed removal, last-world recovery, restore, blocked storage and read-only roles. Bind checkout tickets, settings, history, import and tabs to their world.
- [x] Cover keyboard and phone access and update the product and design contracts.
- [x] When switching becomes available, replace the in-place import route with guarded creation of a fresh world. Test both empty and populated sources, read-only sources, old ?import links and removed default. Take only the new world’s writer lock for import.

## Scope

Keep sync activation in worldcrafter-zvj0. No permanent deletion.

## Report

Writers can create, name and switch worlds without leaving unfinished work
behind. Removal keeps the original world database and every version available
for restore. JSON import always creates a separate world.

### Changes

- Added a Night Edition world switcher beneath the sidebar wordmark. Active
  worlds have open, rename and reversible remove actions. The current world
  is marked. Labelled name forms, native modal focus containment, Escape,
  returned focus and 44px phone targets support keyboard and narrow screens.
  Lists wrap at small widths and creation controls stack below 440px.
- Startup failures and a launch without an active selection show a shared
  create/restore/recovery chooser. Invalid or removed links never silently
  open another writable world. Removed default stays removed. Missing active
  storage cannot be recreated by selection or restore.
- Registry removal and restore preserve immutable IDs, display names, all
  records, Git objects, snapshots, settings and tabs. Interrupted intents
  record whether they were empty creation or import. Recovery never silently
  repeats a file. Temporary writer leases wait for release before reporting
  completion, preventing a following operation from competing with a lock
  that is still being released.
- World departure shares the app update controller's live guards. It checks
  before and after flushing prose and tracked article drafts. Generation,
  bible saves, unfinished titles, unsent Talk, edited requests, other editor
  drafts and failed saves keep the editor mounted. The source workspace is
  inert while saving and until successful navigation.
- The isolated import page opens no source database and takes only the fresh
  destination's writer lock. Validation precedes allocation. Empty,
  populated and read-only sources all produce fresh worlds. Old import
  links and removed default do not select an import destination. The return
  address preserves the source route, while destination navigation clears
  source document, checkout and import parameters. Removed the app's obsolete
  in-place import helper; the storage adapter still enforces an empty
  destination atomically as collision defense.
- Updated PRODUCT.md, DESIGN.md and the world-registry contract. No Story,
  world-file or database schema version changed. Inventory preview remains
  with worldcrafter-ebkm. No purge or sync activation was added.

### Validation

`bun run check` passed TypeScript, Biome and all 2,221 tests in 119 files.
Targeted lifecycle and chooser tests also passed after the final accessible
name and error-copy edits. `atelier check` and `git diff --check` passed.

Tests exercise competing tabs with explicit lock ownership, independent
concurrent imports, empty and populated source isolation, read-only roles,
invalid files before allocation, unavailable storage, failed removal,
interrupted creation/import, missing storage, last-world recovery, restore
with unchanged Git objects and revision state, keyboard focus, labelled
creation forms, cancellation, and refusal to navigate with unfinished work.
Guard tests cover blockers both before and after flushing, and a failed new
article save keeps its text until a successful save. Existing world-bound
checkout, provider, Main/draft tab and compatibility tests remain passing.

### Limits and next review

The browser registry and each world database cannot commit together. An
interrupted import's recovery opens only committed contents, possibly empty;
the chooser explains this and never repeats or merges the file. A missing
import destination stays an error. Lifecycle writes require Web Locks;
ordinary unguarded editing retains its existing warning and behavior.

Keyboard behavior was tested with happy-dom, storage with fake-indexeddb,
and phone rules were reviewed at the 860px and 440px breakpoints. A real
browser's visual layout, focus containment and two-tab behavior still need
independent judgment, especially at phone widths from 320px through 860px.
No dev server, watch command, heavy build, deployment, push or delegation ran.
Independent review and landing remain with the mission lead.

Next reviewer: run `atelier review worldcrafter-lelf`; examine source-world
isolation during import, interrupted intents and lock release, both guard
passes, removed-default startup, stale checkout links, and narrow-screen
access. Do not land until that independent review is complete.

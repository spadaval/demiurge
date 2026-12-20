---
schema: atelier.item
schema_version: 3
id: worldcrafter-ebkm
title: Preview imports and open a backup in a separate world
status: changes_requested
mission: worldcrafter-o2wm
labels: []
priority: medium
blocked_by:
- worldcrafter-lelf
implementers:
- thread:delegated-task:command%3Amcp%3A38ab21ea-325e-404d-93cf-3df792442ee4%3Adelegate-task%3A76d12511-35d8-49f1-aae8-fefc683c392a
- mcp:8a68f758-f2c4-4115-a4b8-de1ef162f891
ready: null
trivial: null
caused_by: null
created_at: 2026-12-20T05:03:36.939Z
---

## Goal

Show the validated file inventory and the new world name before creating a separate world. Make clear the current world stays untouched.

## Done when

- [x] Test invalid files, interruption, concurrent writes, failed import and recovery. Check that repeated imports allocate distinct IDs. Refuse any existing target, even an empty world. Cancellation leaves no new world. Never overwrite an existing story or attach the source history to a copy.
- [x] Explain JSON history limits in Settings and verify the isolated import boot path.
- [x] Check keyboard use and narrow widths through 860px. Update PRODUCT.md and DESIGN.md.

## Scope

No in-place import, merge, replacement or automatic removal (worldcrafter-58ir). Preserve the guarded import path from worldcrafter-lelf.

## Report

Choosing a JSON backup now shows its validated inventory and an editable new
world name before anything is created. Only Create separate world imports the
copy. Preview and cancellation leave existing worlds and registry entries alone.

### Changes

- The isolated page validates with the existing world-file parser and shows
  record counts for all ten collections, including document snapshots and
  legacy records. The file name supplies an editable suggestion. Creation
  passes the exact reviewed text and trimmed name through the existing guarded
  world-management path, which validates again before allocation.
- Replacement files clear the old preview. Cancel and Escape invalidate a
  pending file read. Creation prevents duplicate submissions and cancellation
  immediately, including before React paints the disabled controls. A failed
  creation keeps the file and name and explains where to find recovery.
- The name receives focus after validation; errors receive focus on failure.
  Enter submits the name form. The inventory uses the existing Night Edition
  styles, two columns above 440px and one column at 440px and below. Controls
  retain 44px targets and long file names wrap.
- Settings and the import page explain that JSON includes document snapshots
  but excludes Git checkpoints, branches and provider connections. The copy
  starts its own Git history. PRODUCT.md, DESIGN.md and the world-registry
  contract describe the delivered behavior.
- World departure guards, strict new-storage tokens, destination writer leases,
  registry allocation and interrupted-import recovery are unchanged. There is
  no in-place import, including into an empty world, and no schema change.

### Validation

`bun run check` passed TypeScript, Biome and 2,239 tests across 120 files.
Targeted import, lifecycle, Settings and startup tests passed. The added startup
tests run the actual main.tsx entry in fresh processes with synthetic storage:
old import links, a removed default and a missing source open only the registry.
Preview and cancellation leave every registry row and last selection unchanged,
create no world database and acquire no writer lock.

Tests also cover unreadable and invalid replacement files, empty and older
files, whitespace names, late reads after cancellation, explicit confirmation,
duplicate submissions, failed creation and restore, and recovery without file
replay. Repeated imports allocate distinct identities with independent Git refs
and objects while preserving document snapshots. A source tab keeps its writer
lease and can save during import without losing its edit or history. Existing
tests continue to refuse colliding empty databases and preserve source isolation
for empty, populated and read-only worlds.

The actual import component, production CSS and bundled fonts were exercised in
the shared browser with synthetic data and a stub creation service. At 320, 375,
440, 441, 600 and 860px, including a 160-character unbroken file name and name,
the page had no horizontal overflow and all fields and buttons were at least
44px high. Tab moved from the name through Create, Choose another file and
Cancel. Escape cancelled without a creation call; Enter created exactly one
copy using the trimmed name. The browser tab was closed afterward.

### Limits and review

Inventory validates record structure and keys, not the story model or content
trees; their owners still validate them when opened. Import retains the existing
two-database recovery boundary: an interrupted copy may recover only committed,
possibly empty contents, and never repeats its file automatically. Browser
layout checks used a stub creation service; persistent storage, locking and
recovery were exercised with fake IndexedDB in the automated suite. Physical
phones, deployed service workers and live cross-device sync were not exercised.
Visual judgment remains with the owner.

### Changes after round one

The mission lead took over to fix both findings from review 1-m93h after
reproducing them in Chromium. Disabling the picker while reading moved
focus to the body. The document now handles Escape while the import page
is mounted. It ignores events during composition, events another control
handled and requests to cancel after creation starts.

With navigation held open, clicking again as soon as the submit button
became available created two copies. Import now keeps the preview locked
after a successful write until the browser changes pages. A failed write
still lets the writer retry. The same test on the recovery page created two
blank worlds. The chooser now clears the submitted name on success so the
same click cannot be repeated while the new world opens.

The lead exercised the app entry point in headless Chromium with intercepted
requests, native IndexedDB and Web Locks, and synthetic files. All ten counts
matched the Lighthouse backups at versions 1, 2 and 3. The preview fit at
320, 375, 440, 441, 768 and 860px. Preview opened only the registry and
requested no writer lock. Escape on initial load, after blur and during a
pending read returned to World File settings with unchanged registry rows
and selection. Synthetic composition and previously handled Escape events
left the preview open. Delayed navigation produced one new ID each for
import and blank creation. The 21 focused chooser and import tests passed.

After the fixes, `bun run check` passed TypeScript, Biome and all 2,242
tests across 120 files. A fresh reviewer should run `atelier review
worldcrafter-ebkm` before landing.

### Responses

- 1-m93h.1: fixed in 9d761b9554ce45ca54f4691f1e81dfd3241c1574

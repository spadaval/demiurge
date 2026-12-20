---
schema: atelier.review
schema_version: 3
round: 2
commit: 22a562056b05f77e0298be8ec77a0696117e6a8f
reviewers:
- thread:delegated-task:command%3Amcp%3A38ab21ea-325e-404d-93cf-3df792442ee4%3Adelegate-task%3Aa2f3f8cd-2cfa-44da-a007-d127c26cf006
model: null
verdict: approve
created_at: 2026-12-20T06:48:17.371Z
---

## Summary

Reviewed `master...22a562056b05f77e0298be8ec77a0696117e6a8f` (including the round-2 fixes in `9d761b9554ce45ca54f4691f1e81dfd3241c1574`) against the Goal, Scope, all three Done when lines of `worldcrafter-ebkm`, and round-1 review `1-m93h`:

- Read every changed source, style, test, and documentation file across the full diff (`app/src/app/import-mode.tsx`, `app/src/app/world-chooser.tsx`, `app/src/app/settings.tsx`, `app/src/app/worlds.css`, `app/src/app/import-boot.test.ts`, `app/src/app/import-mode.test.tsx`, `app/src/app/settings.app.test.tsx`, `app/src/app/world-chooser.test.tsx`, `app/src/app/world-management.test.ts`, `PRODUCT.md`, `DESIGN.md`, and `docs/rebuild/world-registry.md`), plus surrounding startup, world-management, parser, writer-lock, and update-guard code (`app/src/app/main.tsx`, `app/src/app/world-management.ts`, `app/src/app/world-file.ts`, `app/src/storage/world-file.ts`, `app/src/storage/world-registry.ts`, `app/src/workspace/writer-lock.ts`, and `app/src/app/app-update.ts`).
- Verified the round-2 fix for `1-m93h.1` in `app/src/app/import-mode.tsx`: `Escape` is now handled via a `document`-level `keydown` listener cleaned up on unmount, checks `event.isComposing` and `event.defaultPrevented`, and delegates to `cancel()`, which guards synchronously against `running.current === "importing" || running.current === "leaving"` and transitions into `"leaving"` so late file reads (`isCurrent()`) are ignored and repeated `Escape` presses are no-ops.
- Verified the post-success navigation lock (addressing deferred `1-m93h.2` and the recovery chooser): `createWorld` holds `running.current = "leaving"` and `activity = "leaving"` after `worlds.import` succeeds while resetting on error so retry works, and `WorldChooser` clears the new-world name on `if (leave)` so `Create world` stays disabled during delayed navigation on the unguarded recovery page while preserving the typed name on failure.
- Verified that preview and cancellation leave existing worlds, registry rows, last selection, databases, and writer locks untouched; repeated imports allocate distinct IDs with independent Git history while preserving snapshots and concurrent source edits; existing empty or populated targets cannot be overwritten; and Settings, `PRODUCT.md`, `DESIGN.md`, and `docs/rebuild/world-registry.md` accurately match the implementation with no leaked private paths.
- Ran `cd app && bun run check` (`tsc --noEmit`, `biome check` across 342 files, and all 2,242 tests across 120 files passed), `atelier check` (clean), and `git diff --check master...22a562056b05f77e0298be8ec77a0696117e6a8f` (clean).
- Could not run a live browser to inspect rendered layout or native browser IndexedDB/Web Locks directly; layout, focus, and navigation behavior were verified from the source, CSS, and automated tests (`happy-dom`, `fake-indexeddb`, and fresh-process `main.tsx` boot tests).

## Finding 1: Important: Escape does not cancel when focus is on `document.body` (initial load, pending file read, or blurred page)
Recommendation: fix now
Was: 1-m93h.1
Response: fixed in 9d761b9554ce45ca54f4691f1e81dfd3241c1574
Now: fixed

Verified in `app/src/app/import-mode.tsx:71-90` and `app/src/app/import-mode.test.tsx:115-158,342-410`: `ImportPage` registers a `document` `keydown` listener in `useEffect` (with unmount cleanup), ignores `event.isComposing` and `event.defaultPrevented`, and calls `cancel()` which checks `running.current` synchronously before entering `"leaving"`. Tests cover `Escape` on `document.body` on initial load, during a pending file read, during IME composition / already-handled events, after unmount, and synchronously after submit and post-success navigation.

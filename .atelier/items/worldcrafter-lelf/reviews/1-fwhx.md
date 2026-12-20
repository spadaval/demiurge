---
schema: atelier.review
schema_version: 3
round: 1
commit: 66107c6861858891a9ed1c5cf18dcda5e2a644bf
reviewers:
- thread:delegated-task:command%3Amcp%3A38ab21ea-325e-404d-93cf-3df792442ee4%3Adelegate-task%3A5776600c-e5b6-4867-9cba-e1011d387d02
model: null
verdict: approve
created_at: 2026-12-20T06:03:01.715Z
---

## Summary

Reviewed `master...66107c6861858891a9ed1c5cf18dcda5e2a644bf` against the Goal, Scope, and all four Done when items of `worldcrafter-lelf`:

- Read every changed source, style, test, and documentation file across all 24 touched files (`world-registry.ts`, `writer-lock.ts`, `world-management.ts`, `world-chooser.tsx`, `worlds.css`, `import-mode.tsx`, `main.tsx`, `app-update.ts`, `services.ts`, `hooks.tsx`, `shell.tsx`, `rail.tsx`, `settings.tsx`, `world-file.ts`, `PRODUCT.md`, `DESIGN.md`, `docs/rebuild/world-registry.md`, and all six test files).
- Inspected surrounding code governing startup, storage, routing, checkout handoffs, and reload guards (`world-startup.ts`, `indexeddb.ts`, `history-session.ts`, `history-dialog.tsx`, `router.tsx`, `article-drafts.ts`, `environment.ts`, `styles.css`, all `useReloadGuard` registrations, and all `localStorage`/`sessionStorage`/`worldId` key usages).
- Verified source-world isolation during `?import` (no source database opened, no source writer lock taken, file parsed before allocation, empty/populated/read-only/removed-default/old-`?import` paths all create a fresh world and clear source route/checkout/import parameters via `worldUrl`).
- Verified reversible removal and restore keep immutable IDs, display names, records, Git objects, revision catalog state, settings, and tabs, with no permanent deletion and no sync activation.
- Verified both guard passes in `appUpdate.leave` (before and after flushing prose and tracked article drafts) keep the editor mounted on refusal and set `.workspace` `inert` while saving and until navigation.
- Ran `cd app && bun run check` (`tsc --noEmit`, `biome check` over 341 files, and all 2,221 tests across 119 files passed), `atelier check`, `git diff --check`, and a scan confirming no private paths or thread links in public docs.
- Could not run a live browser to test native IndexedDB, Web Locks across real tabs, native `<dialog>` top-layer focus containment, or rendered touch layout at 320px–860px; verification relied on `fake-indexeddb`, `happy-dom`, and source/CSS inspection.

- **Complexity:** high — introduces a multi-world lifecycle manager (`initializing`/`active`/`removed`, `creation`, `removedFrom`), releasable Web Lock leases, shared departure guards, isolated fresh-world import, and a new modal/recovery UI across 24 files.
- **Value:** high — directly delivers the mission outcome: offline multi-world creation, renaming, guarded switching, reversible removal/restore with full version history, and fresh-world JSON import without losing unsaved writing.
- **Risk of merging it:** medium — touches startup resolution, full-page navigation, writer-lock leases, and JSON import for all users, but failures surface visibly, no Story/world-file/DB schema changes, and no data is deleted.

The value clearly justifies the complexity and risk, and all Done when criteria hold. No blocking issues were found; five small polish and edge-case improvements are recorded below as `Useful` (`defer`).

## Finding 1: Useful: Modal Close and registry-failure Try again buttons miss the 44px phone target height

Recommendation: defer
Dropped by mcp:8a68f758-f2c4-4115-a4b8-de1ef162f891: Already fixed in b8e5876 and verified by review 2-be1h before merge 8dcc7fc. Close and Try again now use 44px controls and the same focus styling.

`DESIGN.md` states that all world-management actions have visible focus and phone targets at least 44px high. In `app/src/app/worlds.css:184-188`, `min-height: 44px` is scoped to `.world-chooser .button, .world-actions .button`, which misses two buttons outside those containers:

1. The modal's `Close worlds` button (`app/src/app/world-chooser.tsx:86-96`), which lives inside `.world-dialog header` and inherits `.button`'s default ~36px height (and falls back to the 1px `--ink-2` global `:focus-visible` outline rather than the 2px `--accent` ring in `worlds.css:151-155`).
2. The `Try again` button on the registry-failure landing screen (`app/src/app/main.tsx:79-85`), which sits directly inside `.world-landing-inner`.

Widening those selectors in `worlds.css` to `.world-dialog .button, .world-landing .button` (and matching `:focus-visible`) aligns every action with `DESIGN.md`.

## Finding 2: Useful: Narrow-screen Escape inside the world modal also closes the sidebar drawer

Recommendation: defer
Dropped by mcp:8a68f758-f2c4-4115-a4b8-de1ef162f891: Already fixed in b8e5876 and verified by review 2-be1h before merge 8dcc7fc. Escape leaves the phone drawer open and returns focus to the switcher.

On viewports `<= 860px`, opening the world switcher from the sidebar drawer leaves `railOpen` true in `app/src/app/shell.tsx:139-151`, so `Shell`'s `document` `keydown` listener remains active. Pressing Escape from any non-form control inside `<WorldDialog>` fires that listener (`!e.defaultPrevented && !e.target.closest("form")`) and sets `railOpen` to `false` at the same time `<dialog>`'s `cancel` event closes the modal and returns focus to `.world-switch`. Because `.rail` transitions to `visibility: hidden` when `data-rail-open` clears (`app/src/app/styles.css:4529-4538`), both the modal and drawer collapse together and focus lands in a hidden drawer. Checking `e.target.closest("form, dialog")` in `shell.tsx:145` prevents Escape in a modal dialog from dismissing the underlying drawer.

## Finding 3: Useful: Import JSON… in WorldChooser bypasses busy state and notice clearing during departure flush

Recommendation: defer
Dropped by mcp:8a68f758-f2c4-4115-a4b8-de1ef162f891: Already fixed in b8e5876 and verified by review 2-be1h before merge 8dcc7fc. Import shares the busy state and departure guards. Keep world returns focus to Remove.

In `app/src/app/world-chooser.tsx:400-417`, clicking `Import JSON…` calls `guard.leave(go)` directly instead of going through the busy/running lifecycle used by `run()`. While `guard.leave` is flushing prose and article drafts, `busy` stays `false` (`aria-busy="false"`), leaving other chooser actions clickable, and an earlier `notice` (such as `"World saved."`) is not cleared when import entry is blocked by a guard. Routing `Import JSON…` through the same busy/notice-clearing state—and disabling `WorldDialog`'s close button / `onCancel` while a departure flush is in flight—keeps the modal consistent with the `inert` workspace behind it. (Similarly, clicking `Keep world` at `world-chooser.tsx:365` drops focus instead of returning it to the row's `Remove` button the way rename's `Cancel` does.)

## Finding 4: Useful: Interrupted-import rows with missing storage cannot be removed in the UI, and missing Web Locks allocates before refusing

Recommendation: defer
Dropped by mcp:8a68f758-f2c4-4115-a4b8-de1ef162f891: Already fixed in b8e5876 and verified by review 2-be1h before merge 8dcc7fc. Missing Web Locks leave no intent. Interrupted worlds can be removed and restored.

Two small recovery rough edges interact when an import fails before IndexedDB creates its database:

1. In `app/src/app/world-management.ts:105-123`, `allocate()` calls `registry.allocate(...)` before `initialize()` checks `options.locks`. In an environment without Web Locks (`navigator.locks === undefined`), each attempt to create or import persists a new `initializing` row before refusing with `"This browser could not lock the world..."`.
2. In `app/src/app/world-chooser.tsx:425-462`, `initializing` rows in `Removed & unfinished` render only a `Recover` button—not `Remove`—even though `world-registry.ts` supports removing `initializing` rows (`removedFrom: "initializing"`). Because recovering an interrupted import intentionally uses `create: false`, an import that failed before DB creation remains in `Removed & unfinished` with a `Recover` button that always errors and no UI action to hide it.

Checking Web Locks availability before `registry.allocate` (and adjusting the missing-locks test in `world-management.test.ts:250` to simulate a pre-DB failure via a failing `open`) plus offering `Remove` on `initializing` rows would avoid permanently unrecoverable rows.

## Finding 5: Useful: acquireWriterLease.release() awaits an uncaught locks.request promise

Recommendation: defer
Dropped by mcp:8a68f758-f2c4-4115-a4b8-de1ef162f891: Already fixed in b8e5876 and verified by review 2-be1h before merge 8dcc7fc. Temporary lease release awaits the handled lock request even after a late rejection.

In `app/src/workspace/writer-lock.ts:45-64`, `void request.catch(() => resolve(unlocked("unguarded")))` suppresses an unhandled rejection on `request`, but `release()` awaits the raw `request` promise. If `navigator.locks.request` rejects after granting the lock (for example, if a browser aborts the lock), `await lease.release()` in `finally` blocks (`world-management.ts:72`, `main.tsx:134`) will reject and throw rather than completing cleanup cleanly. Storing `const settled = request.catch(() => { resolve(unlocked("unguarded")); })` and awaiting `settled` in `release()` keeps `release()` non-throwing.

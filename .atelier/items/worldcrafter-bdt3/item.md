---
schema: atelier.item
schema_version: 3
id: worldcrafter-bdt3
title: Rename Versions to Worldlines (Prime default) in UI copy and docs
status: approved
mission: worldcrafter-4jvf
labels: []
priority: high
blocked_by: []
implementers:
- thread:delegated-task:command%3Amcp%3A8892f929-2bcd-48c9-831f-f222283badbb%3Adelegate-task%3Aimpl-worldcrafter-bdt3-r1
- mcp:launch:f1e573ab7c00bb0f19e03b026201b27c2d3f51c1fc4b00e9bf67c03cd74a5bd8
ready: null
trivial: null
caused_by: null
created_at: 2026-12-25T22:38:57.058Z
---

## Goal

Settle the multiverse vocabulary in UI copy and docs before `worldcrafter-swgq` and `worldcrafter-6sjz` build on top of it: display **Worldlines** for world-level branches and **Prime** (sentence case) for the default `main` worldline without mutating stored `WorldVersion.name` records, keep **Named moments** (never "Snapshots"), and reserve **Version** strictly for conflicting accounts of an event (`story.versions`) and prose passage alternatives (`Version 2 of 3`).

## Ready for review

- [x] A single UI helper `displayWorldlineName(version)` renders `"Prime"` when `version.id === MAIN && version.name === "Main"` and leaves stored `WorldVersion.name` untouched (zero storage migration on synced worlds).
- [x] All UI checks that tested `name !== "Main"` (`app/src/app/history-control.tsx:112`, `versions-dialog.tsx:421,1031`, and any siblings) are replaced with `version.id === MAIN` / `displayWorldlineName`, and creating a new worldline named `"Prime"` or `"Main"` is refused while `main` holds the default label (keeping the rule cleanly transferable when `worldcrafter-6sjz` makes the default role movable).
- [x] User-facing UI copy across the sidebar foot, Worldlines dialog, history/restore controls, and notices uses **Worldlines**, **Prime**, and **Named moments**.
- [x] `docs/glossary.md`, `PRODUCT.md`, `DESIGN.md`, `docs/rebuild/history.md`, and `docs/shaping/version-model.md` use **Worldlines**, **Prime**, and **Named moments** consistently, and wording notes are coordinated with `worldcrafter-swgq`, `worldcrafter-6sjz`, and `worldcrafter-9xrl` (not mutating internal IDs `main`, `WorldVersion`, `check:versions`, `worldcrafter-*` IndexedDB names, or `worldcrafter:*` localStorage/lock keys).
- [x] `cd app && bun run check`, `bun run build`, and `bun run check:versions` pass.

## Scope

In: Non-destructive display helper, `id === MAIN` guard cleanup, UI copy & tests, and docs (`docs/glossary.md`, `PRODUCT.md`, `DESIGN.md`, `docs/rebuild/history.md`, `docs/shaping/version-model.md`).
Out: Mutating stored `WorldVersion.name` in IndexedDB/sync, renaming internal IDs (`main`, `WorldVersion`, `check:versions`), moving the Worldlines selector out of its dialog (`worldcrafter-swgq`), making `Prime` a movable role (`worldcrafter-6sjz`), or syncing worldlines (`worldcrafter-9xrl`).

## Report

A writer now sees **Worldlines** and **Prime** everywhere the app said Versions and Main, and "version" is left for accounts of an event and wordings of a passage. No stored world changes.

**What decides the names** (`app/src/storage/versions.ts`)

- `hasDefaultName` is the one test for the default worldline: ID `main`, stored name "Main". `displayWorldlineName` shows that one as Prime. `worldlineName` refuses "Prime" and "Main" for any other worldline while the test holds. worldcrafter-6sjz changes the rule there.
- The refusal is in storage, so it covers renaming as well as creating, in any case ("prime", "MAIN"). The dialog shows the reason and keeps what was typed.
- The sidebar's line goes by `session.active !== MAIN`. The three `?? "Main"` fallbacks are now `openWorldlineName`.

**Also changed, because the rename needed it**

- `app/src/workspace/connection.ts` closed and reopened the database whenever storage refused something, then asked again. It now passes a refusal straight on. Without this the new dialog test fails every time.
- The "⋯" beside a worldline's name wrapped onto a line of its own at 4K and on the Fold, since "Switch to this worldline" is longer. It now shares the name's line at every width, as it did on narrow screens (`versions.css`).
- `merge.test.ts` had one test that takes about 50 s with a 60 s limit, and timed out twice while the machine was busy. It is two tests now, with the same seeds and steps, and `check:fast` deals the file across three runs.
- One dialog test read the text before its Undo had finished. It waits for it now.

**Docs:** the five listed, and `README.md`, `AGENTS.md`, `.impeccable/design.json` and the lines of `sync.md`, `document-work.md` and `data-model-boundaries.md` that name the screen. In `version-model.md`, "version-based" and what other products call their versions stay as they were. worldcrafter-swgq, worldcrafter-6sjz and worldcrafter-9xrl each have a note on the wording in their Scope.

**Checks**

- `bun run check:fast` passes: the type check, lint and every test, which are the three parts of `bun run check`, run side by side. `bun run check` itself was not run as one command. Only `versions.css` changed after that run, and lint passes on it.
- `bun run build` and `bun run check:versions` pass on the final code.
- `bun run shots --only versions,versions-two,versions-moment` passes. I looked at `versions-two` at 4K and on the Fold, and `versions-moment` on the Fold.

**Known limits**

- A worldline that a writer had already named "Prime" keeps that name, so its world lists two. It can be renamed.
- Upgrading a world from the Git days can still store the name "Unnamed version", where Git's list had lost the name. That is a stored name, so it was left.
- A conversation copied by a merge is titled "(from Prime)". One copied earlier as "(from Main)" gets the new title the next time that conversation is copied.

*Lead takeover note:* Mission lead took over after conditional approval (`1-lnvn`) solely to apply the 1-line conditional wording fix in `PRODUCT.md:95` (`8ee64b34`), record `1-lnvn.1`, and merge.

### Responses

- 1-lnvn.1: fixed in 8ee64b3458c1892444d6caa6f586c5c6dc1d6da9

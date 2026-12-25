---
schema: atelier.item
schema_version: 3
id: worldcrafter-6sjz
title: Make Main a name that moves, and drop the overwrite
status: open
mission: worldcrafter-mtnr
labels: []
priority: high
blocked_by:
- worldcrafter-9xrl
implementers: []
ready: null
trivial: null
caused_by: null
created_at: 2026-12-25T01:50:23.574Z
---

## Goal

Making a version Main moves a name and writes nothing to the world. What was Main stays as a version, and moving the name back undoes it. **Use this version as Main** no longer overwrites, and `base` and the count of Main's changes are gone. Decision 2 has the reasons.

## Ready for review

The lead writes this list once worldcrafter-9xrl has landed. It owes the mission's criteria 5 and 9, and the part of criterion 6 about the name reaching another device. From decision 2 it also owes:

- Main shown as a role beside a version's own name, with the first version given another name when the role first leaves it, and the guards on renaming and archiving moved from the ID `main` to whichever version is Main.
- A device that has what was Main open stays on it and says that Main moved. A tab on an older build loses nothing.
- Model settings and API keys unchanged by a move, with where their record lives settled and written into `docs/rebuild/sync.md`.
- A world opened from the server opens on the version that is Main.

## Scope

In: the places `architecture.md` ("Where `main` means Main") lists as following the role, the role itself and how it syncs, where the model settings live, and the dialog's action.

Out: changing the ID `main`, any stored key, upgrade step 13, or how a backup from before the role is read.

Added on 2026-12-25: worldcrafter-qmmy left one known loss that needs the overwrite. A listed text goes off the list when the same words are listed twice, **Use this version as Main** has run more than once, and the two versions settled one copy differently (seed 1600006 of `bun scripts/merge-trial.ts`, mix `dismissals`, 900 steps; the steps are in worldcrafter-qmmy's Report under "Known limits"). When the overwrite goes, the trial's Use as Main step goes with it or becomes the move of the name, and this item shows that seed and a sweep of `dismissals` pass. `withSettledByBoth` in `app/src/undo/agreed.ts` exists only for the overwrite and goes too, if nothing else needs it.

Wording, settled by worldcrafter-bdt3 on 2026-12-25: Main is shown as **Prime**, a version as a **worldline**, and the action is **Use this worldline as Prime**. The first worldline is still stored under the name "Main". `hasDefaultName` in `app/src/storage/versions.ts` is the one test for it. `displayWorldlineName` (what is shown) and `worldlineName` (which refuses "Prime" and "Main" for any other worldline) both go by it, so this item changes the rule there when the role moves. The line at the sidebar's foot goes by `session.active !== MAIN` and has to follow the role too.

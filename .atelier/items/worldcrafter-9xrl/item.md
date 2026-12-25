---
schema: atelier.item
schema_version: 3
id: worldcrafter-9xrl
title: Sync every version of a world
status: open
mission: worldcrafter-mtnr
labels: []
priority: high
blocked_by:
- worldcrafter-giw1
- worldcrafter-qmmy
implementers: []
ready: null
trivial: null
caused_by: null
created_at: 2026-12-23T05:20:06.268Z
---

## Goal

Every version of a world is on every device. A writer can try another ending on the laptop and read it on the phone.

## Done when

- [ ] Versions, with their names, starting moments and archive state, reach every device, and each version's changes and records stay its own.
- [ ] Which version a device is on is that device's choice.
- [ ] Switching versions between two syncs, online and offline, never puts one version's records into another. Tests include unsent changes in both.
- [ ] **Use this version as Main** reaches the other devices, including one with unsent changes to Main.
- [ ] `cd app && bun run check` passes.

## Scope

Moved here from mission worldcrafter-ezlm on 2026-12-25, because what a version is changes in this mission.

The lead of worldcrafter-mtnr completes the list above once worldcrafter-qmmy and worldcrafter-giw1 have landed. What is known now (`architecture.md` of worldcrafter-mtnr, "What already travels"):

- Every version's entries and the state of each `start` already reach the server and other devices. What is missing is a version's name and archive state, `records` rows on the server for each version, and agreed records on each device for each version.
- A merge's bases, and the list of them in a version's details, have to travel too, in a field of their own and not as `starts`.
- `architecture.md` ("Sync of versions") has four things this item settles: one version to a push, what a device opening a world from the server learns before the log arrives, a migration, and an upgrade step for agreed records by version.
- `base` is not synced. worldcrafter-6sjz removes it.
- A `checkout` entry says which version a device has open. A device that receives one doesn't act on it.
- The fourth line above, about **Use this version as Main**, becomes worldcrafter-6sjz's once Main is a name.

Added on 2026-12-25, after worldcrafter-qmmy landed (`architecture.md`, "Where a base is kept"; decision 4, "As built"):

- The list of bases carries `inDoubt` for each base and `startInDoubt` for the version, and the states of bases in doubt travel with the sure ones.
- What another device sends already puts the open version's bases in doubt unless it is all ordinary edits, undone edits and merges (`reachOfReceived`, and one line in `writeSync`). Once every version syncs, that has to hold for every version a pull writes to, open or not, and for undoing another device's change.
- Two devices that put the same base in doubt, or merge the same pair while apart, must end with the same list. Where they can't, the list of the one that syncs second stands and its bases are in doubt.

Wording, settled by worldcrafter-bdt3 on 2026-12-25: a version is shown as a **worldline**, and Main as **Prime**. Stored names didn't change, so what syncs is still "Main", and a device shows it with `displayWorldlineName`. New names are checked against "Prime" and "Main" when a worldline is made or renamed on this device, not when one arrives from another.

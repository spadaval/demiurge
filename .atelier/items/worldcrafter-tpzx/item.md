---
schema: atelier.item
schema_version: 3
id: worldcrafter-tpzx
title: Combine what two devices wrote apart, and list what clashed
status: open
mission: worldcrafter-ezlm
labels: []
priority: high
blocked_by:
- worldcrafter-jy7w
- worldcrafter-cphx
implementers: []
ready: null
trivial: null
caused_by: null
created_at: 2026-12-23T05:20:02.197Z
---

## Goal

Two devices that both changed a world while apart end up with one world that holds the work done on each, and anything that clashed is listed with both texts. This is where writing could be lost, so it is proved before the app uses it.

## Done when

- [ ] Each row of decision 3 in the mission's `decisions.md` holds and has named tests, for paragraphs, titles, story fields, scene order, beats, alternatives, tree nodes and discussions.
- [ ] A block that one device moved, accepted out of an AI segment or deleted while the other edited it is in the document exactly once.
- [ ] The device that syncs second combines, and the result is one entry as `architecture.md` describes. Its unsent entries aren't rewritten. Replaying the server's log gives exactly the server's records.
- [ ] If another device syncs first, combining starts again as `architecture.md` describes: compared with the revision already taken in, with the refused combining entry kept. Nothing is applied twice, and no newer text from the other device is replaced by its own older text. A named test has one device edit the same paragraph before each of the other's two tries, with typing in between. The property test's failures include this.
- [ ] A conflict holds both texts, where it is, and which devices and changes they came from. It reaches every device. Taking the other text or dismissing it ends it on every device. Editing that part again doesn't.
- [ ] Every combined world passes the checks the app makes when it loads one. If no combination does, the sync stops, both devices keep what they had, and the error says what clashed.
- [ ] The property test of mission criteria 1 and 2 passes on memory and IndexedDB storage, with failures injected around each write and each request. Its length and seeds are in the report.
- [ ] A device on a build that doesn't know a kind of record keeps it unchanged and pushes nothing it can't load.
- [ ] `cd app && bun run check` passes.

## Scope

In: combining, the conflict format and its queries, and applying the result to storage. Story trees' own `copy` records for losing edits are replaced by the same conflicts. No world holds any, since sync was never on.

Out: open editors and any screen (worldcrafter-avfl).

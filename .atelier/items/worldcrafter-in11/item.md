---
schema: atelier.item
schema_version: 3
id: worldcrafter-in11
title: Avoid formatting a million-word manuscript twice per download
status: open
mission: null
labels: []
priority: medium
blocked_by: []
implementers: []
ready: null
trivial: null
caused_by: null
created_at: 2026-12-21T22:55:23.443Z
---

## Goal

Keep the editor responsive while preparing a large manuscript. Avoid projecting an unchanged scene twice without weakening the final checks on titles, prose, ownership or version.

In a local Chromium run at a5600e6b, I added 1,000 scenes to a 28-word manuscript. Each had a paragraph with “A hundred words before dawn. ” repeated 200 times, its sequence number and a closed writer note. Each tab downloaded a 5,827,141-byte file that matched the expected text. The writer took 732 ms to hand off the file and the reader took 650 ms. Both made 2,000 calls to word segmentation on strings longer than 5,000 characters. Each recorded two main-thread tasks lasting about 300 ms. At 100 added scenes the same check took 86 and 90 ms, with no long tasks.

[deliverManuscript](../../../app/src/workspace/manuscript-download.ts) runs the [formatter](../../../app/src/manuscript/download.ts) once for contributing headings and again for the file. Readers use the same snapshot both times. Writers reread after saving and can legitimately get different text, including which scenes contribute headings.

## Ready for review

- [ ] Measure initial and repeated downloads for both roles with a reproducible large sample. Show how much time and repeated work the change saves.
- [ ] Compare whole files and check for stale headings when a previously empty scene gains or loses its only visible words during save.
- [ ] Run `bun run check` in `app`.

## Scope

Avoid duplicate formatting for identical inputs and unnecessary word segmentation. Preserve the independent confirmation read for writers, fresh checks of all contributing titles, cancellation, private note cuts and recovery from interrupted generation.

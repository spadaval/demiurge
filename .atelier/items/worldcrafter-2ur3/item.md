---
schema: atelier.item
schema_version: 3
id: worldcrafter-2ur3
title: Delete the headless-Chrome profile when a check ends, so /tmp stops filling
status: done
mission: null
labels: []
priority: medium
blocked_by: []
implementers: []
ready: null
trivial: null
caused_by: null
created_at: 2026-12-25T12:37:44.600Z
---

## Goal

The headless-Chrome checks stop filling `/tmp`. `app/scripts/chrome.ts` makes a profile folder for each run (`mkdtempSync(join(tmpdir(), "demiurge-chrome-"))`, about 171 MB each) and nothing removes it. On 2026-12-25 34 of them held 5.8 GB of a 7.5 GB `/tmp`, and `bun run check:versions` failed for want of space until it was run with `TMPDIR=/var/tmp`.

## Ready for review

- [ ] A check removes its profile folder when it ends, whether it passes, fails or is interrupted.
- [ ] A run that finds profile folders left by a killed run, older than a day, removes them or says how.
- [ ] `cd app && bun run check` passes, and one headless-Chrome check was run and left no folder behind.

## Scope

In: `app/scripts/chrome.ts` and the scripts that start Chrome through it. worldcrafter-x09s added a warning there when `/tmp` is nearly full; keep it or replace it.

## Report

Already there when this was filed: 664d6c73 (merged with worldcrafter-2gyr) deletes the profile however a run ends, and turns off the 170 MB component download. The folders seen came from builds before it. Checked on master at 4d6bf045 with runs that passed, threw, exited while opening, and got SIGINT, SIGTERM and SIGKILL: none left a folder, so there are no leftovers of killed runs to clear. The warning about a nearly full disk stays.

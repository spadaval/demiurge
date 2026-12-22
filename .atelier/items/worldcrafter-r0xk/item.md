---
schema: atelier.item
schema_version: 3
id: worldcrafter-r0xk
title: Make React test warnings visible by fixing updates outside act in six suites
status: open
mission: null
labels: []
priority: medium
blocked_by: []
implementers: []
ready: null
trivial: null
caused_by: null
created_at: 2026-12-22T01:03:58.850Z
---

## Goal

Make a new React test warning easy to spot. In `app` at 4f06bf54, the full
`bun run check` passed all 4,427 tests but printed 272
warnings about updates outside `act` across six suites, plus the 41
generation warnings covered by worldcrafter-d93c. These are counts from one
run. The five focused Find and editor suites emitted none.

- `src/app/manuscript.app.test.tsx` reported 151.
- `src/app/trash.app.test.tsx` reported 55.
- `src/app/layers.test.tsx` reported 42.
- `src/app/inspector.test.tsx` reported 17.
- `src/app/writing-work.test.tsx` reported 4.
- `src/app/sidebar.app.test.tsx` reported 3.

## Ready for review

- [ ] Reproduce the affected updates both in isolation and in suite order.
      Identify any updates that outlive the fixture that scheduled them.
- [ ] Await the real actions and their observable results, using React's act
      where needed. Keep unmounts and service cleanup deterministic.
- [ ] Run the affected suites and the full `bun run check` with warnings
      visible. Verify the checks still catch a missing update and that
      warnings from the six suites are gone.

## Scope

Keep warning output enabled. Avoid arbitrary delays, console filters and
changes to production timing. Coordinate with worldcrafter-d93c if a shared
test helper explains both sets of warnings.

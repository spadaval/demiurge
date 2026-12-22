---
schema: atelier.item
schema_version: 3
id: worldcrafter-y9tn
title: Reset the test viewport after anchored-talk so find-dialog passes in any file order
status: open
mission: null
labels: []
priority: low
blocked_by: []
implementers: []
ready: null
trivial: null
caused_by: null
created_at: 2026-12-22T22:37:29.131Z
---

## Goal

Test files should pass in any order, so a suite can be split into groups that run side by side. Today one pair can't: from `app/`, `bun test ./src/app/anchored-talk.app.test.tsx ./src/app/find-dialog.app.test.tsx` fails three `find-dialog` tests, and each file passes alone. It failed the same way on a51327b1.

The failing tests depend on the window's width, so something `anchored-talk` leaves behind about the viewport or its media queries is the likely cause. That is a guess and nobody has traced it.

## Ready for review

- [ ] The pair passes in that order, and the cause is fixed where the state leaks, not worked around in `find-dialog`.

## Scope

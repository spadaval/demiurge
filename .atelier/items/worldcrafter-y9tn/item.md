---
schema: atelier.item
schema_version: 3
id: worldcrafter-y9tn
title: Reset the test viewport after anchored-talk so find-dialog passes in any file order
status: done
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

## Report

Fixed by worldcrafter-olyz, merged as 886469ab. anchored-talk.app.test.tsx assigned window.innerWidth, which broke happy-dom's setViewport for every later file; it now calls setViewport and puts the width back. The pair in the item's order still fails three find-dialog tests on a51327b1 and on 3d88bba1, the merge before, and passes on 886469ab. On today's master it passes in both orders (72 pass).

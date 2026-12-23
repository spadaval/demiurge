---
schema: atelier.item
schema_version: 3
id: worldcrafter-ulk3
title: Measure Trash and world open on a large world, and index what they scan
status: open
mission: null
labels: []
priority: medium
blocked_by: []
implementers: []
ready: null
trivial: null
caused_by: null
created_at: 2026-12-23T11:58:07.088Z
---

## Goal

Taken from deferred finding worldcrafter-m1ro/1-4969.2, in .atelier/items/worldcrafter-m1ro/reviews/1-4969.md:

> Finding 2: Useful: Deleted writing is found by reading every non-typing change, unmeasured in a large world
> Recommendation: defer
>
> `loadDeleted` pages `history.changes` at 500 and, for every change that is not typing, loads its entries to find `documents` with `after === null`, then checks each id still exists. Trash runs this after the rows show, on every document-list change (`trash-page.tsx`, `DeletedWriting`).
>
> That is correct, and the item already names it as a limit. Opening Trash in a world with thousands of agent runs and commands will do that scan on the writer thread. `check:history` does not time it (the 5,000-change scene is created after Trash is checked). An index of deletions in storage would fix it if it is slow. Fine to land without; do not leave it unmeasured once a large world exists.

## Ready for review

## Scope

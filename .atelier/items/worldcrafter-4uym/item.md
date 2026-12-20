---
schema: atelier.item
schema_version: 3
id: worldcrafter-4uym
title: 'Sidebar: folding one book also folds another book with the same title'
status: done
mission: null
labels: []
priority: medium
blocked_by:
- worldcrafter-1p7u
implementers: []
ready: null
trivial: null
caused_by: null
created_at: 2026-12-06T20:22:52.199686002Z
---

## Goal

In the sidebar's Story tree, a book's fold is saved under its title, and a chapter's under its book's title and its own (`treeKey` in `app/src/app/rail.tsx`). A manuscript whose scenes run as books "One", "Two", "One" shows two "One" rows, and folding either folds both. Same-titled chapters in them fold together too. Nothing is lost and unfolding either row shows the scenes again, but the writer folds one book and a second closes. Review finding on `worldcrafter-vv7s`, round 2, deferred.

## Done when

- [ ] A fold key names the book's row and not only its title, so two book rows with one title fold separately, and so do their same-titled chapters.
- [ ] Renaming a book, or adding one before it, does not unfold or fold a different book. If position alone cannot give that, say in the Report what the key is and what it costs.
- [ ] A fold saved under the old key form is either read or dropped without an error, and a test loads `worldcrafter:<world>:sidebar` holding old keys.
- [ ] A test builds books "One", "Two", "One", folds the first, and finds the third open.
- [ ] `cd app && bun run check` passes.

## Scope

`app/src/app/rail.tsx`, `app/src/app/sidebar.ts` and their tests. The localStorage key `worldcrafter:<world>:sidebar` keeps its name.

## Report

Fixed in worldcrafter-1p7u at c335476. Fold keys use the container kind and persistent ID. Old title folds are discarded under the same sidebar key. sidebar.app.test.tsx covers One, Two, One, same-titled chapters, renaming, inserting and reloading. The full check passed.

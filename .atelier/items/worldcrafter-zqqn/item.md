---
schema: atelier.item
schema_version: 3
id: worldcrafter-zqqn
title: Article backlinks number scenes 1, 2 where the sidebar, tab and margin say 1.1, 2.1
status: done
mission: null
labels:
- ui
- story
priority: low
blocked_by: []
implementers: []
ready: null
trivial: null
caused_by: null
created_at: 2026-12-06T20:44:20.603293832Z
---

## Goal

The sidebar, a scene's tab and its margin number a scene inside a chaptered book as chapter.scene ("2.1 The Bridge", `manuscriptView` in `app/src/app/manuscript.ts`). Every scene reference in the World sheets, such as an article's "In the Manuscript" list and the Reader-Order, numbers it by its place among all the bible's scenes instead ("2 The Bridge", `RefLabel` in `app/src/app/inspector.tsx`). A writer with books and chapters sees two numbers for one scene. `worldcrafter-c3b8` saw it on an actor's article. The two schemes also differ on scenes with no prose, which the sidebar leaves out and the inspector counts.

## Done when

- [ ] A scene reads with the same number everywhere it is named, or the inspector's number is visibly a different thing (for example "scene 2 in reading order"). Decide which, and record the decision in `DESIGN.md`.
- [ ] A test with a book of two chapters checks the number on an article's backlink against the sidebar's.

## Scope

In: `app/src/app/inspector.tsx`, `app/src/app/manuscript.ts`, `DESIGN.md` and tests.

## Report

Fixed in worldcrafter-1p7u at c335476. DESIGN.md specifies one manuscript number for each scene across views. sidebar.app.test.tsx checks 2.1 in the sidebar and on the article backlink in a two-chapter book.

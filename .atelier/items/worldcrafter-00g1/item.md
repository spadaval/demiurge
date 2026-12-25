---
schema: atelier.item
schema_version: 3
id: worldcrafter-00g1
title: Fix four rare cases where the co-author's tools misplace a chapter or misreport an edit
status: open
mission: worldcrafter-9t1b
labels: []
priority: low
blocked_by: []
implementers: []
ready: null
trivial: null
caused_by: null
created_at: 2026-12-25T02:49:41.195Z
---

## Goal

The co-author's tools say what they did, and put a chapter where they were asked to, in four cases their reviews found and put off. Each is rare, and none loses text.

1. A script that deletes a passage's last paragraph isn't told that the passage's other versions left the page (`worldcrafter-saek/1-47ds.3`).
2. A script that makes a scene, person, object or place and removes it again leaves it in Trash, and the answer says nothing changed (`worldcrafter-saek/1-47ds.4`).
3. A chapter put in one book, after a chapter of an earlier book that isn't its neighbour, goes to the start of the first without a word. A scene in the same position is refused (`worldcrafter-ref9/1-8qak.4`).
4. `services.ts` refuses to start an article's text while the writer has an unsaved first draft of it. No test covers that (`worldcrafter-ref9/1-8qak.5`).

## Ready for review

- [ ] Each of the four has a test that fails on today's code or, for the fourth, when the check is taken out.
- [ ] `cd app && bun run check` passes.

## Scope

In: `script.ts`, `write.ts` and their tests, and a test for `services.ts`. Out: any other change to what the tools do.

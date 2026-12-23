---
schema: atelier.item
schema_version: 3
id: worldcrafter-cphx
title: Undo any one change and keep everything written since
status: building
mission: worldcrafter-cele
labels: []
priority: high
blocked_by: []
implementers:
- thread:delegated-task:command%3Amcp%3A8ce18856-69d6-4803-b5cd-cb01378b00ce%3Adelegate-task%3Ad841757b-ea27-4fec-b778-178f2d2fa95d
ready: null
trivial: null
caused_by: null
created_at: 2026-12-23T03:00:49.248Z
---

## Goal

When the agent changes something the writer doesn't like, one click takes it back, and everything written since stays. This is what lets the agent act without asking first.

## Done when

- [ ] Any recorded change can be undone, following decision 4. Parts that changed since stay as they are, and the result lists each one with its older text.
- [ ] Tests cover later edits to other paragraphs and to the same one, moved and deleted neighbours, blocks and records the change created or deleted, a created record that later work refers to, and passage alternatives added since.
- [ ] Undo is one change of its own, written in one transaction across every document and record it touches. A failure part-way changes nothing, tested with three scenes of which two are open, plus story records. Undoing it brings the first change back. Undoing the same change twice does nothing the second time and says so.
- [ ] The story is always one the app can read afterwards, checked by the same rules as any story edit.
- [ ] Undo in an open scene or article goes through its live session: unsaved typing is saved first and kept, the cursor stays put where its text survives, no reload is needed, and Ctrl+Z afterwards doesn't bring back or garble undone text.
- [ ] Each line of "Writing under an open editor" in the mission's `architecture.md` holds and has a test: the decision and the write are one step, nothing typed between the save and the patch is lost or quietly restores an undone part, a session that is still loading is covered, the next save records nothing, and beats, alternatives and provenance held in memory don't come back.
- [ ] If a document it touches can't be saved or has text generating in it, Undo changes nothing and says what to do.
- [ ] After an agent run that changed something, one quiet line in the conversation it came from says what changed, such as "Changed 4 articles and 2 scenes", with **Show** and **Undo**. It is still there after a reload. Show lists each part before and after.
- [ ] When some of it couldn't be undone, the line says what stayed and why, and each older text can be copied or put back.
- [ ] A read-only tab offers Show and not Undo.
- [ ] Local Chromium trials pass at 320, 860 and 1,400 pixels with keyboard and simulated touch. PRODUCT.md and DESIGN.md describe it.
- [ ] `cd app && bun run check` passes.

## Scope

In: undoing one change, writing to an open document from outside its editor, and the line after an agent run. Out: browsing history, restoring a whole document or world, and agent edits to prose.

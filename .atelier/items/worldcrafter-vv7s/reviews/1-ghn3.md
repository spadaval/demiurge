---
schema: atelier.review
schema_version: 3
round: 1
commit: 91eb171d6eef7b2165e0a3088f1c7d26cb8b243e
reviewers:
- thread:delegated-task:command%3Amcp%3A6d4295a6-8fff-49a5-9356-24abd4c54463%3Adelegate-task%3A322c625b-93e0-4f48-9797-1fb3b56bd34c
model: gpt-6.1-sol
verdict: changes
created_at: 2026-12-06T20:07:56.309516861Z
---


## Summary

- **Complexity: high.** The change adds persisted per-world sidebar state and a new-article request signal shared by the shell, Home and Wiki, across several component owners.
- **Value: high.** Showing Story and World together, quiet attention and an actionable Home are explicit mission outcomes.
- **Risk of merging: medium.** These are visible navigation changes on the main writing surface; failures are apparent and the code can be reverted.

I reviewed the full diff at `91eb171d6eef7b2165e0a3088f1c7d26cb8b243e` against the Goal, every Done when line and `DESIGN.md`'s Sidebar and Home sections. I traced the Wiki actions, per-world persistence, inbox counting, responsive collapse and Home's document selection. The scope is worth its value; no smaller change would satisfy the stated outcome.

`cd app && bun run check` passes: typecheck, Biome and 2,012 tests. `bun run build` passes. `bun run measure:layers` passes with 0 px largest prose movement in all three layouts. `git diff --check master...91eb171` passes. I also ran two independent, temporary component tests using the existing fresh-world harness. Both expose missing behavior below, despite the suite passing. I did not perform a manual browser or screen-reader pass.

## Finding 1: Critical: Story still lacks the requested Book › Chapter › Scene tree
Recommendation: fix now

The Goal explicitly requires the Manuscript as `Book › Chapter › Scene`, and the second Done when line requires the "Manuscript tree in reading order." `DESIGN.md`'s Sidebar specifies folding books and chapters. In `app/src/app/rail.tsx:283`, `BookSection` renders the book as a static `h3`, then maps every scene directly into one flat `ol`. It never reads `chapterTitle` and supplies no book or chapter fold controls.

I created a scene in a fresh world and applied `setSceneChapter` with book `Book One` and chapter `First chapter`. Story rendered `Book One1.1Untitled...`; `First chapter` was absent and there were zero `button[aria-expanded]` controls inside `#sidebar-story`. The chapter number alone does not expose the chapter or allow its scenes to fold. The updated demo test checks only the book label and flat scene positions, so it does not prove the required hierarchy.

Render the book and chapter hierarchy in reading order, with usable fold controls at both levels, while keeping each visible chronology point aligned with its scene. Add coverage with multiple chapters and books that proves their labels, grouping and folding, including keyboard activation. The stacked section headings already work and should be preserved.

## Finding 2: Critical: The sidebar shortcut fails while the prose editor has focus
Recommendation: fix now

The fourth Done when line requires the whole sidebar to collapse with `⌘B`. The shell documents `⌘B`/`Ctrl+B` as working "from anywhere," but `app/src/app/shell.tsx:165` ignores prevented events and line 171 installs only a bubbling document listener. The editor still enables `BoldPlugin` in `app/src/editor/document-editor.ts:195`; Plate binds that same chord on the editable and prevents/stops the event before it reaches the shell.

In the fresh-world component harness at 1400 px, I created and opened a scene, focused `[data-slate-editor]`, then dispatched a bubbling, cancelable `keydown` with `key: "b"`, `code: "KeyB"` and `ctrlKey: true` on that editable. The event was prevented and `services.sidebar.get().collapsed` stayed `false`. Thus the shortcut fails in the main writing interaction. The new shortcut tests dispatch directly on `document` without `code`, bypassing Plate's real shortcut listener.

Resolve ownership of the chord between the shell and editor so the promised sidebar shortcut works from prose without also applying bold. Add a regression test that sends a realistic keyboard event from a focused editable, and retain the document-level and responsive drawer cases.

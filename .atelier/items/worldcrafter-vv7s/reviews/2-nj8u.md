---
schema: atelier.review
schema_version: 3
round: 2
commit: bae67a4d6708f6258de21091276763a00c8f4609
reviewers:
- thread:delegated-task:command%3Amcp%3A5c943f8b-e59c-4d83-85b8-f26e5ea167d3%3Adelegate-task%3A0a08e568-3ce0-4cc6-bb8e-c7db3fff90f3
model: gpt-6.1-sol
verdict: approve
created_at: 2026-12-06T20:17:46.707122923Z
---

## Summary

I reviewed the delta from `91eb171d6eef7b2165e0a3088f1c7d26cb8b243e` to `bae67a4d6708f6258de21091276763a00c8f4609` and checked both carried findings against the revised code and regression tests. I traced manuscript book/chapter runs, the persisted fold keys, chronology row coordinates, and keyboard handling from the focused Plate editable. The earlier round's size, scope and unchanged acceptance judgments stand.

`cd app && bun run check` passes: typecheck, Biome and 2,014 tests. The new fresh-world and demo tree tests pass, as does the focused-editor shortcut test with realistic `KeyB` events for both Ctrl and Meta. `bun run build` and `bun run measure:layers` pass, with 0 px largest prose movement in all three layouts. `git diff --check` passes for the reviewed delta. I also reproduced the deferred fold-key issue below with legal Story commands and the real `manuscriptView` and `treeRows` functions. I did not perform a manual browser or screen-reader pass.

## Finding 1: Critical: Story still lacks the requested Book › Chapter › Scene tree
Recommendation: fix now
Was: 1-ghn3.1
Response: fixed in d0cd5a5633f23a3520e32d943a9623b7ef18f6e4
Now: fixed

`treeRows` now emits the titled book, chapter runs and scenes at successive indentation levels. Book and chapter controls are native buttons with `aria-expanded`, and folding removes their descendant rows and chronology points. The demo test checks the complete hierarchy and spark alignment after a chapter folds; the fresh-world test checks two books and three chapters. Untitled chapter runs get a usable `Chapter N` label. Native button activation supplies Enter and Space without a conflicting handler.

## Finding 2: Critical: The sidebar shortcut fails while the prose editor has focus
Recommendation: fix now
Was: 1-ghn3.2
Response: fixed in d0cd5a5633f23a3520e32d943a9623b7ef18f6e4
Now: fixed

The shell handles the chord in the document capture phase, and `BoldPlugin` no longer binds it. The regression test dispatches bubbling, cancelable keyboard events with `code: "KeyB"` from the focused editable, proves the sidebar toggles, and checks that the selected prose gains no bold marks. The document-level and responsive drawer tests still pass.

## Finding 3: Useful: Separate book runs with the same title share fold controls
Recommendation: defer

`app/src/app/rail.tsx:290` derives a book's fold key from its title alone, and chapter keys also omit the book run's identity. `manuscriptView` deliberately represents each contiguous run as a separate book. With three scenes placed in books `One`, `Two`, `One`, all with chapter `Arrival`, it returns distinct `book-1`, `book-2` and `book-3` groups. Folding the first `One` stores `book:One`, so `treeRows` also hides the last group's scene. Its matching chapter control likewise affects both runs.

Distinguish the rendered book runs in the persisted fold keys, and cover folding one repeated-title run without folding the other. This is deferred because the less common repeated-run case remains navigable by expanding either control; no writing is lost and the requested hierarchy and shortcut fixes are sound.

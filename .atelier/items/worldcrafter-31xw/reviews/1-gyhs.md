---
schema: atelier.review
schema_version: 3
round: 1
commit: db509348ef7f2e86ff9ead9eadfb083504368c04
reviewers:
- thread:delegated-task:command%3Amcp%3A928fcc0a-bdc4-4327-81b5-dc2230fde373%3Adelegate-task%3Areview-worldcrafter-31xw-r1
model: null
verdict: conditional
created_at: 2026-12-26T02:28:22.406Z
---

## Summary

Complexity: high. The article layout, scroll tracking, event hierarchy, draft visibility and saved tab routing change together.

Value: high. The dossier and the move from Cast to People are both mission outcomes.

Risk of merging it: medium. The changes affect everyday reading and editing. A failed first note is hard to find, but its text survives and the storage format is unchanged.

I compared master with db509348ef7f, read the mission design and reference, and inspected the 4K and Fold screenshots with and without the co-author, including nested events, notes and People. The article, dossier model, inspector, sidebar, motivation and unfinished work suites passed all 156 tests. I also tried a refused note save in the app test harness, ran the model on undated composites and timed the folder's scene counts. The single column and Cast redirect are worth keeping. The three fixes below can be tested independently. I did not repeat the full build or screenshot run. The author's private terms check had no list to scan.

## Finding 1: Important: Home opens an article without the first note that failed to save

Recommendation: fix now

In `app/src/app/article-page.tsx`, `useNotes` checks saved text and local state. The local request to show Notes disappears on unmount. I started with empty notes, chose Add to the story then Notes, typed, refused the storage write and navigated Home. Unfinished listed “Notes for Mara”. Returning to Mara showed neither the field nor the error. Choosing Notes again revealed the retained words and Try again. The writer still cannot switch worlds while this draft is pending.

Include a pending notes draft for this subject when deciding to show the field, even when the saved value is empty. Keep a single editor mounted while saving. Add a refused first save case in `unsaved-work.app.test.tsx` that returns from Home, sees the words and error immediately, retries and checks the pending entry clears.

## Finding 2: Important: An undated composite gives the Horizon Bar an incomplete range and can put later events first

Recommendation: fix now

In `app/src/app/dossier-model.ts`, `placeOf` takes only the first dated descendant and the chapter appends roots in the original story order. With Mara participating in an undated voyage, its departure in 3 AT and its landfall in 9 AT, `dossierOf` returned just “3 AT” for the article span even though both dates were visible. In a second case with standalone events in 2 and 5 AT and an undated voyage containing just the 9 AT landfall, the visible dates ran 2, 9, 5.

Use the earliest dated descendant for the placement of an otherwise unplaced composite and include the last dated descendant in the range. Order roots within a chapter by their effective start, keeping story order for ties and for unplaced events. Keep the composite's own date unset when inferred. Add both cases to `dossier-model.test.ts`.

## Finding 3: Important: Counting scenes stalls typing in a populated folder

Recommendation: fix now

At `app/src/app/folder-page.tsx:272` each row calls `entityBacklinks` for its scene count. That query also filters all participants for every event. The folder subscribes to its name and description drafts, so this runs on each keystroke. In Bun, the count loop alone with 200 article refs, 500 events, three participants per event and zero scenes took about 597 ms. With 250 refs and 1,000 events it took 3.08 seconds.

Build a scene count map once per active story from active scenes, keyed by article kind and ID. Count a given article once per scene across all roles, including viewpoint and actor together. Reuse that map during folder edits. Test agreement with the existing scene backlinks for multiple roles and trashed scenes, then repeat the populated folder check.

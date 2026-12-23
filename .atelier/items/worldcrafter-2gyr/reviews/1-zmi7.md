---
schema: atelier.review
schema_version: 3
round: 1
commit: dc51f7fa78a6c86d11d0a2657b838d885d6122d7
reviewers:
- thread:delegated-task:command%3Amcp%3A3a11c659-0ce1-4f0f-afde-e93e51ef87b2%3Adelegate-task%3A7682d5e5-69df-433d-90d5-cae37d94234c
model: claude-opus-5-6
verdict: changes
created_at: 2026-12-23T20:10:33.351Z
---

## Summary

The layout does what the Goal asks, and most Done when lines hold. Three beat paths need fixing before merge: one replaces a writer's words, one hides a paid draft, and one leaves stored alternatives with no way to reach them.

- **Complexity: high.** 312 files and about 41,000 added lines, with new state for beats, drafts, undo, renames and the manuscript's order. It is too big to review in one pass.
- **Value: high.** It is the layout Sumeet approved, on the page the app is for.
- **Risk of merging: medium.** It reaches every page, but no stored record is migrated and a revert restores the old app. The findings below lose sight of text rather than destroy it.

What I ran, at dc51f7fa:

- `bun run check` passed (5,248 tests), and so did `bun run build`.
- The seven Chrome checks passed, run one at a time. `check:history` failed once with an `_unsafeUnwrap` on an Err while the disk quota on `/tmp` was nearly used up, and passed when run again with `TMPDIR` on a disk with room. I take the quota as the cause but did not prove it.
- `bun run shots` at 1440x900, 390x844 and 1280x800 found no moved prose, sideways scrolling or covered control. I ran the three sizes together, and 12 pages in all were "stuck for 20s"; each passed when run again one size at a time.
- Four small tests on the running-app harness (`app/src/test/writing-page.tsx`), in a copy outside the repository. They reproduce findings 1 to 5.

What I read: beats, beat drafting and suggestions, `writing-work.ts`, the diff of `passages-controller.ts`, Earlier versions, `tabs.ts`, `rail-place.ts`, `sidebar.ts`, the document bar, manuscript moves, and removing and restoring books and chapters. I read `objects.ts` and `shell.tsx` in part. I looked at only a few of the screenshots.

What I did not read: most of the CSS, settings, topics, story trees, versions, import, the scripts and the docs. Tests and screenshots cover those, but nobody in this round read them. I am Claude Opus 5.6, the same model that reviewed this work before, so the change still has had no reviewer from another lab.

## Finding 1: Critical: Alternatives stored on an article's beat can't be reached

Recommendation: fix now

This breaks the Done when line "every alternative can be read and put back under Earlier versions".

On `master` an article had the "Outline & versions" tool, so its text could have beats and alternatives. Now an article shows no beats (`pages.tsx`, `article.tsx`), but `hiddenVersions` in `earlier-versions.tsx` still leaves out any passage whose blocks are exactly a beat's, because the margin is supposed to step through it. On an article there is no margin, so neither the arrows nor the "Earlier versions" button appears.

Reproduced: a document with a beat on `p2` and an alternative for `p2`, linked to an actor and opened at `/world?at=actor:mill`. The controller holds a branch with 2 versions, and the page has no beats, no draft arrows and no Earlier versions button. Without the beat, the button appears.

The same rule hides them in a read-only tab, where the beat's arrows aren't rendered. By reading, a scene set to show "Text" has the same gap until the writer switches the view. The button should depend on whether the margin's arrows are actually there.

## Finding 2: Important: "Draft N unwritten beats" replaces words typed into a later beat meanwhile

Recommendation: fix now

`draftUnwritten` in `beat-drafting.ts` lists the unwritten beats once, then calls `draftBeat` for each. `draftBeat` redrafts a beat that has text. The page invites the writer to type in a waiting beat ("Not written yet. Type here, or draft it.") while an earlier one is being drafted, so this will happen in normal use.

Reproduced: beats A (written), B and C. Press "Draft 2 unwritten beats", and while B streams, click C's place and type "My own words.". When B is done, C is sent as a redraft and the page reads "Model text for C.". The typed words survive only as an earlier draft, and nothing says so.

Check again that each beat is still unwritten when its turn comes, and skip it if not.

## Finding 3: Important: A draft kept aside disappears when another beat is drafted

Recommendation: fix now

When a finished draft can't be placed because the text changed, the beat shows it to copy. That box depends on `work.beatId` being this beat (`stuck` in `beats.tsx`), and there is one `beatId` for the whole document. Drafting any other beat moves it, and `placeDraft` then clears it.

Reproduced: redraft B, change B's text while it streams, and see "Paid draft of B." kept in the card. Then redraft A. B's card no longer shows the draft, or that there is one. It is still in the slot, so `documentWork.pending()` stays true with "Beat draft" listed as unfinished work that the page can't show. The next redraft of B drops it for good.

Show a kept draft on its own beat whatever was drafted last.

## Finding 4: Useful: Typing in the paragraph before a beat makes its draft refuse to go in

Recommendation: defer

For an unwritten beat, the check that nothing changed covers the paragraph the draft goes after. Adding " Cold." to that paragraph while the next beat was drafting left the draft out of the page. The text is safe and the draft is shown, but carrying on writing while the next beat drafts is a natural way to work, and it also stops "Draft N unwritten beats".

"Try again" then sends a new request instead of placing the draft it has. The message says to "select the passage and try again", which belongs to Write and means nothing in the margin.

## Finding 5: Useful: Clearing a beat's sentence drops the changes to its other fields

Recommendation: defer

`saveEdit` in `beats.tsx` treats an empty sentence as "put the old one back" and throws away the whole edit. Typing "the letter is forged" under Keep hidden, clearing the sentence and leaving the card saved neither. Keep the old sentence and save the other fields.

---
schema: atelier.review
schema_version: 3
round: 1
commit: b71b62c86c218d115468138592e27f763bdf3a76
reviewers:
- thread:delegated-task:command%3Amcp%3A4cad7daf-9371-458f-bd83-85c2b6882b0b%3Adelegate-task%3Ac2cdaaa1-b717-40c6-87fe-701dc9528edf
model: null
verdict: changes
created_at: 2026-12-21T18:45:25.841Z
---

## Summary

- **Complexity:** medium. Two parallel enablers, a workspace overlay as the first complete path, and four delivery items share one ownership-and-order contract rather than inventing three separate manuscript reads.
- **Value:** high. This is Mission 5 of the 19 December authoring brief: writers still cannot find a remembered line, see scene/chapter/book/world word counts, or take a readable manuscript out of Demiurge, and `wordCount` on `projectProse` still treats Markdown tokens as words (`app/src/story/render.ts:160-162`, `app/src/content/projections.ts:342-368`).
- **Risk of merging it:** medium. Failures show in Find, the four totals and the download and revert with the branch; a wrong selection could put Trash, Scratchpad, disputed or reserved bodies into snippets or the `.md` file, and the plan already withholds those.

The Outcome is worth building. The split matches the brief (shared active-prose selection in telling order; search, counts and readable Markdown). `worldcrafter-skjo` and `worldcrafter-pdd6` start with checkable lines; later items correctly keep Goal and Scope for the lead. `sceneDocuments` (`app/src/story/store.ts:1193-1226`) does treat Scratchpad as unlinked, reports only scene-to-scene sharing and follows `activeStory`, so the ownership work in `skjo` is real. World home, Book/Chapter sheets and recoverable Trash already exist, so this mission can sit on Mission 1–2. Command+K is still unbound: `LinkPlugin` is mounted without disabling `triggerFloatingLinkHotkeys` (`app/src/editor/document-editor.ts:224-235`), matching the explore trial.

One hole in the frozen contract would let `pdd6` ship while search, counts and the file disagree about the same scene, which is what the Outcome says they must not do. No `Shrink:` or `Reject:` finding is warranted.

Reviewed `mission.md`, `decisions.md` and the seven items (`worldcrafter-skjo`, `worldcrafter-pdd6`, `worldcrafter-rub3`, `worldcrafter-ub73`, `worldcrafter-7vtj`, `worldcrafter-sgwl`, `worldcrafter-b8lv`) at `b71b62c86c218d115468138592e27f763bdf3a76` against `docs/shaping/demiurge-ia-authoring-rework.md` §6, `docs/rebuild/data-model-boundaries.md` (worldcrafter-wknl), and the current tree (`app/src/story/{store,trash,render,story}.ts`, `app/src/content/{projections,writer-notes,markdown}.ts`, `app/src/app/{manuscript,manuscript-pages,world-home-page,container-page}.ts*`, `app/src/editor/document-editor.ts`). I did not read `.atelier/missions/worldcrafter-ey1n/reviews/1-zkvv.md` before this verdict. I did not run `bun run check` or Chromium (a plan review changes no code).

## Finding 1: Important: Outcome requires search, counts and export to agree about active scene text, while the plan searches uncut writer notes and omits them from counts and the file
Recommendation: fix now

The Outcome says search, counts and export agree about the active scene text. Success criterion 3 compares the four totals to hand counts on that text. `worldcrafter-pdd6` is the first item that defines those words, and it can start now.

`decisions.md` §2 proposes omitting closed `[[writer notes]]` from the new manuscript view with `writerNoteCuts`, flags that default for the owner, and keeps ordinary `exportReadableMarkdown` unchanged because worldcrafter-wknl keeps notes as literal export text (`docs/rebuild/data-model-boundaries.md`). `writePlain` does not cut notes (`app/src/content/projections.ts:389-399`); `writeProse` does (`:356`). The explore note then uses `projectPlain` for search so a remembered note is a hit, while counts do not include those words.

`pdd6`'s Ready for review tests "cross-mark inline notes" and "unclosed brackets" with no expected count, and "Preserve offsets or match excerpts against the exact text shown." An implementer can count notes, omit them, or leave search on a different string than the total. Closed notes are ordinary writing (`[[ like this ]]` in scene prose), not a rare path.

Lock the rule in `decisions.md` and in `pdd6` before that item starts. The reversible default that matches the explore note and wknl's isolation is:

- One selected tree and telling order for all three tools.
- Manuscript counts and the downloaded file omit closed notes with the existing cut and whitespace rules; unclosed brackets stay prose.
- Scene body search matches the uncut selected text so a remembered note is findable; counts and the file use the manuscript projection.
- Existing `projectPlain`, `projectProse`, single-document Markdown and JSON/Git backups stay unchanged.

Narrow the Outcome (and criterion 1's "same scene text") to that split: shared selection and order, with the manuscript projection allowed to omit notes that search can still match. Add a `pdd6` line with expected counts for a closed note and for unmatched `[[`. Do not leave "the owner has been asked" as the decision; Authority already covers this reversible default.

## Finding 2: Useful: Search of a container is not bound to `synopsis` versus `notes`
Recommendation: defer

Success criterion 2 requires finding a container. `decisions.md` §3 searches book and chapter titles and synopses and leaves private planning notes out. Book and Chapter records have both `synopsis` and `notes`, and the collection sheet edits them as separate fields (`app/src/story/story.ts:862-908`, `app/src/app/manuscript-pages.ts:12-17`). Book craft fields (`summary`, `eraNotes`, and the rest of `BOOK_FIELDS`) are another private surface the explore note already kept out of the default query.

When the lead writes `worldcrafter-sgwl`'s checklist, name the included fields (`title`, `synopsis`) and the excluded ones (`notes`, book craft metadata) so "find a container" cannot pass by indexing Notes.

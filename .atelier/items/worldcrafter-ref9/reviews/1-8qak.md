---
schema: atelier.review
schema_version: 3
round: 1
commit: e8cfa0700f8fb7e64a79a3f644e1d1306aee15ed
reviewers:
- thread:delegated-task:command%3Amcp%3Ab88b1d87-18ff-4746-947e-1ffcab944c53%3Adelegate-task%3A820ec523-6904-4705-83a5-72e8327aca6d
model: null
verdict: conditional
created_at: 2026-12-25T02:04:58.926Z
---

## Summary

Reviewed `master...e8cfa0700f8fb7e64a79a3f644e1d1306aee15ed` (39 files) against the goal, scope, all 11 Ready-for-review lines, mission `worldcrafter-9t1b` decision 1, and `docs/rebuild/story-agent.md`.

**Sizing:**
- **Complexity:** high — introduces a new multi-record write planner (`app/src/story/write.ts`, `write-schema.ts`), unified read/search/check layer (`reading.ts`), six-tool adapter (`co-author-tools.ts`), prose-starting path (`prose-tools.ts`), and changes the live runner's tool contract across Discussions.
- **Value:** high — cuts tool definitions from 26,279 to 5,945 tokens per request, enables one-call atomic multi-record writes and new-scene drafting, and is the required enabler for the rest of mission `worldcrafter-9t1b`.
- **Risk of merging it:** medium — live Discussions users hit the new tool loop immediately, though Process/bookkeeping stay on `STORY_TOOLS`, every mutation stays behind `applyStoryCommand` + one-transaction change-log Undo, and saved legacy sessions remain readable and continuable.

The value is clearly worth the complexity and risk; no `Shrink:` or `Reject:` is warranted.

**What I checked and how:**
- Read all core new/changed files (`write-schema.ts`, `when.ts`, `write.ts`, `reading.ts`, `store.ts`, `edit-report.ts`, `manuscript-moves.ts`, `co-author-tools.ts`, `prose-tools.ts`, `prompt.ts`, `runner.ts`, `inspect.ts`, `services.ts`, `docs/rebuild/story-agent.md`) and tests.
- Ran `cd app && bun run check` (`tsc --noEmit`, `biome check` across 743 files, and `bun test`: 5,771 passed, 0 failed) and `cd app && bun run build` (succeeded).
- Verified exact token counts via `estimateTokens`: 5,945 tokens for the 6 co-author tool definitions vs 26,279 for `STORY_TOOLS`.
- Audited all 96 mutation commands in `STORY_TOOLS` against `write.ts` and `docs/rebuild/story-agent.md` ("Commands no tool gives"); every command is accounted for.
- Probed edge cases directly against `WRITE.parse`, `planWrite`, `planRemove`, `readLines`, `checkStory`, and `runCoAuthorTool` (wrong kind prefixes, whitespace in new IDs, `after: ""`, `after: "chapter:one"`, non-adjacent book chapter placement, merged/aliased refs in `read`/`check`/`remove`).

**What I could not check:**
- Live LLM trials (including Sumeet's own models, which the report explicitly notes remain open for mission criterion 3) and headless Chrome `bun run check:undo`.

The implementation is clean and meets the goal and Ready-for-review criteria, aside from three localized, unambiguous input-handling bugs in `write-schema.ts` and `write.ts` (Findings 1–3 below) that can be fixed directly with unit tests and merged without a second review round.

## Finding 1: Important: `idOf` silently creates malformed double-prefixed or whitespace IDs

Recommendation: fix now

In `app/src/story/write-schema.ts` (`idOf`, lines 55–64), a prefix before `:` is only rejected when `NAMES.has(prefix)`. Any other `prefix:id` — such as `person:mara`, `group:bellmen`, `place:cove`, `location:tower`, `character:mara`, or `question:who` (which match `actor.kind`, `entity.kind`, and the mission draft's original names) — falls through to `const id = text` and is accepted as a literal ID containing a colon. Likewise, spaces in a new record's `ref` (e.g. `"Mara Vance"` or `"The wall is broken"`) are accepted when creating records, even though `Draft.absent` treats whitespace as "not a ref", `search` outputs refs inline, and `inspect.ts` (`listedRef`) assumes IDs have no surrounding whitespace.

Reproduced against `WRITE.parse` + `planWrite`:
- `actors: [{ ref: "person:mara", name: "Mara", kind: "person" }]` and `entities: [{ ref: "place:cove", name: "Cove", kind: "place" }]` succeed and create `actor:person:mara` and `entity:place:cove`.
- `actors: [{ ref: "Mara Vance", name: "Mara Vance", kind: "person" }]` succeeds and creates `actor:Mara Vance`.
- In single-kind link fields, `actors: ["person:mara"]` reports `actor:person:mara does not exist` instead of saying the prefix is wrong.

**Condition:** In `idOf`, reject any `colon !== -1 && prefix !== wanted` with `must be ${wanted}:id, not "${text}"` (a legacy ID that genuinely contained a colon still works when passed as `${wanted}:${id}`), and reject IDs containing whitespace (`/\s/.test(id)`) with an actionable message. Keep the JSON Schema unchanged so definitions stay under 6,000 tokens. Add unit tests in `app/src/story/write.test.ts`.

## Finding 2: Important: `after` treats `""` as `"start"` and mangles wrong-kind refs

Recommendation: fix now

In `app/src/story/write-schema.ts` (`after`, lines 132–133, 294, 300, 310) and `app/src/story/write.ts` (`siblingId`, `placeHeading`, `placeWritten`):

1. `write`'s tool description tells the model `"" clears a field`, but passing `after: ""` on a scene, chapter, or book returns `undefined` from `siblingId` while `given.after !== undefined` remains true (`write.ts:1221`, `write.ts:1308`), silently moving the record to the very start (`"start"`) of its chapter, book, or manuscript. Reproduced for both scenes (`[b, a]`) and chapters (`[two, one]`).
2. Because `after` uses plain `string(...)` rather than validating prefixes like `idOf(kind)`, passing a wrong-kind ref such as `scenes: [{ ref: "scene:b", title: "B", after: "chapter:one" }]` produces the misleading refusal `scenes[1].after: scene:chapter:one does not exist. Add it in the same call, or correct the ref.` instead of saying it must be a scene ref or `"start"`.

**Condition:** Parse `after` in `write-schema.ts` with `convert(string(...), ...)` (keeping the existing JSON Schema description so token count does not increase) so that `"start"` passes through, `""` is refused (or explained as not clearable: must be `${kind}:id` or `"start"`), and non-`"start"` values are validated with `idOf(kind)`. Add unit tests in `app/src/story/write.test.ts`.

## Finding 3: Important: `remove` silently succeeds as a no-op on a merged/aliased ref

Recommendation: fix now

In `app/src/story/write.ts` (`planRemove`, lines 1941–1975), `known` checks `refExists(draft.active, target as Ref)` (which does not resolve aliases), so a merged/aliased ref like `actor:entry-doc-mara` (present in `lighthouse.story.json` and supported by `write` and `editProse`) is not in `there`. The missing-ref branch then calls `draft.one(path, target.kind, target.id)`, which resolves the alias via `draft.current`, finds `actor:mara` exists, records no issue, and hits `continue` without emitting a remove command.

Reproduced against `lighthouse.story.json`: `runCoAuthorTool` with `remove({ refs: ["actor:entry-doc-mara"] })` returns `ok: true` with `"Nothing changed: it already says that."` and leaves `actor:mara` intact.

**Condition:** In `planRemove`, handle aliased refs explicitly instead of returning a silent no-op — e.g. fail at `path` telling the model `${text} was merged into ${canonical}; pass ${canonical} instead` (which also keeps `co-author-tools.ts`'s `prepareRemoval` aligned with the ID actually removed). Add a unit test in `app/src/story/write.test.ts`.

## Finding 4: Useful: `placeHeading` does not verify chapter adjacency across non-adjacent books

Recommendation: defer
Dropped by c932b11b-bcb7-4e7a-bc88-f7e897f0783c: Taken into worldcrafter-00g1, which lists it

In `app/src/story/write.ts` (`placeHeading`, lines 1210–1220), moving a chapter with `book: "book:three", after: "chapter:c1"` where `chapter:c1` is the last chapter of `book:one` (with `book:two` in between) sets `first = true` and silently places the chapter at the start of `book:three`, whereas `placeWritten` for scenes verifies `order[order.indexOf(id) - 1] === sibling` and refuses conflicting placement. Reproduced on a three-book story. Checking book/chapter order adjacency in `placeHeading` would make chapter placement match scene placement.

## Finding 5: Useful: `services.ts` unsaved-article-draft guard for `editProse` has no test

Recommendation: defer
Dropped by c932b11b-bcb7-4e7a-bc88-f7e897f0783c: Taken into worldcrafter-00g1, which lists it

As noted in the item report, the new `starting !== undefined && isArticleSubject(starting) && articleDrafts.unsaved(starting)` check in `app/src/app/services.ts:156-158` is untested. Adding an integration test exercising `editProse` starting an article while an unsaved first draft exists in `articleDrafts` would protect that glue against regression.

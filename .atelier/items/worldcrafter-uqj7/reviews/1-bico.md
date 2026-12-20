---
schema: atelier.review
schema_version: 3
round: 1
commit: 2eb82ad980834e11f519243c3846ff96553a6050
reviewers:
- thread:delegated-task:command%3Amcp%3A38ab21ea-325e-404d-93cf-3df792442ee4%3Adelegate-task%3A76332ab2-0093-4abb-b728-eb9ab75a8e43
model: gemini-4-neon
verdict: changes
created_at: 2026-12-20T09:00:08.797Z
---

## Summary

Reviewed the full submitted diff (`master...2eb82ad980834e11f519243c3846ff96553a6050`, 30 files) against the three Done when items in `.atelier/items/worldcrafter-uqj7/item.md`, the design rules in `.atelier/missions/worldcrafter-o2wm/decisions.md` and `docs/rebuild/authored-metadata.md`, and surrounding callers (`app/src/app/world.ts`, `app/src/app/gloss.tsx`, `app/src/app/sources-model.ts`, `app/src/app/sources.tsx`, `app/src/app/bible.ts`, `app/src/app/manuscript.ts`, `app/src/app/manuscript-plan.tsx`, `app/src/app/article-drafts.ts`, `app/src/story/edit-report.ts`, `app/src/story/wiki.ts`).

Verified locally:
- Ran `bun run check` in `app`: `tsc --noEmit`, Biome (`349` files), and `2,295` tests across `123` files all passed.
- Verified `atelier check` passed and pinned compatibility fixtures under `app/src/storage/fixtures/` are untouched.
- Checked round-tripping of world/book craft metadata, folder metadata, article/scene metadata, and authored timestamps through JSON, storage records, memory/IndexedDB adapters, and world export/import; checked CLI commands, agent tool schemas, `render --section craft`, `show`, `wiki`, Wiki folder default-kind suggestion, bookkeeping targeting article summary while retaining notes, duplicate reconciliation (`reconcileArticles`), legacy alias spellings, and explicit mutation timestamps including move-reordering and zero-churn no-op/legacy/pristine paths.
- Reproduced an authored-alias gap in editor mention marking and prose-link suggestions directly against the submitted code using `bun -e` (Finding 1).

Not verified: live browser interaction or cross-device sync (out of scope for local synthetic review).

### Sizing

- **Complexity:** medium — introduces a shared optional-metadata schema (`metadata.ts`), five typed metadata commands across core/CLI/agent tools, and a shared explicit-timestamp stamping pass (`authoring.ts`) touching storage, context, bookkeeping, and Wiki tree defaults.
- **Value:** high — the mission outcome requires preserving optional craft, folder, article, and scene metadata through typed commands without setup forms, moving bookkeeping to article summaries while keeping notes, and establishing zero-churn authored timestamps before Trash and later UI pages land.
- **Risk of merging it:** medium — reaches storage records, JSON backups, CLI, agent tools, and context/editor consumers; issues are localized and reversible, though leaving authored aliases out of existing mention/suggestion consumers misleads writers and contradicts `PRODUCT.md`.

The scope fits the goal and mission boundaries: no identity semantics for `worldcrafter-54d6`, no automatic annotation subsystem from `worldcrafter-eh1z`, and no setup forms, Scratchpad, Trash, or overview pages. No shrink or reject finding is warranted.

## Finding 1: Important: Authored article aliases are ignored by editor mention marking and prose-link suggestions despite `PRODUCT.md`

Recommendation: fix now

This commit updates `PRODUCT.md:70` to claim:

> Legacy world entries are moved into the bible once, when an older world opens, and their aliases continue to mark mentions alongside authored article aliases.

However, only generation context (`app/src/context/gather.ts:303-310`) reads `article.aliases`. The two existing UI consumers that already combine article names with `legacyAliases` still ignore authored article aliases:

1. `entryNames()` in `app/src/app/world.ts:98-117` (used by `app/src/app/gloss.tsx:159` to mark mentions in the editor sheet) emits only `[name, ...(aliases.get(documentId) ?? [])]`, and its doc comment at `app/src/app/world.ts:72-73` still says `"The bible keeps no aliases yet"`.
2. `listWikiArticles()` in `app/src/app/sources-model.ts:333-372` (used by `detectProseSuggestions()` in `app/src/app/sources.tsx:188,213`, whose comment states `"using the same findMentions matcher as generation context"`) computes `mergeAliases(legacy, extracted, name)` from `legacyAliases`, `notes`, and `facts`, ignoring `a.aliases`, `o.aliases`, and `e.aliases`.

Reproduced directly against the submitted code:
1. Create `actor:mara` named `"Mara Voss"` and run `setArticleMetadata({ ref: { kind: "actor", id: "mara" }, aliases: ["The Keeper", "Mare"] })`.
2. `entryNames(story)` returns only `[{ entryId: "actor:mara", name: "Mara Voss" }]`, so `mentions("The Keeper spoke to Mare at dawn.", entryNames(story))` returns `[]`.
3. `listWikiArticles(story)[0].aliases` returns `[]`, so `detectProseSuggestions(story, "doc-scene-1", "The Keeper spoke to Mare at dawn.")` returns `[]`.

In normal use, a writer or agent who sets `aliases` through `setArticleMetadata` will see generation context match those aliases while the editor's mentions layer and the Sources panel's prose suggestions miss them, directly contradicting `PRODUCT.md:70`. Neither consumer introduces new automatic annotation machinery from `worldcrafter-eh1z`; both already exist and already merge `legacyAliases`.

Fix: include each article's authored `aliases` alongside `legacyAliases` in `entryNames()` (`app/src/app/world.ts`) and `listWikiArticles()` (`app/src/app/sources-model.ts`), update the stale comment in `app/src/app/world.ts`, and add regression tests for both (or, if editor mention marking is deliberately left to `worldcrafter-eh1z`, correct `PRODUCT.md:70` so it does not claim mentions already mark authored aliases while still wiring `listWikiArticles()` to match `context/gather.ts`).

## Finding 2: Useful: Chapter types and validation accept book-only `CraftMetadata` fields

Recommendation: defer
Dropped by mcp:8a68f758-f2c4-4115-a4b8-de1ef162f891: Fixed in bc2c1dd. Only Book carries craft metadata. The reader rejects those fields on chapters and metadata.test.ts covers this. Review 2-zjte verified the fix.

`app/src/story/containers.ts:6-21` intersects `CraftMetadata` onto `Container` (which `Chapter` inherits via `Container & { bookId?: string }`), and `checkContainer()` in `app/src/story/story.ts:850-910` accepts `CRAFT_FIELDS` on both books and chapters (`chapter = true`). However, `setBookMetadata`, `render --section craft`, and `docs/rebuild/authored-metadata.md` define `summary`, `genre`, `style`, `tense`, `pov`, and `eraNotes` solely for the world and books (chapters already carry `synopsis`, `notes`, `status`, and `wordTarget`). Narrowing `CraftMetadata` to `Book` (`Book = Container & CraftMetadata`, omitting `CRAFT_FIELDS` in `checkContainer` when `chapter` is true) would keep the persisted schema aligned with the documented contract.

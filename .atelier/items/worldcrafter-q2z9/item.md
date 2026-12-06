---
schema: atelier.item
schema_version: 3
id: worldcrafter-q2z9
title: Migrate ?demo seed and docs (PRODUCT.md, story-model.md) to the unified World/Story model
status: in_review
mission: worldcrafter-ux8o
labels:
- docs
- demo
priority: medium
blocked_by:
- worldcrafter-htym
- worldcrafter-xwae
- worldcrafter-v21q
- worldcrafter-okua
implementers:
- thread:delegated-task:command%3Amcp%3Aeae8fa7f-1645-4a6b-9aee-0a7f334d7bc8%3Adelegate-task%3A678423ef-35f4-45d6-b2ef-da659473b913
ready: null
trivial: null
caused_by: null
created_at: 2026-12-06T06:47:21.457174648Z
---

## Goal

Bring `?demo` (`app/src/demo/ninefold.ts`) and the product/model documentation (`PRODUCT.md`, `docs/rebuild/story-model.md`) onto the unified World Wiki + Story model so `?demo` exercises the exact same real-world code paths (starter folders, Wiki articles + Infoboxes, unified `Story.scenes` without legacy `runOutlineCommand` / `worldEntries`).

Owed to the Outcome: zero divergence between `?demo` and real worlds, and accurate docs reflecting the Diegetic (World) vs. Narrative (Story) split.

## Done when

- [x] `app/src/demo/ninefold.ts` seeds starter folders, Wiki articles, and unified bible scenes without calling legacy `runOutlineCommand` or creating legacy `worldEntries`.
- [x] `PRODUCT.md` and `docs/rebuild/story-model.md` document the World (Diegetic Wiki + Infobox) vs. Story (Narrative telling) boundary and retire the undecided note at `PRODUCT.md:68`.
- [x] `cd app && bun run check` passes.

## Lead notes

- Do not push to origin and do not deploy. After `atelier merge`, leave `master` unpushed: skip the `git push origin master` that `AGENTS.md` describes. The mission's Authority withholds pushes until Sumeet gives a go-ahead.
- Once `worldcrafter-okua` and `worldcrafter-v21q` have landed, nothing in the app should read the legacy `worldIndex` service (`app/src/app/services.ts`, `app/src/app/hooks.tsx`). Remove it here if so; keep the storage readers the migration uses.

## Scope

In: `app/src/demo/ninefold.ts`, `PRODUCT.md`, `docs/rebuild/story-model.md`, and demo tests. Out: deleting unused legacy storage migration readers (kept for backward-compatible loading of old backups).

## Report

`?demo` is now built the way a real world is: nothing goes into the legacy outline, timeline or world entries, and mention marks read the bible. Commit `84f42a5`.

- **Seed** (`app/src/demo/ninefold.ts`). It saves the scenes' prose documents and the bible (`ninefold-story.ts`, whose scenes already carry telling order, book and chapter), then runs `prepareWiki` for the starter folders. The Salt Gate is added with `addEntity` and lands in Places through `defaultFolder`. The bible's three actors and two objects are filed with `fileArticle`, because they existed before the folders. Ardelia's, Aldric's and the Salt Gate's prose is written with `addArticleDocument`, the Article sheet's path, under the same document IDs as before (`entry-ardelia` and so on). `runOutlineCommand`, `attachEntry` and the legacy timeline commands are gone, along with each scene's `when` and `position()`. Story time now comes only from the bible, which already placed every scene except 2.1 *Ardelia*. That scene now shows no time, as an unplaced scene in a real world would (`bible.test.ts` already uses it as the unplaced example). The demo's seeded request now includes the bible packet, as `generator.ts` builds it. The demo opens Ardelia's Article sheet (`sheet:world/actor:ardelia`) beside 4.2 instead of her bare document.
- **`worldIndex` removed** (lead note). It was still read in two places, so I moved both onto the bible. Mentions in the gloss come from `entryNames(story)` in `app/src/app/world.ts`, which lists every actor's, object's and entity's name, keyed by its document or ref. The tab strip's `World › <kind>` crumb comes from `articleOfDocument` and `articleKindLabel` (the inspector's `kindLabel`, now exported). `WorldIndex`, `EntrySummary`, `createWorldIndex`, the service and `main.tsx`'s refresh subscription are gone. `createAppWorldStore` and the storage readers stay for migration and `gatherWorldContext`.
- **Docs.** In `docs/rebuild/story-model.md`, the Records section opens with the World (diegetic: articles, Infobox, facts, events, knowledge) versus Story (narrative: scenes, telling order, what a scene does to the reader) boundary. It also states that nothing writes legacy records, describes how the demo is seeded, and corrects why `world/`, `outline/` and `time/` remain. In `PRODUCT.md`, the Operating Context describes the two sides, the terminology adds *article* and *scene*, and the Undecided note is replaced by the settled rule.
- **Tests.** The new `app/src/demo/ninefold.test.ts` checks that the outline, timeline and world entry collections are empty, that the starter folders exist with the demo's articles filed in People, Places and Objects, and that every stored document is an article's or a scene's prose. `layers.test.tsx` now expects the bible's mentions: "the Salt Gate", "the sealed door" and "Kesh" ×3. The writer's-note check reads runs, because "Kesh" inside the note is now a mention too. `cd app && bun run check`: 1925 pass, 0 fail. The logged "disk is full" error comes from an existing test's deliberate failure.

Things to weigh in review:
- **Mentions lost their short names.** The bible keeps no aliases, so a bare "Ardelia" or "Aldric" isn't marked any more. Kesh, a bible actor with no legacy entry, now is. This applies to real worlds too, which since worldcrafter-okua and worldcrafter-v21q have had no mentions at all for new articles. Aliases on articles belong to recognition (`worldcrafter-eh1z`).
- **Demo fixture note.** The demo's "New entry: Kesh isn't in the world yet" suggestion contradicted the bible, which has him. It now reads "New article: Kesh speaks here but has no article yet."
- I didn't look at the demo in a browser, because the repo forbids a dev server here.

### Round 2

- **Aliases (1-0lnp.1).** The finding holds: a migrated entry's stored alias stopped marking its article. Mentions now take each article's name plus the legacy aliases of the document it links. `loadLegacyAliases` in `app/src/app/world.ts` reads them once when a world opens and exposes them as `services.legacyAliases`; nothing writes legacy entries any more. This is a stopgap until bible articles carry aliases (`worldcrafter-eh1z`). A new regression in `world.test.ts` attaches a legacy person with alias "Ardelia", runs `prepareWiki`, and checks that "Ardelia" and "Ardelia Vane" both mark the migrated article. The demo has no legacy entries, so its mentions are unchanged from round 1.
- **PRODUCT.md (1-0lnp.2).** The finding holds: no outline migration exists. The sentence now says that only world entries are migrated, that the legacy outline and timeline are still read by chronology and generation for older worlds, and that nothing new is written to either. `story-model.md` mentions the alias read.
- 1-0lnp.3 (Kesh's labels) is deferred as recommended and left unchanged.

`cd app && bun run check`: 1926 pass, 0 fail.

### Responses

- 1-0lnp.1: fixed in 8ebe132ae56e1a5fd74a0d6100c1eb05cc38cdd0
- 1-0lnp.2: fixed in 8ebe132ae56e1a5fd74a0d6100c1eb05cc38cdd0

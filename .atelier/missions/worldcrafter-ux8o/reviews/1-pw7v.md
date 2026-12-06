---
schema: atelier.review
schema_version: 3
round: 1
commit: 6745c66de9dffb2759ab7ac11eff03e82327820a
reviewers:
- thread:delegated-task:command%3Amcp%3Ac9187672-ffc6-4a59-b830-4feed80ea78f%3Adelegate-task%3Adf8cd898-a667-442b-8b2d-2ed284f70b3d
model: claude-opus-5-5
verdict: changes
created_at: 2026-12-06T06:50:40.365486413Z
---


## Summary

I read the mission, `architecture.md`, `decisions.md`, the five items and `docs/shaping/world-ontology.md` at 6745c66, and checked their claims against the code: `app/src/story/story.ts` (`RefKind`, `Scene`, `Story`), `app/src/story/store.ts`, `app/src/storage/types.ts`, `app/src/storage/world-file.ts`, `app/src/storage/indexeddb.ts`, `app/src/app/main.tsx`, `app/src/app/manuscript.ts`, `app/src/app/rail.tsx`, `app/src/layers/bible.ts`, `app/src/demo/ninefold.ts` and `ninefold-story.ts`, `PRODUCT.md:68`, and the `worldcrafter-eh1z` item. I also read the proposed mission `worldcrafter-ejbb` on its own branch (`worldcrafter-ejbb` at 74a4f14), because this plan hands work to it.

The seams the Why names are real: `manuscript.ts:3,79` reads `loadOutline`, `main.tsx:50` gives real worlds an empty `createLayerSource()`, `ninefold.ts:462-482` calls `runOutlineCommand`, `RefKind` has no non-actor world kinds, and `PRODUCT.md:68` is the undecided note. The demo already seeds `Story.scenes` with `documentId`s, so running `xwae` before `q2z9` does not break `?demo`. `StorageAdapter.batch` already takes `saveDocument` and `saveStoryRecord` together, so `xwae`'s atomic scene creation is reachable.

The direction matches the settled calls in `world-ontology.md`. The problems are in what the plan says a person can do at the end, in criteria that cannot be checked as written, and in a migration the architecture promises but no item owns.

I did not run `bun run check` (a plan review changes no code), and I could not confirm the starter-folder list with Sumeet: `world-ontology.md` settles "pre-created starter folders" without listing them, and `decisions.md` gives the list as settled.

## Finding 1: The Outcome promises a human-usable Wiki, but no item in this mission lets a person browse or create folders or non-actor articles
Recommendation: fix now

The Outcome says worldbuilding "lives in a real Wiki with arbitrary nested folders" and that "both human and Story Agent operate on the same typed Wiki/folder/entity commands". No item here gives a person a way to do that:

- `htym` builds the records and `9tvf` the agent tools.
- `v21q` builds the article sheet once an entity is open. Its scope puts the "sidebar tree" out.
- `htym`, `9tvf` and `v21q` all hand the tree to `worldcrafter-ejbb`. That mission is only proposed, on its own branch, and its item `worldcrafter-vv7s` ("Wiki folders and articles can be created, renamed, and moved in a real (non-demo) world") is blocked only by `oo8z` and `of0g`, not by `htym`.

At the end of this mission, a writer in a real world cannot create a folder, a place or a culture, and cannot find one the agent made. Today's World rail (`rail.tsx:454-500`) lists `worldEntries`, not the new records, and the Cast inspector lists only actors. That breaks the shaping no-go "No uncreatable or demo-only World entries" for as long as `ejbb` has not landed. It also leaves `v21q`'s "Any World entity opens as a Wiki Article sheet" with no way in for non-actor entities.

Fix one of two ways:
- Narrow the Outcome and the "Not proven" line so they say plainly that human folder and article creation and browsing land in `ejbb`/`vv7s`, and say what a real-world writer can do when this mission ends.
- Or add a minimal entry point here, such as a flat World list with a "New article" action, that `ejbb` later replaces.

Either way, `vv7s` should be blocked by `htym`. That change belongs to `ejbb`'s plan.

## Finding 2: The architecture promises a `worldEntries` migration that no item owns or checks
Recommendation: fix now

`architecture.md` §1 says "Existing `worldEntries` in v1/v2 world files or IndexedDB databases migrate cleanly on load/import into unified entities + folders rather than creating duplicate records", and shaping default D1 retires the split. No item's Done-when asks for that migration:

- `htym` asks only that old files and stores "load without data loss". Leaving `worldEntries` untouched in their own collection already satisfies that.
- `q2z9` only stops the demo from writing them.
- No item retires the rail's World section (`rail.tsx:454-500`). That section reads `worldEntries`, so the old model stays visible beside the new one.

The mission can finish with two world models still in place, which is the problem it exists to remove. Fix by giving one item (most naturally `htym`) a Done-when line covering two things: migrating `worldEntries` plus their documents into unified entities, idempotently on load and import, and retiring the reader that lists them. Or, if real worlds never hold `worldEntries` (R4 says only `?demo` fills them), drop the claim from `architecture.md` and say in one line why no migration is needed.

## Finding 3: "Existing v1/v2 world files and IndexedDB databases" names the wrong versions
Recommendation: fix now

The mission's first success criterion, `htym`'s fifth Done-when line and `architecture.md` all say v1/v2. `world-file.ts:60` has `WORLD_FILE_VERSION = 3`, which added `talkRecords`, and `indexeddb.ts:38` has `DB_VERSION = 5`. Read literally, the criterion leaves out the version-3 files and version-5 databases that every current user holds, which are the ones most likely to be loaded. It should name every file version this build reads (1 to 3) and every database version up to the current one (5).

## Finding 4: Starter folders are seeded "on new world creation", but the app has no world creation, and the plan does not say whether the one real world gets them
Recommendation: fix now

`main.tsx:21` has a single world, `WORLD_ID = "default"` ("worlds as a list come with world management"), and nothing marks a world as new. `architecture.md` seeds only "when a fresh world has no folders and no entities yet". So Sumeet's existing world, which already has documents and possibly bible records, never gets starter folders, and its actors sit at the root. That conflicts with the Outcome's "pre-seeded with starter folders on world creation", read as what real worlds get.

`htym` also requires "not re-seeding after user deletion". That needs a persisted marker the plan does not mention. Without one, deleting every folder makes the world look fresh again.

Before `htym` starts, the plan should say:
- what triggers seeding: first open of an empty store, or a one-time marker;
- whether existing non-empty worlds get starter folders once.

The marker's shape and how seeding behaves under sync are for `htym` (see Finding 8).

## Finding 5: Paragraph-level "In the Manuscript" jumps overlap the out-of-scope `eh1z`, so the criterion cannot be checked
Recommendation: fix now

The `v21q` success criterion requires backlinks "jumping to scenes/paragraphs where the entity or its atomic `Fact`s appear". `architecture.md` §3 adds "matching prose block ID when the scene prose names it". Bible links (`Scene` `reveals`/`plants`/... in `story.ts:165-192`) are scene-level and carry no block anchor. The only way to find "the paragraph that names it" is to scan prose for names, which is `worldcrafter-eh1z`, and the mission declares that out of scope. `htym`'s `entityBacklinks` Done-when quietly drops the block ID, and `v21q` hedges with "when matched".

So it is unclear whether a scene-level jump passes the criterion. Decide one of:
- backlinks are scene-level in this mission, and paragraph jumps come with `eh1z`;
- or a stated naive exact-name rule is in scope, with the line drawn against `eh1z`.

Then make the criterion, `htym`'s Done-when and `architecture.md` §3 agree.

## Finding 6: `v21q`'s Done-when leaves out Infobox edits that its success criterion requires
Recommendation: fix now

The success criterion says the Infobox shows facets "with direct edits via `commands.ts`". `v21q`'s Done-when says only "a compact Infobox showing its structured facets". An implementer who ticks every Done-when line can ship a read-only Infobox and still fail the mission criterion. Add the edit line to `v21q`'s Done-when, or drop it from the criterion. The item's "checklist to be refined" note does not cover a mismatch that already exists.

## Finding 7: Older builds refuse a whole story that holds a record kind they don't know
Recommendation: defer

`storyFromRecords` (`story/store.ts:227-229`) returns `invalid_story` for any unknown `record.kind`. Once a device on the new build saves a folder or non-actor entity record and sync delivers it, a device still running an older build (a cached tab, a phone not yet reloaded) cannot load the world's story at all. The sync wire is unchanged, so this does not break the out-of-scope promise as worded, but it is the same failure seen from the other device. This is for `htym`: decide whether old builds should skip unknown kinds (that would need shipping first) or whether a forced reload is acceptable for a single-user app, and record which.

## Finding 8: Starter-folder IDs and seeding under sync can produce duplicates
Recommendation: defer

If two devices each open an empty world and seed starter folders with fresh IDs, sync merges them into two of each folder. This concerns `htym`'s mechanism: deterministic starter IDs such as `folder/people`, or seeding only on the writer. It needs a test in `htym`'s storage or sync coverage.

## Finding 9: Where entities without a starter folder land is unstated
Recommendation: defer

The starter folders are `People, Organizations, Places, Cultures, Magic, Objects, History`. `technology`, `natural_law`, `species` and `note` have no folder, and `History` matches no entity kind, since events are `Event` records rather than articles. Which folder a new entity of each kind defaults to, for the human and for the agent, belongs to `9tvf` and `v21q`, and should be the same rule in both so they don't diverge.

## Finding 10: `9tvf` has agent tools create Plate documents, which the story tools do not reach today
Recommendation: defer

`9tvf` asks for tools that "link/create a Plate prose article (`documentId`)". Story tools work on the story store, while documents live in the `documents` collection behind the workspace. Whether an agent-created article writes a `StoredDocument` in the same batch as the entity, and what its initial content is, belongs to `9tvf`.

## Finding 11: `docs/shaping/demiurge-ux.md`, cited in the Why, is not on this branch
Recommendation: no action

The mission's Why cites `docs/shaping/demiurge-ux.md`. That file exists only on the `worldcrafter-ejbb` branch and untracked in the main checkout, so the reference dangles if this plan merges first. This is harmless once `ejbb`'s plan lands, and noted only so the lead knows.

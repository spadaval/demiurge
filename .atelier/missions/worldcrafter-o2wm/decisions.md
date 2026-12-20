# How to keep old worlds readable

## A rename survives a checkout

Keep a device-local registry in a dedicated IndexedDB database outside the world database namespace. Key each row by an immutable ID. Use `default` in place and allocate new IDs with `crypto.randomUUID()`. Keep the display name on that row. A name in Story would change on checkout. A localStorage list risks lost updates from concurrent tabs. A store in each world would require upgrading every database and relying on browser database enumeration to find worlds.

The registry cannot commit across databases. Record creation intent first, initialize or import under the world's writer lock, then mark ready. Keep interrupted rows discoverable for recovery without silently repeating an import. Only initial registration can adopt an unregistered default database. Make it safe to resume after interruption. On a fresh device create the default once.

`storage/indexeddb.ts` currently creates on open, and `workspace/connection.ts` reopens after a storage failure. Refuse creation on reopen, including revision storage. Surface missing storage and offer recovery without seeding an empty replacement. A stale or unknown URL must never pick another writable world.

## A switch cannot replay another world's checkout

Resolve an explicit world before taking the lock. Bind the one-shot checkout in `app/history-session.ts` to that ID. Keep main and draft tabs scoped as before. Never copy provider keys. Use the same flush and guards as updates, checking again after async saves. Give removal and restore durable registry states. Keep all world data and history. JSON files exclude Git history, so a JSON export cannot justify purge. Existing bundle import continues to add drafts.

## Planning must preserve reader knowledge

`app/manuscript.ts` filters scenes before grouping them. Derive a pure migration in the story reader after `story/store.ts` has reconstructed the entire telling order. A new contiguous book run gets a distinct stable ID, as does each chapter run within it. Derive migration IDs from a namespaced first scene ID, persist them and never recompute after edits. Grouping globally by title would move identically titled runs across intervening scenes.

Leave missing membership unset. A chapter can exist without a book. A scene can belong directly to a book or sit at the root. Preserve these positions without inventing titles. Store sibling placement for empty containers relative to their neighbors. Apply changes to membership and affected scene ranges in one command. Only Story.scenes supplies telling order. Test the same case with empty, planned and written rows.

## Keep ownership separate from visibility

Use one owned Plate document for the Scratchpad. A text field on Story would require separate autosave and expose raw ideas to consumers of the whole bible. Commit the document and its owner reference together like `addArticleDocument` in `story/store.ts`. Both collections already participate in JSON, revision history and sync. Treat partial arrivals and failed loads as unknown ownership. Derive loose documents only after ownership is known. Block direct routes, stale tabs and request builders from sending the Scratchpad as ordinary prose.

Keep trashed records, membership, references and document links in the canonical data. Mark removal by typed identity, including loose document IDs. Deleting a record first would sever the links needed for restore. Filter at the shared active view and command boundaries. Check legacy fallback paths in `context/gather.ts` as well as direct lookups, so hiding an article cannot resurrect a legacy match. Preserve trashed data in lossless backups and test that restoration never creates duplicate owners.

Create the Scratchpad on first edit. Reserve the fixed ID `demiurge:world-scratchpad` across devices and quarantine it from generic document surfaces even before its owner arrives. Refuse to claim pre-existing unrelated content or overwrite it on collision. Reserve its identity against conflicting ownership without reusing existing legacy prose. Test independent offline creation and the document conflict snapshot in `sync/client.ts`. The lighthouse scene `confession` in chapter `Ashore` exercises chapter membership without a book. When an owner is in Trash, reserve its IDs and distinguish suspended references from missing ones in continuity checks. Flush and close open prose before removal or refuse the operation.

## Compatibility evidence before the schema changes

On the app at `936ca4a`, `bun run check` passed TypeScript, Biome and 2,175 tests in 113 files. The synthetic trial used lighthouse, inserted a planned scene called Quiet after Arrival, saved its documents and bible, and included a legacy outline with an empty chapter and a timeline. Both adapters read version 1, 2 and 3 world files and returned the same current export. Git verified a complete bundle. Importing that bundle as a draft kept Main intact and restoring its checkpoint returned the same records. Preserve these inputs in the first item to catch changes that would break old files even when a new writer and reader agree.

## Which world opens

Resolve `?world=<id>` only against active registry rows. Reject duplicate, malformed, missing or removed explicit IDs without opening a fallback. A bare launch opens the last active selection, then active default, otherwise a chooser with restore and create. Keep old unscoped document links bound to default. Never revive a removed default during bootstrap. Pin the resolved ID in the URL so another tab cannot retarget a reload.

On 20 December the owner settled worldcrafter-58ir. Once worlds can switch, every JSON import creates its own world. Even an empty current world is off limits. The writer can separately remove the old one. Combining files with existing content is out of scope. Keep the original URL only as a return address. Before leaving for `?import`, guard and flush just as for switching. Open no source storage on the import page. Validate before allocating a fresh ID, take only that destination lock and restore to fresh storage. Never interpret a supplied ID as the destination. Keep the adapter's empty-store check as defense against collisions. A read-only source does not prevent creating a separate world. Refuse import if the target cannot be locked.

## Persist migration once

Story v2 is the marker, including when every container was subsequently removed. Keep world file v3 because the outer records stay unchanged. Accept Story v1 on read, including CLI and old history. Derive IDs without writes. Persist the marker, membership and container records together through the serialized writer preparation batch alongside prepareWiki, or on the first CLI save. No writes from readers or history validation. Compare pristine starter data to the same v2 seed where still needed. Never treat partial sync as authority to erase a missing parent.

Write IDs only after migration. Keep the legacy setSceneChapter interface by reusing the matching current or adjacent run and otherwise creating a distinct run. Clear absent memberships. Refuse edits that split an existing container and explain how to move instead. addSceneWithDocument inherits the last scene's membership. A positional moveScene retains membership only when the result stays contiguous and ordered. Otherwise require an explicit move with destination membership and index in the same command.

## Commands own the complete story

Keep canonical records for persistence and mutation. Use one activeStory projection at read boundaries for UI, queries, learning, context and agent tools. Exclude removed records and suspend dependent edges in the projection only. Never save that projection. Reject ID reuse and commands targeting removed records except restore. Make existing removeScene, removeActor, removeObject and removeEntity invoke recoverable removal, including the Wiki action. For loose documents, block new opens while flushing and closing workspace sessions. Validate existence and absence of any owner under the serialized storage command before marking or restoring. A failed save leaves the document accessible.

For authored world metadata, books, chapters, scenes, folders and articles, stamp optional createdAt on creation and updatedAt on material edits from an explicit command time shared by CLI, UI and agent. Leave unknown historic creation times absent. Never stamp seeds, migration, reads or no-ops. Keep physical sync timestamps separate. Test that a second save writes nothing.

## Compatibility after the storage trials

The container migration alone keeps v3. Older readers could expose a private or removed document by opening its ordinary link, even after refusing the new story records. Write JSON and Git checkpoints at v4 when the Scratchpad owner or marked document exists and v5 while any Trash marker exists. Validate each checkpoint against its own manifest. Keep local writer selection and upgrades under the destination lock where Web Locks are available. IndexedDB v8 indexes story records by kind and keeps v6 and v7 writers from reopening upgraded storage. See [world selection and upgrades](../../../docs/rebuild/world-registry.md) and [checkpoint formats](../../../docs/rebuild/history.md).

A shared list lost one of two offline removals in both sync orders. Store one marker per typed identity. Preserve suspended links when editing active ones. For example, an actor removed from the active cast keeps their event roles until restored. The CLI and agent use the same command checks.

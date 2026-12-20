# How to keep old worlds readable

## A rename survives a checkout

Keep a device-local registry in a dedicated IndexedDB database outside the world database namespace. Key each row by an immutable ID. Use `default` in place and allocate new IDs with `crypto.randomUUID()`. Keep the display name on that row. A name in Story would change on checkout. A localStorage list risks lost updates from concurrent tabs. A store in each world would require upgrading every database and relying on browser database enumeration to find worlds.

The registry cannot commit across databases. Record creation intent first, initialize or import under the world's writer lock, then mark ready. Keep interrupted rows discoverable for recovery without silently repeating an import. Only initial registration can adopt an unregistered default database. Make it safe to resume after interruption. On a fresh device create the default once.

`storage/indexeddb.ts` currently creates on open, and `workspace/connection.ts` reopens after a storage failure. Refuse creation on reopen, including revision storage. Surface missing storage and offer recovery without seeding an empty replacement. A stale or unknown URL must never pick another writable world.

## A switch cannot replay another world's checkout

Resolve an explicit world before taking the lock. Bind the one-shot checkout in `app/history-session.ts` to that ID. Keep main and draft tabs scoped as before. Never copy provider keys. Use the same flush and guards as updates, checking again after async saves. Give removal and restore durable registry states. Keep all world data and history. JSON files exclude Git history, so a JSON export cannot justify purge. Existing bundle import continues to add drafts.

## Planning must preserve reader knowledge

`app/manuscript.ts` filters scenes before grouping them. Migrate in the story reader after `story/store.ts` has reconstructed the entire telling order. A new contiguous book run gets a distinct stable ID, as does each chapter run within it. Derive migration IDs from a namespaced first scene ID, persist them and never recompute after edits. Grouping globally by title would move identically titled runs across intervening scenes.

Leave missing membership unset. A chapter can exist without a book. A scene can belong directly to a book or sit at the root. Preserve these positions without inventing titles. Store sibling placement for empty containers relative to their neighbors. Apply changes to membership and affected scene ranges in one command. Only Story.scenes supplies telling order. Test the same case with empty, planned and written rows.

## Keep ownership separate from visibility

Use one owned Plate document for the Scratchpad. A text field on Story would require separate autosave and expose raw ideas to consumers of the whole bible. Commit the document and its owner reference together like `addArticleDocument` in `story/store.ts`. Both collections already participate in JSON, revision history and sync. Treat partial arrivals and failed loads as unknown ownership. Derive loose documents only after ownership is known. Block direct routes, stale tabs and request builders from sending the Scratchpad as ordinary prose.

Keep trashed records, membership, references and document links in the canonical data. Mark removal by typed identity, including loose document IDs. Deleting a record first would sever the links needed for restore. Filter at the shared active view and command boundaries. Check legacy fallback paths in `context/gather.ts` as well as direct lookups, so hiding an article cannot resurrect a legacy match. Preserve trashed data in lossless backups and test that restoration never creates duplicate owners.

Create the Scratchpad lazily so a fresh world remains eligible for import. Reserve its identity against conflicting ownership without reusing existing legacy prose. Test independent offline creation and the document conflict snapshot in `sync/client.ts`. The lighthouse scene `confession` in chapter `Ashore` exercises chapter membership without a book. When an owner is in Trash, reserve its IDs and distinguish suspended references from missing ones in continuity checks. Flush and close open prose before removal or refuse the operation.

## Compatibility evidence before the schema changes

On the app at `936ca4a`, `bun run check` passed TypeScript, Biome and 2,175 tests in 113 files. The synthetic trial used lighthouse, inserted a planned scene called Quiet after Arrival, saved its documents and bible, and included a legacy outline with an empty chapter and a timeline. Both adapters read version 1, 2 and 3 world files and returned the same current export. Git verified a complete bundle. Importing that bundle as a draft kept Main intact and restoring its checkpoint returned the same records. Preserve these inputs in the first item to catch changes that would break old files even when a new writer and reader agree.

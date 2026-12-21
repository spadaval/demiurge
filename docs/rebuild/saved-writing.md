# One saved view for manuscript tools and Find

`readSavedWriting(storage)` in `app/src/manuscript/saved-view.ts` selects
current saved writing without opening editors or changing the world. It is
separate from the model-facing `sceneDocuments` and `storedProse` queries,
whose projections and behavior remain unchanged.

## Read boundary

`StorageAdapter.readWriting()` reads `storyRecords`, `documents` and
`worldEntries` together. IndexedDB uses one readonly transaction across
those three stores; memory clones all three synchronously. Values are
detached from storage. The read loads no snapshots, annotations, saved
requests, agent records, discussion transcripts or Git history. It adds no
store, schema version or durable index. It does read all current documents.

The connected adapter retries this entire read after reconnect, including
in a reader connection. A storage failure or invalid story returns an error
with no current selection. An invalid story's diagnostic is generic so it
cannot reveal a hidden record's fields. There is no last-success fallback.
Callers offer a fresh read and label the result as saved. This function
does not decide which of two asynchronously delivered reads is current.
The workspace service must reject obsolete results across edits, world or
version changes, and overlay live writing in its later item.

## Ownership before visibility

Every canonical scene and article claims its linked document before Trash
filtering. Actors, objects and entities are distinct owner kinds even when
their IDs match. More than one current owner disputes a document. No
disputed body is returned as a scene, article or loose draft.

A legacy WorldEntry is evidence by document ID, not an additional owner
when compatible. A recognized scene entry can accompany one scene. A
recognized non-scene entry can accompany one uniquely linked article.
The document link determines which article; a changed non-scene subtype
does not invent a second owner. Unknown kinds and scene/article kind
mismatches dispute the body. Migration markers alone claim nothing.
An entry with no current owner reserves its document and reports a legacy
claim, including when the document has not arrived. Reading never migrates
or repairs anything.

Authored article aliases remain with their active page. Legacy aliases are
added only for that article's unique compatible link, after validating the
entry with `parseEntryFacts`. A missing or invalid body does not erase valid
names. Malformed legacy metadata cannot supply aliases. Disputed, removed
and reserved bodies never supply legacy aliases. Record-ID redirects are
not authored aliases. Entry facts, article notes and other private metadata
are not part of the result.

The Scratchpad document ID is reserved even before its owner arrives.
Scratchpad purpose on any document reserves that body too. Trash document
markers, owner markers and their recorded document IDs hide bodies even
when the removed owner has not arrived. Explicitly trashed owners do not
appear. An otherwise active owner suppressed by another marker remains a
problem page, so a scene cannot disappear into an apparently complete
manuscript. Problems identify only the affected active page and its linked
document; they never list a hidden owner's title, identity or text.

## Results and completeness

`scenes` follows saved telling order, including plans and affected active
scenes. Durable book/chapter IDs preserve membership even with repeated
titles, direct book membership, unassigned scenes or disjoint container
runs. IDs, timestamps and container order never reorder prose. `pages`
contains those same scenes, book/chapter titles and synopses, Wiki folder
names and descriptions, active articles and genuinely loose drafts.
Container notes, book craft fields, Scratchpad and conversations are absent.

Each body's tagged state is `unlinked`, `ready` or `problem`. Unlinked
plans and validated empty documents are valid. Missing links, invalid
content, disputed claims, reserved writing and suppressed active scenes
have no body in the result. Ready trees retain their exact validated saved
content, which holds the active passage alternative and stored generation
status. Reader-visible projection and generation eligibility belong to the
[manuscript projection](manuscript-projection.md) and workspace items.

`manuscriptComplete` means no included active scene has an ownership or
read problem. It does not promise that generation is finished or that a
download is ready. `searchComplete` additionally requires no article,
loose-draft or unowned legacy-claim problem. An article-only or draft-only
problem leaves usable manuscript work complete. Consumers retain the
problems alongside usable pages, name affected active pages and withhold
incomplete totals or downloads as required by their own scope. Recheck
ownership before activating a later Find result.

## Fixtures and limits

`app/src/manuscript/fixtures/legacy-claims.ts` supplies populated ownership
before and after `prepareWiki` and JSON restore on both adapters. The
person retains its entry and article; the scene retains its compatible
scene entry; an unlinked scene entry stays reserved. A place entry on a
scene gains an entity during migration and remains disputed in both views.
All three pinned Lighthouse worlds have empty entries, and their linked
`doc-lamp` article is missing. Their manuscript is complete while Find is
incomplete. These old inputs and their backup formats remain unchanged.

Tests cover detached reads, a reader started during an uncommitted atomic
write, delayed delivery, failed reads and reconnects, readers, repeated IDs
in two worlds and exact JSON preservation. IndexedDB trials use
fake-indexeddb. Browser scheduling, live sync, UI refresh and live editor
overlays are not established by these tests.

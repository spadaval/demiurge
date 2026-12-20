# Durable books and chapters

Story v2 lets a book or chapter exist before its scenes. Each has an ID, title,
synopsis, notes, optional status and an optional nonnegative integer word target.
Titles can repeat or be blank. Renaming a container never changes its ID.
`Scene.bookId` and `Scene.chapterId` name membership; a chapter can have no book,
a scene can belong directly to a book, and a scene can belong to neither.

`Story.scenes` is the sole telling order. Populated containers must be contiguous.
Their order always comes from that array. Readers retain missing parent IDs when
sync has delivered children first; they never clear membership to repair a partial
arrival. A scene with a book or chapter ID can load before the Story v2
marker arrives. Explicit versions still reject mixed membership formats.
Commands reject unknown destinations and chapter/book mismatches.

## Empty placement

`beforeSceneId` places an empty book or chapter before a scene. Without
an anchor, it goes at the end of its parent. A chapter at the end of a
book keeps that position even if the next book moves. It never needs an
anchor in the next book. When a book has no scenes, its empty chapters
share its placement.

At the same boundary, `order` sorts empty siblings, with ID as the tie breaker.
If an anchor moves inside a sibling, placement follows the start of that
sibling. When scenes leave a book or are removed, empty chapters that
preceded them stay before the next scene in that book, or at its end.
Siblings keep their order even when a book or chapter loses its last scene.
Populated containers ignore `order`. Moving an empty container leaves scene order and
reader disclosure intact. Empty books cannot split a book or a root chapter.

## Shared commands

The CLI, agent and storage writer all use `StoryCommand`. Use `list book` or
`list chapter` to find an ID before editing. The agent's `list` tool takes the
same kind. The list includes empty containers, each chapter's parent and the
first scene of each populated run so repeated titles can be distinguished.

| Command | Behavior |
| --- | --- |
| `addBook`, `addChapter` | Create an empty container without placeholder scenes. Chapters take `bookId`, null for root. |
| `updateBook`, `updateChapter` | Change title, synopsis, notes, status or word target. Omitted fields stay as they were; null clears status or word target. |
| `moveBook` | Extract all its scenes and insert the range at `index`, with their memberships unchanged. |
| `moveChapter` | Extract its scenes, change their book membership with the chapter's, and insert the range at `index`. |
| `moveScene` | Move one scene. Omitted membership retains it only if containers remain contiguous. To change it, supply both `bookId` and `chapterId`, null to clear. |
| `setSceneChapter` | Compatibility interface accepting titles. Reuse a matching current or adjacent run; otherwise create a distinct container. Null clears membership. Refuse a split rather than silently moving scenes. |

Container move `index` is a zero-based insertion boundary after extracting its
scenes, including the end. Optional `order` places empty siblings sharing that
boundary. CLI `move-book` and `move-chapter` positions count from 1. CLI
`move-scene` uses `--book <id|none>` and `--chapter <id|none>` for explicit
membership; `set-scene-chapter` continues to accept titles.

The serialized storage writer commits affected scene records, membership,
container placement and `sceneOrder` together in one batch. A failed batch leaves
all of them unchanged. `addSceneWithDocument` inherits the final scene's IDs and
commits the new prose document and scene together.

## Migration and backups

Story v1 remains readable in the app, CLI, agent, checkpoint reader and bundle
validator. After reconstructing the complete telling order, each contiguous book
run gets `demiurge:legacy-book:<encoded first scene ID>` and each chapter run gets
`demiurge:legacy-chapter:<encoded first scene ID>`. Planned and unnamed scenes
participate. Missing membership stays missing. Repeated titles across an
intervening scene create distinct runs. Legacy outline and timeline collections
remain unchanged.

Reads derive migration without writing. Writer startup's serialized `prepareWiki`
batch persists the Story v2 marker, all memberships and containers together with
Wiki preparation. The first successful CLI edit saves v2. Migration IDs are never
recomputed in v2, including when all containers have been removed. World JSON
stays v3; the outer collections and old checkpoint manifests are unchanged.

Keep an export made by the old app before opening an old world in the updated
app if an old-format backup is needed. An export after migration contains Story
v2. A stale app cannot edit newer record kinds. Reload it to load the updated app;
unsupported kinds fail visibly, and current writers refuse before rewriting any
story records. JSON and Git bundle exports retain empty containers, IDs, prose,
legacy outlines and timelines. Checking out an old version reads v1 without
mutating history; the next writer preparation or successful edit persists v2 in
the working copy.

The current manuscript still opens scenes with prose. Empty planning rows and
first prose controls belong to worldcrafter-1p7u. Authored timestamps and other
optional metadata belong to worldcrafter-uqj7.

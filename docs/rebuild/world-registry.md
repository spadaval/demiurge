# World identities and existing storage

A world keeps its identity when its display name changes or an old version
opens. Startup resolves the identity before taking the writer lock. The registry
lives in the separate `demiurge:world-registry` database. Its `worlds` store holds
immutable IDs, optional display names, creation source and lifecycle state, and
for a world that syncs its ID on the server and whether sync is on here. Its
`preferences` store holds the last successful selection. IndexedDB transactions
serialize concurrent registration and name changes without a localStorage list.
The registry is device-local and is excluded from Story, JSON world files, the
change log and sync records.

The original world uses ID `default` and the existing `worldcrafter-default`
database in place. Registration records an `initializing` intent first, opens or
adopts the database, then marks the row `active`. A registration failure stops
startup without clearing or copying content. Reopening an interrupted default
registration resumes it. Concurrent initial registration produces one row and
one database. A `removed` default row is never revived automatically.

New-world allocation requires Web Locks. It reserves a `crypto.randomUUID()` ID
accepted by `WORLD_ID_PATTERN` and records a separate creation token. Under the
destination's writer lock, initialization requires a new database. It refuses
even an empty database with a matching name and never upgrades a colliding
older database. The first schema transaction stores the intent's token in the
local `revisions` store, outside versions, export and sync. Clearing the Git
data that store used to hold leaves the token. Explicit recovery
checks that token before using any existing storage. A missing registry row
alone cannot make an existing database available for a new world.

The registry marks the row ready only after success. The intent distinguishes
empty creation from import. Interrupted non-default rows stay discoverable and
refuse normal opening. The writer can remove and restore those rows, even if
the original operation stopped before creating storage. Explicit recovery
can finish an empty creation or open only the stored contents of an interrupted
import. It never repeats a file. A missing imported database is not recreated.
Removal changes only registry state, retaining its previous lifecycle state for
restore. No database, record, history, setting or tab is deleted.
Restoring an active world requires its original database; unfinished intents
return to recovery. Lifecycle mutations require an exclusive writer lease.
Temporary leases wait for release before reporting completion. The current
writer can reuse its held lease; a reader cannot change that world.

## Opening and reconnecting

An explicit `?world=<id>` must identify an active row. Default's initial
registration is the sole bootstrap exception. Empty, duplicate, malformed,
unknown and removed identities fail visibly without choosing another world.
A bare launch uses the last active selection, then active default. When neither
is available, a create/restore chooser opens without initializing a replacement. Old unscoped `#/doc/<id>` links and checkout
handoffs remain bound to default. Startup pins the resolved ID in the URL so
another tab's selection cannot retarget a reload. Browser history keeps the
outer query when building links. Only the fragment after the first hash is
a tab route. For example, `?world=default#/settings?section=file` opens
World File settings in the original world.

The database name remains `worldcrafter-<id>`, and the tab-lifetime lock remains
`worldcrafter:<id>:writer`. Main tabs, draft tabs, provider settings and other
world settings retain their existing keys. Nothing copies provider credentials.
The `?demo` path bypasses the registry and keeps documents, settings and tabs in
memory.

Normal registered opens and reconnects pass `create: false` to the storage
adapter. Revision storage also refuses missing databases by default. The open
request aborts a missing database's creation transaction instead of leaving an
empty replacement. Existing older databases may still upgrade in place. Only
first use and deliberate creation may initialize storage. Missing storage is
reported in startup, import, connection status or History, as appropriate.

IndexedDB version 8 adds a kind index on story records to look up Trash
markers without reading the whole bible on every save. It keeps the version 6
and 7 data in place. Older builds cannot reopen the upgraded database and
show Scratchpad or removed prose through ordinary document links. Startup,
the recovery page and the sidebar check the destination's writer lock
before upgrading. A reader can open version 8
without upgrading. If an older writer is still editing, save and close that
tab, then select the world again. Reconnects and ordinary History opens never
request an upgrade. Recovering an interrupted creation checks its token inside
the upgrade transaction, so a mismatch rolls back the version change too.

If the browser rejects a lock request, startup and selection stop before
opening world storage. A browser without Web Locks still allows an unguarded
startup with the single-tab warning. It cannot coordinate an upgrade with an
older writer.

Checkout handoffs store `{ worldId, ticket }` in sessionStorage and pin that ID
in the URL. Startup consumes them once and rejects another world's ticket
before checkout writes. Old unbound tickets are accepted only for default.
Display names stay in the registry, so restoring old records cannot rename a
world.

## Compatibility and import boundary

`app/src/storage/fixtures/` pins synthetic pre-change world JSON versions 1, 2
and 3, and whole worlds as older builds left them. Its README records provenance. Tests verify
both adapters, an original schema-v5 database, legacy outline and timeline,
planned scenes, prose, links, CLI and agent commands, demo isolation and
worlds that kept their versions in Git. Inputs are fixed files, independently of today's
serializer.

Every JSON import allocates a fresh identity after file validation and explicit
Create separate world confirmation. Choosing a file only validates and previews
the record counts for every collection and an editable suggested name. It does
not allocate an intent, acquire a writer lease or open any world database. File
replacement clears the prior preview before validation; cancellation invalidates
an unfinished read so its completion cannot restore the cancelled preview.
The exact previewed text is validated again by world management before allocation.
The name is local registry metadata; it never rewrites records inside the file.
The isolated page opens no source world, not even to check whether it is empty, and
takes only the new destination's writer lease. Old `?import` links and removed
source identities follow the same path. Cancelling or invalid input allocates
nothing. The source address is only a return address; it cannot select an import
destination. The empty-store restore transaction remains a collision defense.
There is no in-place import or merge. A JSON file never has registry metadata,
tabs or provider settings. One exported with history brings every version of the
world (`history.md`); any other starts a history of its own.
Structural validation does not interpret content trees or story data;
their owning modules still check them on load.

World departures use the app update controller's live guards before and after
flushing the workspace, including tracked article drafts. Any failed save or
unfinished editor keeps the page mounted. The source UI becomes inert while
saving and remains so until successful navigation. Full-page destination URLs
clear source checkout, import and document routes. Settings and Main/draft tabs
are loaded using the destination's existing world-scoped keys. The registry is
reread for actions and when the chooser regains focus, so stale rows cannot
revive removed worlds.

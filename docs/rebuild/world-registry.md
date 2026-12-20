# World identities and existing storage

A world keeps its identity when its display name changes or an old checkpoint
opens. Startup resolves the identity before taking the writer lock. The registry
lives in the separate `demiurge:world-registry` database. Its `worlds` store holds
immutable IDs, optional display names, creation source and lifecycle state. Its
`preferences` store holds the last successful selection. IndexedDB transactions
serialize concurrent registration and name changes without a localStorage list.
The registry is device-local and is excluded from Story, JSON world files, Git
checkpoints and sync records.

The original world uses ID `default` and the existing `worldcrafter-default`
database in place. Registration records an `initializing` intent first, opens or
adopts the database, then marks the row `active`. A registration failure stops
startup without clearing or copying content. Reopening an interrupted default
registration resumes it. Concurrent initial registration produces one row and
one database. A `removed` default row is never revived automatically.

New-world allocation reserves a `crypto.randomUUID()` ID accepted by
`WORLD_ID_PATTERN`; it does not create world data. Later lifecycle operations
must initialize or import under that destination's writer lock and mark the row
ready only after success. Interrupted non-default rows stay discoverable and
refuse normal opening; startup never repeats their import. The world switcher,
recovery controls and removal operations belong to the next lifecycle item.

## Opening and reconnecting

An explicit `?world=<id>` must identify an active row. Default's initial
registration is the sole bootstrap exception. Empty, duplicate, malformed,
unknown and removed identities fail visibly without choosing another world.
A bare launch uses the last active selection, then active default. When neither
is available, this foundation displays a recovery message; the lifecycle item
adds the create/restore chooser. Old unscoped `#/doc/<id>` links and checkout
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

Checkout handoffs store `{ worldId, ticket }` in sessionStorage and pin that ID
in the URL. Startup consumes them once and rejects another world's ticket
before checkout writes. Old unbound tickets are accepted only for default.
Display names stay in the registry, so restoring old records cannot rename a
world.

## Compatibility and import boundary

`app/src/storage/fixtures/` pins synthetic pre-change world JSON versions 1, 2
and 3 and a complete Git bundle. Its README records provenance. Tests verify
both adapters, an original schema-v5 database, legacy outline and timeline,
planned scenes, prose, links, CLI and agent commands, demo isolation and old
checkpoint restoration. Inputs are fixed files, independently of today's
serializer.

This item preserves the existing isolated single-world JSON import page. It
fills only an empty world or replaceable starter records and refuses existing
writing. It now resolves the registry identity and refuses missing registered
storage. For the multi-world release, decision `worldcrafter-58ir` requires every
JSON import to allocate a fresh world, including when the current world is
empty. No in-place option or merge is planned. The switcher and import-preview
items implement that release boundary. Git bundle import continues to add
drafts without replacing Main.

---
schema: atelier.item
schema_version: 3
id: worldcrafter-wjxy
title: Open legacy worlds under stable identities and pin compatibility fixtures
status: changes_requested
mission: worldcrafter-o2wm
labels: []
priority: medium
blocked_by: []
implementers:
- thread:delegated-task:command%3Amcp%3A38ab21ea-325e-404d-93cf-3df792442ee4%3Adelegate-task%3Afac418fb-6827-448b-a051-0b35bdb8dde2
- mcp:8a68f758-f2c4-4115-a4b8-de1ef162f891
ready: null
trivial: null
caused_by: null
created_at: 2026-12-20T05:02:58.533Z
---

## Goal

Keep the writer’s original world accessible through the same startup path that future worlds will use. Capture compatibility evidence before changing story formats.

## Done when

- [x] Exercise a pre-change world through memory and IndexedDB, older JSON versions, a pre-change Git bundle and checkout. Verify prose, links, legacy outline and timeline, and include planned scenes. Pin inputs independently of the new serializer.
- [x] Cover lighthouse.story.json, the seeded demo, CLI and agent commands. Keep demo state in memory.
- [x] Register default exactly once without copying or clearing data. Test concurrent opens, reopen, registration failure and the original database, writer lock, settings, tabs and history. Test bare and explicit ?world= URLs, including invalid input. Preserve the single-world import path until the switcher lands.
- [x] Prove missing registered databases fail visibly on normal open, reconnect, import and History open. Only first use or deliberate creation can initialize a database.
- [x] Allocate immutable IDs accepted by WORLD_ID_PATTERN. Store display names outside versioned Story and prove an old checkout leaves the name intact.
- [x] Document the storage contract and run bun run check from app.
- [x] Record the new-world-only JSON decision (worldcrafter-58ir) in DESIGN.md, distinguishing the existing single-world behavior from the multi-world release.

## Scope

The mission decisions contain the storage contract. Keep the switcher and new story formats separate. Check worldcrafter-a8v5 before extending any collection.

## Report

The original world opens through a stable registry identity without copying or
clearing its records. Registered storage that goes missing now reports a failure
instead of silently creating an empty world.

### Changes

- Added a dedicated device-local registry with immutable UUID allocation,
  display names outside Story, initialization intents and the last successful
  selection. Default adopts `worldcrafter-default` in place. Concurrent
  registration is serialized, failed registration is resumable and removed
  default rows stay removed.
- Startup resolves and pins `?world=` before taking the existing writer lock.
  It rereads the registry after the lock request so a stale initial intent
  cannot recreate a previously registered database. Invalid, duplicate,
  unknown, removed and interrupted non-default identities refuse fallback.
  Old unscoped document links stay bound to default.
- Normal world opens, reconnects, import and History refuse missing registered
  databases. Revision storage refuses creation by default. Checkout handoffs
  carry the world ID; old unbound tickets work only for default. Existing
  database names, writer lock keys, settings, Main tabs and draft tabs remain
  intact. Demo startup continues to use memory.
- Pinned the synthetic baseline Lighthouse v3 JSON and Git bundle byte for
  byte, plus fixed v1/v2 variants made from the captured JSON without using
  the current serializer. Checksum assertions keep the inputs independent.
  Tests preserve planned scenes, prose and links, the legacy empty chapter
  and timeline, and all records through both adapters, original schema-v5
  adoption, bundle import and old checkpoint restore. CLI, agent commands,
  the original Lighthouse story fixture and demo are also covered.
- Documented the storage contract and the distinction between today's
  single-world import and the multi-world fresh-world-only decision
  `worldcrafter-58ir` in DESIGN.md. Updated PRODUCT.md and included the
  requested public shaping brief after checking its content. No private
  paths or thread links were added to public documents.

### Validation

`bun run check` from app passed TypeScript, Biome and all 2,209 tests in 116
files. `git bundle verify app/src/storage/fixtures/lighthouse.bundle` confirmed
a complete history. `atelier check` passed all records and descriptors, and
`git diff --check` passed. No dev server, watch command, heavy build, push or
deployment was run.

### Review fixes

The mission lead took over the small review fixes after independently
reproducing the broken links. TanStack's hash history appended the outer
world query to tab parameters on initial load and history traversal. The
app now parses just the fragment with TanStack's existing parser, preserving
the world query when generating links. The parser's package is now a direct
dependency at the same version already in the lockfile.

Registration now checks the row returned by defaultIntent as well as the
initial registry list. A tab that observes a concurrent removal stops before
pinning the URL or requesting a writer lock.

Five regression tests failed before these fixes and pass with them. The
browser-history tests use happy-dom and simulate popstate after restoring
the previous entry. They cover World, Talk, Settings and document routes.
The registry test uses fake-indexeddb with a stale initial list. After the
fixes, `bun run check` passed TypeScript, Biome and 2,214 tests in 117 files.

### Remaining work

The world switcher, create/restore chooser and recoverable removal belong to
worldcrafter-lelf. The switcher must make JSON import create a fresh world
from day one. The inventory preview belongs to worldcrafter-ebkm. This
item keeps the current single-world import behavior. No Story or world-file format changed and no
StorageAdapter collection was added; worldcrafter-a8v5 was checked before
adding the separate registry. There are no visual layout changes in this
item, and no browser or phone-layout judgment was made. Independent review
and landing remain with the mission lead.

### Responses

- 1-6c6y.1: fixed in c67d8f5878c760aee8bf28302892622fbb9f5a62

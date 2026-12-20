---
schema: atelier.item
schema_version: 3
id: worldcrafter-rlne
title: Migrate complete telling order to durable books and chapters
status: in_review
mission: worldcrafter-o2wm
labels: []
priority: medium
blocked_by:
- worldcrafter-wjxy
implementers:
- thread:delegated-task:command%3Amcp%3A38ab21ea-325e-404d-93cf-3df792442ee4%3Adelegate-task%3A63831297-0464-4b71-89c7-56c8c82c68e5
- mcp:8a68f758-f2c4-4115-a4b8-de1ef162f891
ready: null
trivial: null
caused_by: null
created_at: 2026-12-20T05:03:37.450Z
---

## Goal

Give books and chapters durable IDs, titles, synopsis or notes, status and optional word targets. Preserve Story.scenes as the single telling order.

## Done when

- [x] Persist an empty book and three empty chapters without placeholder scenes. Move them around populated siblings and verify IDs and placement after migration of a neighboring legacy run, JSON round trip, checkout and a second load. Sibling placement orders empty containers only. A move updates membership and the affected Story.scenes range atomically, leaving telling order unchanged for an empty move.
- [x] Verify that unsupported record kinds fail visibly without rewriting the story. Explain how to reload a stale tab and retain an old-format backup before migration.
- [x] Migrate complete legacy runs deterministically and idempotently. Test empty, unnamed, repeated and unassigned cases, including planned scenes, and atomic moves with membership, knowledge and disclosure checks.
- [x] Round-trip old and new data through both adapters, JSON, CLI, agent commands, demo, checkout and bundle import. Keep legacy outline and timeline records.
- [x] Exercise the story v1 to v2 boundary, including pure reads, atomic first persistence, empty containers and second load. Test setSceneChapter, moveScene and addSceneWithDocument as specified in decisions.md. Keep the world envelope at v3.

## Scope

Coordinate command registration with worldcrafter-ao75. Keep older checkpoint manifests readable.

## Report

Books and chapters now retain their identities before any prose exists. Story v2
stores containers and scene membership by ID while Story.scenes remains the only
telling order. The world-file envelope remains v3.

The v1 reader migrates complete contiguous runs, including planned scenes,
repeated or blank titles, unassigned scenes and root chapters. It derives stable
namespaced IDs without writing. Writer preparation persists the marker, containers
and membership together with Wiki preparation; a successful CLI edit also saves
v2. Unsupported or mixed-version record kinds refuse before any rewrite. Direct
saves retain the existing duplicate-record diagnostic.

Shared commands create, update and move books and chapters, including empty ones.
Populated moves update membership and telling order in one storage batch. Empty
placement resolves a scene anchor to its direct sibling's start and stays within
its parent after that parent moves. Empty sibling order never reorders populated
scenes. Explicit scene moves require both destination memberships; positional
moves and legacy title edits refuse splits. New prose inherits the last scene's
IDs atomically with its document.

The CLI and agent register the same commands. Demo data uses explicit container
IDs. Existing manuscript labels, inspector packaging and drag guards use IDs;
planning rows and fold changes remain worldcrafter-1p7u. The mission lead confirmed
that worldcrafter-ao75 is inactive, so CliCommandType remains for that item's Wiki
CLI work. Authored timestamps remain worldcrafter-uqj7, as confirmed by the lead.
PRODUCT.md, DESIGN.md, the history and story-model docs link the new container
contract, which also explains stale-tab reloads and keeping an old-format backup.

Validation: focused container and inspector regressions pass (40 tests). The
container suite covers both adapters, pinned legacy world JSON, v2 JSON,
read-only migration, a failed first batch, an unchanged second save, empty
placement and reload, failed atomic moves, knowledge and disclosure, legacy title
commands, new prose, old/new checkpoints, bundle import and CLI/agent edits.
The inspector test now checks a valid within-book move and a named, writer-facing
refusal for the old move that would split a book. The lead confirmed this behavior.
Final validation: bun run check in app passed TypeScript, Biome (344 files) and
2,254 tests across 121 files. git diff --cached --check and atelier check --staged
passed. No heavy builds, dev servers, watch commands, deployment or pushes ran.

Limits: this is synthetic local verification. It does not prove live cross-device
sync or recovery after a device wipe. This implementation starts no browser or dev
server; the mission lead owns browser verification and independent review.

Next reviewer task: run atelier review worldcrafter-rlne in a fresh Gemini 4 Neon
reviewer thread, inspect the full staged/submitted change against every Done when
line and the agreed decisions, and run bun run check in app. Focus on v1/v2 read
and write boundaries, unsupported/mixed records, empty parent/sibling placement
after moves, atomic memberships/order, disclosure, both adapters, CLI/agent/demo
and old/new checkout and bundle compatibility. Record findings and atelier verdict.
Do not implement planning UI, merge, push or deploy; return the review to the lead.

### Changes after round one

The mission lead took over to fix the three review findings together and
verify their effects on the inspector and stored writing. Four focused
regressions reproduced all three findings and the deferred label problem
before the fixes.

A chapter placed at book end no longer takes an anchor outside its parent.
Removing an anchor keeps the following boundary in the same parent and
preserves sibling order when a book or chapter loses its only scene.
A synthetic seven-scene trial exercised 3,655 accepted moves. None put an
empty sibling inside another run. Across 259 sequences of one to three
scene removals, the order of books and chapters survived serialization
and reload.

A v2 scene can now arrive before the marker and both parents. Its membership
IDs survive. An explicit v1 marker still rejects v2 membership. The inspector
distinguishes an untitled container from an unavailable one. Empty books and
chapters used to be impossible to discover with the CLI or agent after
creation. The shared list query now reports IDs, titles, chapter parents and
the first scene of each populated run. Querying leaves storage unchanged.

The lead also tested the app in headless Chromium with synthetic worlds,
intercepted requests, native IndexedDB and Web Locks. A second tab read v1
without changing timestamps. Aborting migration during chapter writes left
all the v1 records and prose intact. Reload migrated successfully. The prior
app reported the new record kind and left v2 intact. An unsupported future
kind survived startup and reload along with all 50 original story records.
The inspector showed both unavailable parents on a partial import and
retained their IDs on reload. A keyboard move across a planned separator
failed without writes, and a move within a repeated chapter succeeded.
The CLI matched pre-migration telling order and reader knowledge across two
saves. These checks used local fixtures and did not exercise live sync.

After these fixes, `bun run check` passed TypeScript, Biome and 2,259 tests
across 121 files. The staged diff and Atelier checks passed. A fresh
reviewer should run `atelier review worldcrafter-rlne`.

### Changes after round two

Review 2-yzv6 noted that a chapter leaving its book could take an empty
sibling's anchor with it. The lead reproduced this for moveChapter,
moveScene and setSceneChapter. The previous placement trial checked the
visible position but missed stale references to scenes outside the book.
A stricter check found 103 such references in 3,655 accepted moves.

Deletion and changes of parent now use the same placement rule. Empty
siblings keep their order before the next remaining scene in their parent,
or at the end when none remains. Changing chapters within a book leaves
that book’s root siblings alone. Regression tests cover a whole departing
range, moving to root or another book, the title-based command, a newly
empty book, reload and subsequent removal.

Both placement checks passed all 3,655 moves. Removing each of seven
scenes in turn after each move preserved sibling order in all 25,585 cases.
The 259 removal sequences with serialization and reload, seven-scene CLI
trial and Chromium recovery and inspector checks passed again.

The full `bun run check` passed TypeScript, Biome and 2,262 tests across
121 files. Staged diff and Atelier checks passed. The placement change
needs a fresh review before merge.

### Responses

- 1-5gie.1: fixed in a11d4a46bcf93a213665303fbcfc1d745f7574f2
- 1-5gie.2: fixed in a11d4a46bcf93a213665303fbcfc1d745f7574f2
- 1-5gie.3: fixed in a11d4a46bcf93a213665303fbcfc1d745f7574f2

---
schema: atelier.item
schema_version: 3
id: worldcrafter-sgwl
title: Find pages and remembered lines without mixing worlds or showing removed writing
status: changes_requested
mission: worldcrafter-ey1n
labels: []
priority: medium
blocked_by:
- worldcrafter-rub3
implementers:
- thread:delegated-task:command%3Amcp%3A73632dff-ca4f-4bff-af72-4c9328165b84%3Adelegate-task%3A1e1e92d3-d1b8-4454-849b-394712a30000
- thread:delegated-task:command%3Amcp%3A73632dff-ca4f-4bff-af72-4c9328165b84%3Adelegate-task%3A7d874c29-54c2-4047-8ba9-757735869d22
- mcp:8a68f758-f2c4-4115-a4b8-de1ef162f891
ready: null
trivial: null
caused_by: null
created_at: 2026-12-21T18:42:42.430Z
---

## Goal

Find a remembered line, a named page or an alias in the current world. A writer should be able to tell which of several identically named pages matched without seeing private or removed material.

## Ready for review

- [x] Search the current workspace writing view. Cover active scene titles and prose, plans, book and chapter `title` and `synopsis`, Wiki folder names, article names, authored and validated legacy aliases, summaries and prose, and loose draft titles and bodies. Include current writer edits where available and a refreshable saved view for readers. Return stable page identities and enough location or position information to distinguish repeated names.
- [x] Match literal case-insensitive substrings with Unicode normalization. Rank exact names and aliases ahead of partial names, then body matches. Keep equivalent scenes in telling order. Test punctuation, repeated matches, composed and decomposed accents, multi-unit characters and extracts from the original visible text with accurate match offsets. Bound results and snippets and provide access to later hits. Distinguish a blank query from no matches.
- [x] Prove excluded material never appears in results or excerpts. Cover closed notes across marks and links, inactive alternatives, placeholders, generating segments, Trash, disputed bodies, Scratchpad, discussions, other worlds and versions, container `notes` and book craft fields such as `summary` and `eraNotes`. Keep unmatched brackets. Use the shared visible body even where the raw editor or stored document contains more.
- [x] Check unsaved text and failed saves, first article prose through adoption and retry, active alternatives, moves, removal, restoration, reload and changing versions. Recheck the page and its ownership before opening a result. Refuse stale results. Exercise missing or unreadable pages, failed whole reads, delayed reads, recovery and reader refresh. Keep partial results explicitly incomplete and never present old hits as current.
- [x] Exercise memory and IndexedDB. Measure repeated searches and edits on a large fixture, including the number of storage reads. Keep queries and excerpts in memory. Avoid rescanning storage on every keystroke. Verify that Find writes no index and makes no network calls. Document the matching, ranking, privacy and activation contract for the Find dialog. Run `bun run check` in `app`.

- [x] Keep article and document fields distinct for arbitrary imported IDs, including IDs shaped like old or newly encoded keys. Preserve shared raw article-document titles, independent saves/discards, Trash blockers and held editors, and manuscript title checkpoints.
- [x] Regress balanced case expansion/contraction, NFC grapheme highlights and long preceding graphemes. Refuse incomplete segmentation support without crashing or returning partial hits; keep approximate counts available. Pin issued activation identity against mutation before and during its ownership read and continue rejecting copies.

## Scope

Use the same workspace view for scene and other page hits, including live first article text, open loose drafts and legacy aliases. Avoid independent reads. Test removal of closed inline notes across scene, article and draft bodies. Find `stopped. Rain` across the omitted note in the word-count fixture and verify `check the date` is absent from matches and excerpts there. Search book and chapter `title` and `synopsis` only. Give each field a distinct test phrase and verify that container `notes` and book craft fields such as `summary` and `eraNotes` produce neither hits nor excerpts. Add local page and draft results under the scope in decisions.md. Provide stable identities, type, location and bounded contextual extracts, Unicode matching and deterministic ranking. Test membership changes, failed reads and recovery, stale results, held first saves, readers, world and version isolation and representative scale. No permanent index or external requests. Leave the dialog to worldcrafter-b8lv.

## Report

Find now searches the current workspace writing view without another storage
scan per query. `services.find` supplies literal matching, deterministic page
ranking, bounded original-text extracts, pagination and checked activation.
The dialog and keyboard/navigation integration remain with worldcrafter-b8lv.
Its contract is [Finding current writing](../../../docs/rebuild/find.md).

The service reads only authorized metadata and `projection.plain.text`. It
keeps exact names/aliases ahead of partial names and body matches, preserves
telling order, and distinguishes repeated chapter and parent book names by
kind and position. Current shared title/field drafts participate, including
competing sidebar and page names, first article text awaiting adoption and
live loose documents. Readers use saved metadata and bodies with Refresh.
Small noncreating draft accessors and change notifications supply this to the
shared writing view. Counts retain their body-only save status and download
retains its existing title checkpoint, flush, ownership and recovery safeguards.

Round 1 evidence (before the round-2 corrections below):

- `bun test src/find/text.test.ts src/workspace/find.test.ts`: 27 pass,
  0 fail, 286 assertions. Memory and fake IndexedDB cover literal ranking,
  aliases, repeated locations, source offsets across a removed note, live
  edits, failed saves, alternatives, telling-order changes, removal, restore,
  reload and saved-reader refresh. Other cases cover failed first article
  saves and held adoption, missing/malformed pages, failed whole reads,
  delayed reads, version/ownership checks, departure and recovery. Closed
  notes across bold/link leaves disappear in scene, article and draft bodies;
  unmatched brackets survive. Private container notes/craft fields,
  placeholders, generation, Trash, disputed prose, Scratchpad by ID and
  purpose, discussions/excerpt titles, requests, snapshots and other worlds
  cannot produce hits or excerpts.
- Activation refuses a stale hit before navigation and performs a fresh shared
  ownership/version read for a still-current hit. A closed, newly private
  body produces no old hit while its save awaits version validation; the
  result is explicitly incomplete/checking. Failed whole reads expose no old
  results. Ready text is withheld until recovery saves and a ready read
  confirms it. Reader refresh does not overlay unsaved writer text.
- The million-word fixture has 1,000 scenes. The latest targeted run took
  218.2 ms for the shared load, 4.5 ms for first common search, 1.6 ms for a
  rare phrase in the last scene, 51.1 ms for 20 repeated common/rare pairs,
  and 72.2 ms for 20 edits with queries. It performed one coherent writing
  read; queries and typing added zero. An unchanged scene retained its
  projection identity. A separate million-character field verifies a
  decomposed-accent match at the end without a per-character index.
- Pagination reaches all 205 matching pages, defaults to 50 rows and caps
  requests at 100. Extracts cap at 240 UTF-16 units and 16 highlights while
  preserving graphemes. A fetch spy observes zero requests, and storage dump,
  write counters and the workspace key-value store stay unchanged by queries.
- Full `TMPDIR=$HOME/.cache/demiurge-ncx2.Nc6vGpIY
  NODE_OPTIONS=--max-old-space-size=4096 bun run check` in `app`: validation
  passed: 4,304 tests, 0 failures, 257,299 assertions in 167 files. The full
  test run took 133.04 seconds. It prints React act warnings; the existing
  worldcrafter-d93c item tracks the generate profile-save warnings.
  `atelier check`, `atelier check --staged`, `git diff --check` and
  `git diff --cached --check` passed. The staged scope contains only this
  item, the service/draft plumbing and tests, and the two contract notes.
  A final standalone TypeScript and Biome pass also succeeded.

Limits: these are service tests and local Bun measurements, not a dialog or
browser integration verdict or latency guarantee. The mission lead owns
separate browser probes. No physical phone, Safari, live sync or deployed
worker was exercised. Metadata held only in local component state has no
shared draft to observe. Find reports unavailable when `Intl.Segmenter` is
missing or fails and leaves the existing count fallback usable. Extremely long single
graphemes can yield an empty excerpt rather than a split character. Each row
represents one page's best field/first occurrence, not every occurrence in
that document. No UI, other item, live service/model, build, server, watcher,
deployment, review, merge or push was performed for this item.

### Round 2 corrections

Took over the existing `worldcrafter-sgwl` branch after review 1-lz4q requested
changes and the mission lead independently reproduced three integration
failures. Read the review, the lead's integration recheck and its 36-case
Unicode verification before changing code. Both review findings were valid,
including the deferred long-preceding-grapheme case requested for this round.
The integration findings were also valid: document IDs could alias article
field keys, a present but failing Segmenter could throw, and a JS consumer
could change an issued activation target. No temporary probe or log was edited
or committed, and no browser probe was run here.

- Original source offsets now exclude İ from the equal-length shortcut and
  snap both shortcut endpoints to complete graphemes. NFC contractions cannot
  cancel an expansion and shift another highlight. Extracts restart at a short
  match when an oversized preceding cluster consumes the context window.
- Every document/article field key encodes its type and full ID. `TitleDrafts`
  now requires `DraftKey` from `documentDraftKey(id)` or
  `articleDraftKey(subject)`. The latter remains reexported from
  `article-drafts.ts`. The mission lead was told to update its disposable
  service probe. No durable ID or world-file schema changes. Title, first
  article prose, raw article-document views, Trash blockers and suspended
  views share the constructors. Editor/session lookups still use durable
  document IDs, and manuscript checkpoints encode their scene document IDs.
- Segmentation failures are caught at the external API boundary and make Find
  unavailable, with no apparently complete partial result. A known broken
  implementation remains unavailable in that realm until a working
  implementation replaces it or the page reloads. Counts retain their own
  approximate fallback. Other programming errors are not suppressed.
- Issued hits, routing targets and nested hints are immutable. Activation
  also uses privately pinned identity through the fresh ownership/version
  read. Copies remain unauthorized.

Round 2 evidence:

- Added the lead's 36 Unicode cases as permanent regressions. All 36 failed
  before the fix and all pass now, including both orders of five NFC
  contractions, İ, NFC combining/emoji clusters and the long preceding
  grapheme. The existing million-character decomposed-accent field still
  maps its final match without a per-character index.
- `bun test src/find/text.test.ts src/workspace/find.test.ts
  src/workspace/writing.test.ts src/app/title-drafts.test.ts
  src/app/article.app.test.tsx src/app/trash.app.test.tsx
  src/app/manuscript-titles.app.test.tsx src/app/app-update.test.tsx
  src/manuscript/`: 471 pass, 0 fail, 18,779 assertions across 12 files in
  25.28 seconds. Title tests cover actor/object/entity keys with punctuation
  and Unicode, original/encoded-looking imported document IDs, both edit
  directions and independent refused saves, saves and discards. Split-pane
  app tests confirm only the real matching page appears in Find. Raw
  pending article-document titles share their owner in both edit directions.
  Trash tests distinguish blockers and editor suspension; memory and
  IndexedDB manuscript tests catch scene edits, including edit/discard
  during the final handoff, without blocking on unrelated article work.
- Capability tests cover absent support, throwing construction, segment and
  containing calls, a missing containing API, and failures reached only in
  a matching field or excerpt. Counts fall back and a working replacement
  recovers Find. Original issued objects resist key, target and nested
  hint changes before and during a held ownership read; shallow and deep
  copies stay rejected. The clean active-editor storage-overwrite control
  also passes without changing that shared contract.
- The latest targeted million-word/1,000-scene run measured 208.9 ms shared
  load, 11.2 ms first common query, 1.7 ms last-scene rare query, 187.9 ms for
  20 common/rare pairs and 53.1 ms for 20 edits/queries. One coherent read;
  zero added by queries or typing. These are local observations, not a
  latency guarantee.
- Full `TMPDIR=$HOME/.cache/demiurge-ncx2.Nc6vGpIY
  NODE_OPTIONS=--max-old-space-size=4096 bun run check` in `app` passed:
  TypeScript, Biome (462 files) and 4,368 tests, 0 failures, 257,781
  assertions across 167 files. Tests took 134.81 seconds. Existing React act
  warnings remain; worldcrafter-d93c already tracks the generate warnings.
  A final Biome check of the three tidied import blocks also passed.
- Reviewed the staged scope and diff: 20 intended files, comprising this
  item's record, the Find and draft-identity fixes, their callers and
  regressions, and the Find contract. `git diff --check`,
  `git diff --cached --check`, `atelier check` and `atelier check --staged`
  passed. No temporary evidence, generated data, other item or deferred
  record is staged. Finding 1-lz4q.1 will receive a fixed response citing
  the implementation commit. Finding 1-lz4q.2 is corrected in code and
  covered above; its deferred record is intentionally left unsettled.

The lead retains all Chromium integration work, including the existing
38-query scope. These local tests do not establish browser UI behavior or
mission completion. As the integration control requested, an active clean
writer editor remains authoritative after an unsupported direct backing-store
overwrite; Find does not replace/discard that editor and still checks ownership
and version. No Find UI, live service/model, server, build, watcher, deployment,
delegation, review, merge, push, other item or deferred record was touched.

### Round 3 corrections

I took over the two remaining draft identity checks after reproducing the
Trash failure independently and confirming the split-pane case in Chromium.
I also measured a delay when common phrases appeared near the end of many
scenes with decomposed accents.

- **2-wia3.2.** The public Trash store widened its keys to strings. Passing
  a raw document ID let tools run on prose held for removal and blocked two
  unrelated imported documents. The store now exposes `DraftKey` and the
  tool guard checks `documentDraftKey(id)`. In the four-document trial
  only the affected document refused work. Rollback released it.
- **2-wia3.3.** The shell compared document IDs directly to article keys.
  The same ID now goes through the document constructor for document tabs
  and for pending and saved article links. An unlinked article still uses
  its own key. In a 1,400-pixel Chromium split with an imported loose ID
  equal to the article key, three focus checks each showed one editor
  before the fix and two afterward. First save and reload preserved both
  texts. Existing shared-editor and Scratchpad checks also passed.
- **Paging.** Find ranks folded substrings before mapping offsets. In a
  local Chromium trial, searching for “blue cove” near the end of 1,000
  scenes with a decomposed accent took 185 and 179 ms on 09882107. A
  trial of the new algorithm took 13 and 16 ms, processing offsets for
  50 returned bodies. The 38-query fixture gave the same ordered results
  on memory and IndexedDB. Timings vary by machine.

All three regression checks failed on 09882107. The eight focused suites
passed 414 tests after the changes. In `app`, `bun run check` passed
TypeScript, Biome on 462 files and 4,370 tests across 167 files with
257,801 assertions. The new regressions check behavior and the fields
segmented, without timing thresholds. The full suite still emits React
`act` warnings. The five changed cases passed separately without warnings.

These checks cover local services and simulated browser input.
The Find dialog belongs to worldcrafter-b8lv.
Physical devices, Safari, live sync and deployed workers remain untested.
The lead will settle the deferred findings after independent review.

### Responses

- 1-lz4q.1: fixed in 6bffc5d676de8fda3c9aeb983260f21c3be06c57
- 2-wia3.2: fixed in 0ecf622969b4d504efd4154898162046187c0945

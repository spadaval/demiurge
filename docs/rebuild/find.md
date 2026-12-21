# Finding current writing

`services.find` (`app/src/workspace/find.ts`) searches the same
`services.writing` view as counts and manuscript download. It opens no editor,
repairs no record, writes no index and calls no network or model. The dialog,
shortcuts and navigation belong to `worldcrafter-b8lv`.

Subscribe to `find.state` with the ordinary store hook. On each change, rerun
the query and reset pagination. Discard rows when the state becomes loading
or unavailable. `find.refresh()` refreshes the shared view, including a
reader's labelled saved snapshot. Writers keep the shared view's active editor
text, first article prose awaiting adoption and unsaved or failed saves.
Readers use saved bodies and metadata, even if a draft store contains edits.

`find.search(query, { offset, limit })` is synchronous and reads no storage.
A browser without `Intl.Segmenter` reports Find unavailable while counts
retain their existing approximate fallback. A whitespace-only query returns `kind: "blank"`; other whitespace is literal.
`kind: "unavailable"` has no hits and explains pending reads or failure.
`kind: "ready"` has `scope`, `saved`, `status`, `complete`, `problems`,
`affected`, `hits`, `total` and `next`. Zero hits with `complete: true` means
no matches. An incomplete zero is not proof of absence. Show incomplete
feedback even alongside useful hits. Affected pages distinguish `checking`
from failure; a legacy claim may have a problem without a visible page.
Keep the shared Refresh action reachable after failure. Save failure is a
separate status: the current live words can still be searched. Find does not
flush saves on query or activation.

There is one row per matching page, using its best matching field and the
first occurrence there. Default pages contain 50 rows; a caller may request
1–100. `next` is the offset for later pages of the same query and unchanged
state, or null. `total` counts matching pages, including later pages. Clamp
nonfinite or negative pagination inputs. Ties preserve the shared page order;
equivalent scenes stay in telling order. Durable `key` and `target` identify
the page. `location` and `label` include type and a numeric position, so
chapters and their parent books remain distinct when all names repeat.
These numbers describe this view, not durable addresses.

## Fields and matching

Search scene names, including plans, and active visible scene prose; book
and chapter titles and synopses; Wiki folder names; active article names,
authored and validated legacy aliases, summaries and prose; and genuinely
loose document names and bodies. Scene summaries, folder descriptions,
container notes and book craft fields such as summary and eraNotes are not
search fields. Scratchpad, discussions (including excerpt titles), requests,
Trash, other worlds, old versions and inactive alternatives are outside the
writing selection.

The shared view's `WritingPage.metadata` reads existing draft stores without
creating fields. It follows document/article titles, sidebar renames, book
and chapter titles and synopses, folder names and article summaries. A page
and the sidebar can display different drafts of one name. Both names are
searchable on the same durable page; the page draft is the display title.
When there is only a sidebar draft it supplies the name. A replaced stored
name is not an additional current name. Discard restores the saved fallback.
New sidebar plans without a current page do not create phantom hits. Metadata
held only in a component's local state has no shared draft to observe.
This addition leaves the manuscript download's title checkpoint and all
count/save safeguards intact.

Matching uses NFC normalization and locale-independent lowercase, with Greek
final sigma treated as sigma. It searches literal substrings, including
punctuation such as `.*` and `[a-z]?`; there is no regex, stemming, accent
removal, compatibility normalization or transliteration. Exact names and
aliases rank 0, partial names/aliases rank 1, summaries/synopses and prose
rank 2. A page's first field wins a same-rank tie. Empty or private bodies
cannot add text to a name result.

Bodies come only from `projection.plain.text`. Closed writer notes are
removed across marks and links before matching or extracting; unmatched
brackets remain. Thus `He stopped. [[check the date]] Rain fell.` matches
`stopped. Rain` and never includes the closed note in its excerpt. Placeholders
and generating segments are absent. Recovery retains the shared view's
saved safe projection until a ready saved read confirms it.

## Extracts and activation

`hit.match` is a UTF-16 range in the original matching field. `hit.extract`
contains at most 240 UTF-16 units of that original visible text, starting
near the first match, without inserted ellipses or normalization. `before`
and `after` tell the dialog where ellipses belong. Its `matches` are UTF-16
ranges within the extract, capped at 16 nonoverlapping highlights. Render
these as text and mark ranges, never as HTML. NFC and case expansion map
back to the source grapheme. Extract boundaries preserve graphemes, including
emoji sequences. An individual grapheme longer than the limit can produce
an empty excerpt rather than a split character. A match longer than the
excerpt highlights only its visible portion. `block` is an optional source-map
navigation hint. A range spanning an omitted note can include the note in
raw editor coordinates; never render those raw coordinates as an excerpt.

Call `await find.activate(hit, (target, currentHit) => { ... })` and perform
the navigation synchronously inside that callback. It returns false without
calling back when the hit is stale. First it checks the current shared view;
then a fresh shared read checks ownership and version, and it compares the
page identity, link, membership, permitted metadata, completeness and visible
body again. It never opens an old document just because an ID survived.
Unchanged live unsaved hits remain valid across this reread. Replaced, moved,
removed, disputed, changed-version and failed-read results are refused.
Only exact hit objects issued by this service can activate. Do not copy rows
into another world's service or navigate after awaiting a boolean result.
On refusal, rerun the query from the current state and explain that the
writing changed or could not be checked.

`target.kind` is scene, book, chapter, folder, draft, actor, object or entity.
`target.id` is the durable record ID; `documentId` is present only for a
currently safe linked body. Use ordinary workspace pane/preview/Back/beside
commands. Scene plans and missing-body results can open their record by ID;
article results open their article identity, including before first adoption.
The service deliberately does not own tabs, focus, keyboard or editor selection.

## Work and evidence

Compiled text lives in memory. Unchanged body projections reuse a weak cache;
metadata caches follow the current view. Each query scans selected in-memory
fields, then builds excerpts only for the requested rows. It does not scan
storage. Length-changing Unicode offsets use grapheme-aligned prefix checks,
without allocating a character-sized index for a large manuscript. Local
successful saves and typing retain the existing projection cache and storage
read policy; activation and explicit Refresh perform a coherent read.

`src/find/text.test.ts` and `src/workspace/find.test.ts` cover literal matching,
source offsets, privacy, field scope, competing drafts, pagination, memory and
fake IndexedDB, active edits/alternatives, save/read failure and recovery,
first article adoption, membership, activation checks and isolation. The
million-word fixture has 1,000 scenes. A local Bun run took 210.2 ms to load
the shared writing view, 4.3 ms for the first common query, 1.2 ms for a rare
phrase in the last scene, 44.7 ms for 20 repeated common/rare query pairs and
60.2 ms for 20 edits with queries. One coherent read loaded the view; the
queries and edits added zero. These are observations, not latency guarantees.
The existing writing/count/download tests remain the guards for their shared
invariants. The mission lead owns separate browser integration probes. These
service tests establish neither dialog behavior, physical-phone performance,
Safari behavior, live sync nor deployed-worker behavior.

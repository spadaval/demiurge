# Finding current writing

`services.find` (`app/src/workspace/find.ts`) searches the same
`services.writing` view as counts and manuscript download. It opens no editor,
repairs no record, writes no index and calls no network or model. The workspace
dialog, shortcuts and navigation live in
`app/src/app/find-dialog.tsx` (`worldcrafter-b8lv`).

Subscribe to `find.state` with the ordinary store hook. On each change, rerun
the query and reset pagination. Discard rows when the state becomes loading
or unavailable. `find.refresh()` refreshes the shared view, including a
reader's labelled saved snapshot. Writers keep the shared view's active editor
text, first article prose awaiting adoption and unsaved or failed saves.
Readers use saved bodies and metadata, even if a draft store contains edits.

`find.search(query, { offset, limit })` is synchronous and reads no storage.
An absent or failing `Intl.Segmenter` reports Find unavailable with no partial
hits, while counts retain their existing approximate fallback. Construction,
`segment()` and `containing()` must all work. A known failing implementation
stays unavailable for the current realm; reloading with working support (or
replacing that implementation) restores Find. A whitespace-only query returns
`kind: "blank"`; other whitespace is literal.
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
Title stores take a typed `DraftKey`, built by `documentDraftKey(id)` or
`articleDraftKey(subject)` in `app/src/app/draft-key.ts`. The article helper
remains reexported by `article-drafts.ts`. Both constructors encode the type
and the complete durable ID as a JSON tuple. Never pass a durable ID or an
old synthetic `article:kind:id` string directly. An imported document ID may
itself look like either encoded key; it still denotes a separate document.
These keys are memory-only and change no world-file or stored IDs. The article
sheet and a raw view of its linked or pending document use the same article
draft. For prose, the two panes share the document key once a link exists.
Before then, an article without a document uses its article key. This keeps
an unrelated loose document editable beside it. Document tools check the
document key against Trash holds. A pending removal blocks work only on
the affected prose. Title blockers and manuscript download checks also
use the typed keys.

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
emoji sequences, even when NFC folding preserves the total string length.
A long preceding grapheme cannot displace a short match from the excerpt:
the window restarts at the match when the context budget would hide it.
An individual grapheme longer than the limit can produce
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
Unchanged live unsaved hits remain valid across this reread. A clean active
writer editor also remains authoritative if a script overwrites its backing
store directly: this unsupported operation neither replaces nor discards the
editor, and its visible text remains the searchable text. Ownership and
version checks still apply. Replaced, moved,
removed, disputed, changed-version and failed-read results are refused.
Issued hits and their target, match, extract, highlights and block hint are
frozen, including nested values. Routing identity is also pinned in the
service's private issued record, independent of caller-owned routing fields.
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
fields for folded substrings. Ranking and pagination happen before mapping
matches back to original graphemes and building excerpts. For example, a
page of 50 hits needs offsets for 50 fields even if all 1,000 scenes match.
Queries do not read storage. Length-changing Unicode offsets use prefix
checks at grapheme boundaries, without allocating a character-sized index
for a large manuscript. Successful local saves and typing retain the
existing projection cache and storage read policy. Activation and explicit
Refresh perform a coherent read.

`src/find/text.test.ts` and `src/workspace/find.test.ts` cover literal matching,
source offsets (including balanced case expansion/contraction and NFC
graphemes), segmentation capability failures, immutable activation, privacy,
field scope, competing drafts, pagination, memory and
fake IndexedDB, active edits/alternatives, save/read failure and recovery,
first article adoption, membership, activation checks and isolation. The
million-word fixture has 1,000 scenes. The round-2 targeted Bun run took
208.9 ms to load the shared writing view, 11.2 ms for the first common query,
1.7 ms for a rare phrase in the last scene, 187.9 ms for 20 repeated
common/rare query pairs and 53.1 ms for 20 edits with queries. One coherent
read loaded the view; the
queries and edits added zero. These are observations, not latency guarantees.
The existing writing/count/download tests remain the guards for their shared
invariants. The mission lead owns separate browser integration probes. These
service tests establish neither dialog behavior, physical-phone performance,
Safari behavior, live sync nor deployed-worker behavior.

## Dialog and keyboard

`FindControl` mounts once inside the shell's Beside provider, keyed by world ID.
Each pane header has a labelled `.find-trigger` button, outside preview keep
controls. Readers and closed drawers keep that entry point. Opening closes the
narrow drawer. Document capture owns Command+K and Control+K without Alt/Shift,
unless composition or a prior modal owns the key. Plate's unused floating-link
chord is unbound; explicit links and URL detection keep their existing commands.

The dialog retains the original immutable service hits. It reruns queries on
shared-state changes, discards unavailable rows and resets pagination. Selection
follows a page key rather than a row number. Queries and the bounded displayed
results stay in memory. Refresh, query changes, cancellation and unmount
invalidate activation tokens synchronously. Repeated activation during a read
starts no second attempt. A callback checks that no other modal has taken over.
The callback closes the modal before publishing navigation. It then starts
navigation and hands off the pane together in one synchronous React flush.
URL synchronization sees the destination in its intended pane; it cannot first
replace the source preview. Starting navigation before the tab command retains
the outgoing history entry for Back. Beside uses the invoking pane and latest
layout; narrow or merged panes open in their single strip. With room beside,
the source keeps its current active tab, preview, pinned tabs and content.
Destination previews and pinned tabs follow the existing workspace rules.
Each Find button focuses its pane when the dialog opens. This gives Back the
correct starting page even when a virtual click skips pointer and focus events
and the chosen result already has the other pane’s URL. The keyboard shortcut
uses the focused pane. Opening a result focuses the destination pane without
exposing a raw source range.

`find-focus.ts` uses Slate's DOM-to-node map, converts the browser Selection
rather than its ordered Range, and holds a transforming Slate range reference.
The dirty DOM map guard preserves newer unrendered edits. Restoration reads it
before selecting, since a selection-only operation also dirties the map.
Opening synchronizes the range before releasing focus. Cancellation selects
that range, focuses
directly without DOMEditor's deferred focus retries and restores directional
DOM endpoints. It changes no text. The isolated native-input fixture tests
established and rapid focus separately, forward/backward selections, collapsed
carets and immediate typing at 320, 860 and 1,400 viewport widths, including
selections moved or cleared while the modal is open. Separate cases keep
unrendered text edits safe when restoring a changed or cleared selection.
Its DOM shim establishes neither Chromium timing nor physical layout.

For the mission lead's independent Chromium trials:

- Open: `.find-trigger` (accessible name Find), or Command/Control+K.
- Dialog: `dialog.find-dialog[open]`, named Find in this world.
- Query: `.find-query input[type=search]`, labelled Words or a page name.
- Results: `.find-results .find-result`. Each button's accessible name contains
  its complete title and location. The selected button has `aria-current=true`.
  `.find-result mark` contains safe highlights. `.find-extract` contains text
  and marks, never HTML from writing.
- Up/down in the field or rows selects and scrolls. Enter in the field opens.
  Focused result buttons use native Enter/Space. Tab reaches every result and
  action. Command/Control+Enter in the field or a focused result, or a modified
  row click, opens beside; Open to the side provides a touch action. Modified Enter
  suppresses a second native click; composition cannot activate a row.
- Previous/Next in `nav[aria-label="Result pages"]` reaches later pages and
  returns focus to the query. Query or shared-state changes reset pagination.
- `.find-status` is a polite output for results, availability, save and checking
  feedback. `.find-problems summary` discloses affected writing;
  `.find-help summary` discloses scope and keys. Refresh remains available.
- Escape or `[aria-label="Close Find"]` cancels during a held read. Type
  immediately afterward and compare both DOM endpoints with shortcut keydown.
  Hidden drawer controls return to `.rail-toggle`.

The mounted suite covers all target routes, plans, repeated names, valid legacy
aliases, escaped and JSON-like IDs, private sentinel exclusion, literal markup,
pagination, readers, saved/incomplete states, failed saves/reads, delayed and
repeated activation, edits/moves/Trash, drawer focus, split and merged panes,
world replacement and Back/Forward. Existing service suites cover version and
ownership on both adapters. Query tests verify no extra storage reads or writes.
Local tests do not establish touch geometry, focus trapping, assistive technology
announcements, Chromium integration, Safari, live sync or deployed workers.
The mission lead owns Chromium trials; relevance and density need owner judgment.
The pre-existing Home/End then arrow issue `worldcrafter-plnj` is unchanged.

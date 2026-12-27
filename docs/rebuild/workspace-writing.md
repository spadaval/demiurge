# Current writing in one workspace

`createWriting` in `app/src/workspace/writing.ts` owns one ephemeral view for
World home, scene/scene-writing counts, book/chapter counts and Find.
Its download preparation uses the same saved selector and projection; see
[the download contract](manuscript-download.md). App services also supply a
title checkpoint scoped to contributing scene, book and chapter owners. Their
drafts must remain settled through the final handoff. This reads the existing
draft stores and the sidebar plan-title store without saving explicit fields,
and ignores non-title fields, untouched/placement-only plans, new plans and
omitted headings. Scene and document IDs guard their respective sidebar and
page drafts independently. Sidebar rename state survives an unmounted form;
a cancellation during preparation still invalidates that attempt. App services
create it once for the open world and version. No new durable state or index
is written. The underlying [saved read](saved-writing.md) owns classification,
privacy and telling order; the [projection](manuscript-projection.md) owns
visible words, source maps and Markdown.

A ready state retains classified pages, permitted metadata and aliases,
ordered scenes with durable container membership, each visible projection,
problems, manuscript/search completeness, approximate counting and save status.
Consumers use `projection.plain.text` for visible matches, not the saved tree.
Only scene projections contribute to `words`. An article problem alone leaves
the manuscript complete. Plans have no body and contribute zero. Incomplete
manuscripts retain usable projections for later tools but World home withholds
the apparent total. A failed whole read returns no pages or current total.

Writers overlay each permitted document session once, whether or
not its page is open. First article prose stays with its article before its
first link commits and while the offered editor awaits session adoption.
Article and loose-draft live bodies participate in the page view, never the
manuscript total. Reading opens no sessions, recovers nothing and calls no
model. Readers overlay no editors and Refresh performs only a coherent read.
Retry saves is an explicit writer action that flushes workspace writing and
reads again. It remains available after failure or an unconfirmed read, and
disappears once a ready view has no failed saves or saves still in progress,
including after automatic retry and later saves. Unrelated unsaved
writing does not keep the retry action around; a pending save does.

A saved interrupted generation establishes a recovery barrier for its document.
Until a fresh ready read confirms recovery, the service keeps that document's
saved safe projection and withholds its entire live tree. Accept can unwrap,
rename or merge the recovered blocks, so segment IDs cannot reliably identify
recovered prose. Failed saves and failed confirmation reads cannot release the
barrier. This deliberately delays other live edits in the recovering document;
other documents continue updating live. A stream first observed in an active
editor is tracked separately: autosaving its generating state does not turn
Stop into interrupted recovery. Readers and reopened editors still require a
saved ready read. No editor normalization or generation behavior is changed.

Story commits invalidate the view before the bible refresh completes, including
when that refresh fails. Authoritative document-list reads, reconnects and
explicit Refresh also reread. Ordinary successful local saves publish their
committed record through `workspace.documentChanges`; they replace only an
already selected, safely owned ready body and retain unchanged projection
identities. A committed save immediately supersedes its previous projection
while the version check is pending. Live editors remain usable; if an editor
closes, that document has no projection and the affected view is incomplete
until validation settles. Its `WritingPage.checking` flag distinguishes pending
validation from an actual read failure. When validation is the only cause,
count consumers show Checking saved writing without read-failure advice. Mixed
scopes retain the incomplete heading and failure recovery advice alongside
the pending scene row; validation alone cannot repair a different failed scene.
Other documents remain live. Newer saves replace
older validation tickets independently per document. Version failure withholds
the view. Unknown documents, unresolved recovery, failed selections and saves
racing full reads require coherent reads.
These cases invalidate before awaiting version checks, so an overlapping read
cannot publish the pre-save body, including newly closed private writer notes.
Timestamps are never revision tokens. In-flight reads coalesce one subsequent
read; an epoch rejects superseded completions. A read releases its pending slot
before publishing, so a refresh requested by a ready subscriber starts new work.
Delivery overlays the latest live editors rather than a captured editor tree. A version identity check surrounds
each read when history is available. World departure and page-cache suspension
clear the view; return reads again. Checkout/world switches create new services.
An in-flight coherent read already retries after reconnect, so its own reconnect
notification must not enqueue an endless sequence of reads on persistent failure.

Editor and save-status notifications coalesce in a microtask. Projections are
cached by immutable tree identity, including the recovery barrier projection.
Typing and ordinary autosaves reproject the changed body only and sum cached
scene counts. Typing reads no storage; autosaves avoid full-library reads.
Full reads still validate and project all current bodies; there is no
cross-refresh body cache that can resurrect removed writing.

Permanent service tests cover memory and fake IndexedDB recovery, reopened/closed
sessions, undo, alternatives, first article adoption and failed saves, plans,
membership, removal with failed refresh, stale reads, versions, worlds,
reconnection and a million-word fixture. App tests cover the World home states,
reader Refresh and writer retry. The million-word test drives six actual
scheduled autosaves with equal timestamps, counts full
reads and verifies every unchanged projection identity. Focus tests retain Refresh on failure and success,
retain Retry saves through pending recovery and confirmation reads, and move
to Refresh after success only while focus remains on Retry saves. The same
rule applies when recovery succeeds outside the button's own operation.
Busy actions reject repeated dispatch without
removing the focused button. Incomplete rows explicitly label their position
in reading order and distinguish unfinished generation from unreadable or
unconfirmed ownership; only generation offers writer recovery advice.
The mission lead owns real Chromium width checks. These tests do not establish physical phone, Safari, live sync or
browser dictionary equivalence.

`writingCount` selects scene, document, chapter, book or world scopes from this
shared view by durable ID. Book membership uses each scene’s own bookId, never
the sum of chapter counts. Filtering preserves telling order through split runs
and conflicting or missing parents. Plans count zero; independent chapters and
unassigned scenes remain in the world total. Completeness, approximation and
save status are calculated within the selected scenes. Only World home retains
non-manuscript save failures in its workspace-wide status. Missing, disputed or
unfinished prose withholds affected totals while unrelated scopes remain usable.
Opening a page or its native count disclosure initiates no new writing read.

Scene record counts are keyed by scene
ID so disclosure and save-retry state cannot carry into another record.

Document editors reconcile ordinary text input before Slate captures the
selection it may later restore. Home/End can move the DOM selection before
selectionchange reaches Slate. `InputSelectionPlugin` selects that current
range only for cancelable, noncomposing insertText whose sole browser target
matches the DOM selection inside this editor. It retains backwards direction
and does not handle or cancel the input. At compositionstart it also
synchronizes the current editor selection before Slate’s composing-state
render can restore a stale caret or delete an old expanded selection. Both
hooks skip Android, leaving its input manager in charge. Already-composing
input, different replacement targets and other input types stay with Slate.

The editor can also be ahead of the browser. When a second event arrives
before React renders the previous edit or arrow, the DOM still shows the old
text and caret. Every hook leaves Slate’s selection alone while its node map
is dirty, which a move of the caret makes it too. Keep the direct `slate-dom` dependency aligned with Plate so the
hooks read the same `IS_NODE_MAP_DIRTY` map that Slate updates.

Slate moves an arrow from its own selection, which can be up to 100 ms
behind a click, Home or End. The plugin's keydown hook syncs first, only for
the arrows Slate moves itself: left and right, by character, word or line.
The browser moves the caret for every other key, and rendering a sync after
that would put it back. It runs on Android too, except while the input
manager holds text that Slate has not taken. `bun run check:arrows` tries the
keys in Chrome, in a scene and in the Scratchpad.

The isolated input fixture withholds `selectionchange` and uses Slate’s
installed listener. It supplies the DOM mutation for native insertion and
checks the caret, composition, subsequent typing, Undo, Redo and links.
Separate controls disable each hook and reproduce the stale selection.
The Android fixture checks that neither input hook changes its selection.
To exercise the opposite event order, the fixture sends consecutive digits,
punctuation, Backspace and typing, and Enter followed by typing or composition
within a single React batch. Check both the resulting text and the caret.

Find consumes this service through [the Find contract](find.md). Each page
also exposes permitted current metadata through `WritingPage.metadata`.
Metadata subscriptions read existing field/title stores, including competing
sidebar and page names, without changing count or download save policy.

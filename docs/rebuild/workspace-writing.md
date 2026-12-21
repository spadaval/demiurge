# Current writing in one workspace

`createWriting` in `app/src/workspace/writing.ts` owns one ephemeral view for
World home and later Find, local counts and manuscript download. App services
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

Writers overlay each permitted document session once, independently of how
many panes show it. First article prose stays with its article before its
first link commits and while the offered editor awaits session adoption.
Article and loose-draft live bodies participate in the page view, never the
manuscript total. Reading opens no sessions, recovers nothing and calls no
model. Readers overlay no editors and Refresh performs only a coherent read.
Retry saves is an explicit writer action that flushes workspace writing and
reads again.

A saved generating segment establishes a barrier on its segment ID. A writable
reopen normalizes that segment to ready before saving; its live projection
still omits the segment and remains incomplete. Failed recovery saves cannot
release the barrier. A successful save alone also cannot: a fresh saved ready
read must confirm recovery. New live generating segments are omitted by the
ordinary projection, and Stop makes their ready text eligible. No normalization
or generation behavior in existing editors is changed.

Story commits invalidate the view before the bible refresh completes, including
when that refresh fails. Document saves, document list changes, reconnects and
explicit Refresh also reread. In-flight reads coalesce one subsequent read;
an epoch rejects superseded completions. Delivery overlays the latest live
editors rather than a captured editor tree. A version identity check surrounds
each read when history is available. World departure and page-cache suspension
clear the view; return reads again. Checkout/world switches create new services.
An in-flight coherent read already retries after reconnect, so its own reconnect
notification must not enqueue an endless sequence of reads on persistent failure.

Editor and save-status notifications coalesce in a microtask. Projections are
cached by immutable tree identity, including the recovery barrier projection.
Typing reprojects the changed body only and sums cached scene counts. It reads
no storage per key. Full reads still validate and project all current bodies;
there is no cross-refresh body cache that can resurrect removed writing.

Permanent service tests cover memory and fake IndexedDB recovery, split/closed
sessions, undo, alternatives, first article adoption and failed saves, plans,
membership, removal with failed refresh, stale reads, versions, worlds,
reconnection and a million-word fixture. App tests cover the World home states,
reader Refresh and writer retry. The mission lead owns real Chromium width
checks. These tests do not establish physical phone, Safari, live sync or
browser dictionary equivalence.

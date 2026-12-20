# World and manuscript navigation

The [authoring brief](../../../docs/shaping/demiurge-ia-authoring-rework.md) settles the two places, immediate creation, recoverable removal and preview tabs. These choices apply that direction to the workspace at 2a7e79a.

## 1. How does a page survive a rename, a preview and a return from checkout?

Keep World home at `/overview` with its existing tab key. The root still resumes the focused pane or shows home when empty. A new home alias would add a second address for the same tab. Reusing `/world` would strand Cast and inspector links. History already returns to `/overview` in [history-session.ts](../../../app/src/app/history-session.ts).

Use distinct typed sheets for folder, book, chapter and Trash. Map each between route, tab and renderer in both directions, using the complete ID, including escaped legacy IDs. Give missing records a useful unavailable state. Never let an unknown sheet fall through to document opening. [tab-routes.ts](../../../app/src/app/tab-routes.ts) and [shell.tsx](../../../app/src/app/shell.tsx) share this boundary. Introduce each mapping with its working page.

Use the focused pane for current-page styling. The existing Overview link already gets the router marker at /overview, while the explicit home test in [rail.tsx](../../../app/src/app/rail.tsx) checks only the root. Test both and restored panes. Keep previews on ordinary visits, keep the tab on edit or creation. A field being edited must survive switching tabs, including a failed save. Share drafts by world, subject and field across panes or commit safely with recoverable input. Include dirty fields in departure and version-switch checks. Use registry rename for the world title and field-level story commands for authored content. Reloading the whole page on each edit would interrupt writing.

## 2. Which controls belong beside each other?

Make Manuscript and World the only primary headings. The World heading opens World home. Keep Scratchpad in World alongside the Wiki. Standalone Overview and Scratchpad links would leave four peer destinations. Place Story planning with Manuscript because its first lens follows telling order. Place Continuity with World because its questions and contradictions span the world. Keep both groups foldable, preserve saved section keys and leave existing Talk and Inbox destinations available. The focused page owns its tools.

Use a title link for opening and a separate labelled button for disclosure. A second Open icon would crowd narrow rows. Keep editing, moving and drag distinct, with keyboard alternatives. Check 44px touch targets and the chronology alignment in rail.tsx when changing row heights. On phones, following a link dismisses the drawer and focuses the page even on the current URL. Folding or cancelling an action stays in the drawer.

Group Versions, Settings and Trash in workspace controls outside the content tree. A permanent Trash link gives a writer a way back after closing the tab without revealing hidden entries in recents. Keep the single writer runner in [history-control.tsx](../../../app/src/app/history-control.tsx) mounted for the workspace lifetime. A dialog-only mount loses the timer when closed. A pane mount duplicates it on split. Keep branch names and refs intact. Use versions for history branches, Drafts for unattached prose and existing terms for unsent messages.

## 3. What gets saved when a writer starts a page?

Create one real record with a usable untitled label, open it and select the title in the initiating pane once. A temporary page without an identity makes a fast tab change unsafe. If storage commits but opening fails, offer the saved record again. Revalidate placement against the latest story at commit. A missing parent must not silently file work elsewhere.

- Use the existing Wiki commands with explicit folder and kind. Prefer the folder default, then existing inherited suggestions. Offer individual kind actions alongside the one-click default so writers can choose every kind without a mandatory form. Character creates a person. Start article prose lazily to avoid empty documents.
- Keep the existing New scene contract from [manuscript.ts](../../../app/src/app/manuscript.ts) for direct writing. Extend the atomic scene and document batch with the requested destination. Append within that parent or fill its empty position, respecting hidden neighbors and sibling order. Generic append follows the existing manuscript convention. A book action adds a direct child. Keep Plan for a scene without prose and Start writing for that existing scene. Routing a fresh chapter action through Plan would introduce a second step.
- The original worldcrafter-m0mw reproduction now passes, including in Chromium after reload. [article-drafts.ts](../../../app/src/app/article-drafts.ts) already holds a temporary link which [article.tsx](../../../app/src/app/article.tsx) uses on reopen. A controlled read on the same adapter blocked the first save until the old snapshot was published. Both operations share the [command queue](../../../app/src/storage/queue.ts). Test that ordering, then hold or fail the post-write refresh. Do not manufacture an out-of-order snapshot by bypassing the queue. Preserve the original editor handoff, guard against replacing an existing link and fix any demonstrated gap at the owner of that state.

## 4. How can a writer undo removal without opening hidden prose?

Use a separate Trash sheet listing only marker identity, kind, title and availability. Derive that small view from the stored graph and document metadata. Keep [Bible.state](../../../app/src/app/bible.ts) active-only. Reversing tree filters risks leaking hidden names to ordinary readers. A live editor preview would hold a stale buffer that could overwrite later edits.

Dispatch the existing typed commands against current storage. Keep the [removal guard](../../../app/src/app/services.ts) and cover title and first-save ownership. Restore only the selected marker, preserving canonical order and intervening edits. Refuse an unsafe operation if an affected editor still has unresolved work. Refresh affected views on success. No reconstruction from a cached list, direct storage deletion or purge.

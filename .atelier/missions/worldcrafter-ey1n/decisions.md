# Finding writing, counting it and reading the manuscript

## Explore

The owner asked for search, word counts and a readable manuscript that share the same active scene prose in telling order. These questions are open for planning. Evidence comes from local trials on the application at f5242ef8.

### 1. Which text belongs to the manuscript right now?

The sceneDocuments helper follows a move and excludes a trashed scene. In synthetic data two scenes sharing a document returned the same body twice with a warning. A scene and article sharing a document returned it without a warning. A plan and a broken link have different meanings. A current editor, a first link still waiting on a read, an unfinished generation and an older saved body can coexist. What should a reader or writer see during each transition? How should all three tools avoid mixing worlds, revisions or owners?

### 2. What counts as a word and what makes a readable export?

A heading, quote, divider, linked word and two paragraphs contained ten words. Applying the existing wordCount to projectProse gave fifteen, including Markdown syntax. projectPlain gave ten. Both projectPlain and exportReadableMarkdown include partial generated text. What should happen to punctuation, non-space-delimited scripts, alternative versions, unfinished writing, empty plans, repeated titles and unassigned scenes? What should the file include and how should omissions and failed reads be handled?

### 3. What should a global search find?

How can a writer find active scenes and other pages without treating all pages as manuscript? Consider page names, aliases, article bodies, planning notes, unfiled writing, Scratchpad and old discussions. What belongs in results or snippets? How should matching, ordering, performance and partial data affect the writer?

### 4. How should a writer reach these tools and return to writing?

In local Chromium, neither Control+K nor Command+K opened search from a selection in prose or from World home at 320, 860 or 1,400 pixels. Consider the editor's link command, keyboard focus and selection, touch, Back, split panes, reader access, repeated names and the distinction between a readable manuscript and a restorable world file. Where should counts and the download live?

### Explore proposal for 1 and 2. Read each scene once

Prefer one immutable selection per workspace and checkout. Read story records, documents and legacy World claims together through the connected adapter. Copy the single transaction pattern in `app/src/storage/indexeddb.ts:685` and clone in memory. Separate lists can straddle a write. Full `dump()` also copies every snapshot and request.

- Decode with `storyFromRecords`. Check owners before `activeStory` can hide a collision with Trash (`story/trash.ts:27–60`). Follow active scenes in array order. Reserve Trash, Scratchpad ID and purpose, and article claims. Withhold disputed bodies everywhere, including loose writing. `story/store.ts:1193` repeats shared bodies, misses article conflicts and treats Scratchpad as unlinked.
- Reserve committed first links through `manuscript.storedProseId`, `pendingSceneId` and `articleDrafts.links` until a fresh read confirms ownership. Never infer a plan from lagging UI. `app/bible.ts:74–91` can retain stale state on failure. Refresh on commit even if opening failed.
- Overlay validated, canonicalized writer session trees once across panes, including unsaved edits. Invalidate on content, session or ownership change. Discard late reads across edits, reconnects and world or version switches. Readers refresh one labelled saved snapshot without overlaying stale editors, opening sessions or saving. For writer export flush relevant sessions, check status and dirty state, reread and recheck identity and edits before download (`workspace/document-session.ts:308–346`). On change or failed save offer retry, never substitute older prose.
- Only a confirmed plan or valid empty body is zero by absence. Name missing, invalid or disputed scenes, mark affected totals and results incomplete and block export. A failed snapshot makes the whole selection unavailable. Offer reread without repair.

### Explore proposal for 2. Keep the same words in all three tools

Use the active Plate tree alone (`app/passages-model.ts:8`). Exclude placeholders and generating segments before either projection. Mark unfinished scenes, block export during generation or unresolved stored partials and offer reopening by the writer. Include ready text, even after cancellation or recovery (`generate/generator.ts:42–60`). Neither projection alone hides private inline notes. For manuscript only, prefer applying `writerNoteCuts` across marked leaves and links with source offsets preserved. Flag this distinction for the owner because worldcrafter-wknl explicitly keeps literal notes in ordinary export. Unclosed brackets remain prose.

Count `projectPlain` with word-like `Intl.Segmenter("und")` segments. Local Bun counted “can’t re-enter 3.14 café” as five, “你好世界” as two and “…” as zero. Whitespace counting misses these boundaries. Dictionaries vary by runtime. Label a Unicode letter/number fallback approximate. Sum scenes once by durable membership, including direct and unassigned scenes in world totals.

Use `exportReadableMarkdown` for bodies and its heading escaping for book, chapter and scene titles. Preserve formatting and links. Emit headings on ID transitions in telling order, move body headings below scene level and keep unassigned scenes in place. Warn and flatten conflicting grouping. Report skipped plans and empty sections outside the file. Keep divider-only prose even at zero words. Offer no blank download.

Test both adapters with delayed first links, conflicting owners, moves, Trash and restore, two worlds reusing IDs, reader refresh during saves, split edits, failed saves and interrupted generation. Assert identical selected text, four hand totals and the entire Markdown file with repeated titles, note cuts across links, alternative switches and private sentinel text.

### Explore note — questions 3 and 4 (contributor, 2026-12-21)

Evidence from this checkout on `worldcrafter-ey1n` at 2a9d7788 plus the files below. There is no global search surface yet. Counts and readable-manuscript download have no UI. The world JSON backup already lives in Settings.

#### 3. Global search scope and matching

**What exists.** `sceneDocuments` (`app/src/story/store.ts`) walks active scenes in telling order and skips Trash via `activeStory`. Wiki names and authored aliases already have a matcher in `listWikiArticles` / `detectProseSuggestions` (`app/src/app/sources-model.ts`) using `findMentions`. Loose unfiled documents appear under Drafts (`app/src/app/rail.tsx`). Scratchpad is a reserved document, kept out of Drafts, scene prose and automatic model requests (`PRODUCT.md`). Talk records are a separate collection (`app/src/talk/records.ts`). Each world is its own IndexedDB (`worldcrafter-<id>` in `app/src/storage/world-registry.ts`). Open editors hold live trees that can be ahead of storage (`document-session.ts`); `activeEditorProse` already projects the live editor, dropping generating AI segments.

**Options**

- A. *Manuscript-only search.* Scene titles and active scene bodies in telling order. Fast and aligned with counts/export. A remembered Wiki name, alias, Draft, Scratchpad line or discussion title is invisible.
- B. *Current-world pages, grouped (preferred).* One query over the open world. Results are labelled by kind so manuscript hits never mix with private or reference pages: Scenes (title + active body), Books/Chapters (title, synopsis), Wiki (name, authored aliases, summary, article body), Drafts (unfiled document titles and bodies), Scratchpad (one labelled private page), Discussions (topic titles and first-message titles only). Groups stay separate. Default query does not search talk-turn bodies, planning `notes` on containers, World craft fields, Trash, other worlds, inactive passage alternatives, generating segments, or Settings.
- C. *Everything in the world file.* Includes talk turns, container notes, Trash, snapshots. Strong for archaeology, leaks private working material into snippets, and fights the shaping brief (Trash and Scratchpad stay out of search/counts/export).

**Matching.** Case-insensitive Unicode substring (NFC) over `projectPlain` text, so Markdown markers do not become hits the way `projectProse` inflated the ten-word fixture. Title and alias hits rank above body hits. Exact title, then prefix, then substring, then body; within a rank, scenes stay in telling order, Wiki in name order (same as `listWikiArticles`). An open session's editor tree is the body for that document. A missing or invalid document is a visible failed-read row, never a silent miss (`storedProse.notRead`). Empty query lists nothing (Zero-Noise). Snippets: kind, title, location (`Scene 4.2`, `Wiki`, `Drafts`, `Scratchpad`, `Discussions`), one matching excerpt for body hits, the alias when the alias matched. Repeated titles keep kind + position + durable id in the accessible name. Writer notes `[[ … ]]` stay in `projectPlain`, so a remembered note is findable; they are not manuscript counts.

**Performance.** Name/alias index from the in-memory bible plus `workspace.documents` (instant). Body scan is a current-world read of linked documents, same path as `sceneDocuments` / document list, debounced, capped in the list. No remote index (out of scope).

**Risks.** Treating Wiki/Drafts/Scratchpad as manuscript. Snippets from talk bodies or Trash. Cross-world leakage if the indexer is not bound to the open `worldId`. Stale stored body while an editor is dirty. Scanning every talk message on a phone.

**Tests.** Two worlds with the same line: only the open world hits. Trashed scene absent; restore returns it. Planned scene title hits with no body. Alias hit labelled. Repeated titles distinguishable. Open unsaved editor text hits; stored-only copy in another world does not. Failed read is a row. Empty query empty. Scratchpad hit is grouped apart from Scenes. Discussion titles hit; a later turn body does not. Inactive alternative text does not. `bun` unit tests on the matcher; Chromium: type a remembered line and a named page.

#### 4. Keyboard, touch, navigation, counts, download

**What exists.** Workspace capture already owns `⌘B` / `Ctrl+B` (`useSidebarShortcut` in `app/src/app/shell.tsx`) and unbinds editor bold (`documentPlugins`). `⌘\` splits; `⌘↵` generates; `L` opens Layers only outside prose. Plate `LinkPlugin` still defaults `triggerFloatingLinkHotkeys` to `meta+k, ctrl+k` (`node_modules/@platejs/link`); this app never mounts a floating link UI, which matches the trial: `Ctrl+K` / `⌘K` did nothing from prose or World home at 320 / 860 / 1400. Workspace `<dialog>` already exists (world switcher, Versions, model forms) and skips `⌘B` while `dialog[open]`. Plan forms restore focus to the invoking control (`rail.tsx`). Rail clicks dismiss the phone drawer and focus the page. `⌘`-click opens beside (`Beside`). Readers (`workspace.readOnly`, other-tab lease) keep navigation and lose editing. At ≤860px there is one pane; through 860px and coarse pointers, 44px targets. Settings File is JSON backup ("Export as JSON", "Back up world"); `exportReadableMarkdown` is the one-way readable projection. DESIGN Split Pane Rule: no content overlay on prose except Layers and the rail drawer; Versions is already a workspace modal.

**Options — reaching search**

- A. *Workspace `⌘K` / `Ctrl+K` capture, plus a 44px Find control (preferred).* Same capture pattern as `⌘B`, before the editor. Disable `LinkPlugin` floating hotkeys (the `⌘B`/bold precedent). Native `<dialog>` (world-switcher pattern): search field focused, result list, Escape closes. Touch: 44px Find in the rail brand (visible in the 320px drawer) and in the first pane tab strip when the rail is collapsed. Opening search closes the drawer so two overlays do not stack. Links stay in Links & citations and URL auto-detection.
- B. *Leave `⌘K` to a future floating link and pick another chord (`⌘P`, `/`).* Conflicts with the shaping brief's `⌘K`. `/` in prose inserts a slash.
- C. *Search as a pane tab.* Survives split/Back like any sheet; steals a pane at 320px and is slower than a palette for "find a line and jump".

**Result navigation.** Arrow keys move the active option; Enter opens in the focused pane via the same `tabRoute` as the rail (preview-tab rules unchanged). `⌘`-click / Ctrl-click uses existing `Beside` (no-op as a second pane at 320 / 860). Escape or dialog close without a jump restores the prior focus and editor selection (store `editor.selection` on open; IME composing is ignored, as in `shortcutOf`). A jump focuses the opened sheet (title field or first match); browser Back then follows ordinary tab/URL sync (`useUrlSync`), including the editor blur-before-handoff already there for Back. A reader may open search, follow results and read; Find stays enabled.

**Counts placement**

- A. *On the pages they describe (preferred).* Scene sheet: live count beside the existing head-row stamp (or under the title below 960px, where the stamp already wraps). Book and chapter collection pages: one manuscript total for that container. World home: one world manuscript total. Rail rows stay quiet (Zero-Noise). Counts use the shared active-scene selection in telling order; planned scenes with no prose contribute 0; Scratchpad, Wiki, Drafts and Talk never add.
- B. *Persistent per-row counts in the Manuscript rail.* Always visible, noisy at 0, tight at 320px next to position and flashback year.
- C. *Counts only inside the search dialog.* Hidden during ordinary writing.

**Manuscript download**

- A. *World home primary action "Download manuscript", Markdown (preferred).* Book page may offer the same for that book. Copy names the file as readable Markdown and says it is not a restorable backup. Settings File stays JSON-only, with one sentence pointing at World home for a readable copy. Refuse the save when any included scene is unread (`notRead`), listing those scenes; never write a partial file as success. Readers may download. Scratchpad, Talk, Wiki, Drafts, Trash and container notes stay out of the file (private / non-manuscript).
- B. *Second button on Settings File.* Easy to confuse with "Export as JSON" / "Back up world".
- C. *Browser print / PDF.* Out of scope (print layout excluded).

**Risks.** `⌘K` colliding with a later floating-link UI if the hotkey is not unbound. Search dialog vs Split Pane Rule (mitigate: workspace modal, already used). Focus lost into the body after close (Versions already had this; restore the trigger or caret). 320px: Find buried in a closed drawer — duplicate the control on the tab strip. Reader blocked from search/download because controls sit next to Plan / New scene. JSON and Markdown sharing one Download icon/label.

**Tests.** `⌘K` / `Ctrl+K` from a prose selection and from World home at 320, 860, 1400 opens search; caret/selection restore on Escape. `⌘B`, `⌘\`, `⌘↵` unchanged. Link plugin no longer claims K. Find button works with simulated touch; 44px hit; drawer closes. Keyboard: arrows, Enter, Escape, IME composing ignored. `⌘`-click opens beside only when two panes fit. Repeated names: accessible label includes kind and position. Reader tab: search and download enabled, Plan/New scene still hidden. Two worlds isolated. Download filename is `.md`; JSON export path unchanged; failed read blocks the download with an alert. Counts on scene, chapter, book and World home match the shared selection after edit, move, Trash and restore. `bun run check` plus the mission's local Chromium pass.

**Preferred package.** B for search scope, A for `⌘K`+Find dialog, A for page-local counts, A for World home Markdown download. All three tools share the Q1 active-scene selection in telling order. This note does not lock those forks.

## Decisions for the plan

These choices govern implementation. The proposals above record alternatives. In particular, the brief excludes Trash from search and excludes Scratchpad from manuscript output. It leaves local Scratchpad search unspecified.

### 1. One consistent view per world and version

Use a coherent read of the current story, document and legacy ownership records through the storage adapter. A full backup copies unrelated revision and request history. Separate uncoordinated reads can mix two versions. Account for all owners before filtering. Never show disputed, removed or reserved bodies as a scene, article or loose draft. An empty plan is valid. A missing, unreadable or disputed scene makes its affected counts and search incomplete and prevents a manuscript download. Name the affected active pages and offer a fresh read. On a failed whole read show no current total or apparently complete hits.

One read supplies two views. Keep the ordered manuscript and the classified pages for Find together. Include books, chapters, Wiki folders, active articles with authored and valid legacy aliases, genuinely loose drafts and problems. Keep only the metadata needed for these tools. A failure affecting only an article or loose draft makes search incomplete without blocking a complete manuscript. A scene claim hidden by another owner's Trash still blocks a misleading complete download. Report the problem without naming hidden material.

Treat a legacy WorldEntry as evidence by document ID. A scene entry can accompany one scene. A recognized non-scene entry can accompany one article already linked to that document, including after migration. Keep validated aliases with that article alone. The migration marker records past work and does not claim a body. An entry without a current owner reserves its document against loose draft classification. Unknown or incompatible claims cannot authorize text. A kind mismatch between scene and article, conflicting owners, a reserved ID, Scratchpad purpose or Trash takes precedence over any compatible entry. Do not run migration or repair during the read.

All three pinned lighthouse fixtures have empty worldEntries. In a populated trial, prepareWiki and JSON restore preserved four entries on both adapters. A person kept its entry and article. A legacy scene kept its scene link. A scene with a place entry also gained an entity sharing its document. That last body is disputed.

Follow active scenes in telling order. Overlay the writer's live active trees once, including unsaved changes and pending first links. Cover open article and loose draft sessions and the first article editor before it owns a stored document. Keep first prose with its article through adoption, failure and retry. Refresh the same view for all consumers. Mark an unsaved or failed view. A reader gets an explicitly saved view with a refresh action and no writes. A delayed result cannot replace a newer edit or follow the user to another world or version. Recheck ownership on result activation. Invalidate after saves, committed changes even when the next read fails, moves, Trash, restoration and checkout. Refresh incrementally or coalesce work. Do not rescan storage on every keypress.

Writer downloads must settle manuscript edits, reread and recheck the same version, membership and content before handing the file to the browser. A failed save or a change during preparation needs a clear explanation and a new explicit attempt. Never overwrite newer writing with a captured copy. Reader downloads use one coherent saved view. Neither path changes the source to make it exportable.

### 2. Count the manuscript, preserve its formatting

The baseline passage had heading “Storm season”, quote “Hold fast.”, a divider, “The light flickered.” with a linked noun and italic verb, a placeholder and a ready segment “It went out.”. Ten words became fifteen with Markdown tokens. Count word-like Unicode segments on plain visible text, with an approximate Unicode letter and number fallback if segmentation is unavailable. Document dictionary variation. Do not change existing model or query counts.

Use the active version only. Include ready text and visible link labels. Exclude placeholders, unfinished generated segments and inactive alternatives. Mark unresolved generation as incomplete and block manuscript download for affected scenes. Omit live partials and unfinished stored segments. A normal writable reopen converts an interrupted segment to ready and schedules a save. Wait for that save and a confirmed fresh read. Do not treat the normalized editor alone as recovery. Readers can refresh after a writer saves. Explain failures and allow retry. Export must never open editors or repair records itself.

On memory and fake IndexedDB, a reader flush left the stored segment generating. A writer opened it unsaved and a normal flush saved the same words as ready. The check after flush is necessary because the editor already showed ready before that write. See `app/src/workspace/document-session.ts` where createSession compares canonical editor content with the stored original.

Omit closed `[[writer notes]]` in scene, article and loose draft bodies from Find matches and snippets, counts and the manuscript file. Apply the existing `writerNoteCuts` boundaries and whitespace rules within each block across marks and links before projecting plain text or Markdown. Across a link edge, preserve surviving label text, marks and destination. Drop links with no visible label left and their destinations. Leave unmatched brackets in the writing. Using raw `projectPlain` for Find would expose private reminders beside the manuscript and miss phrases spanning a removed note. The editor, existing projection APIs, single-document Markdown and exact backups keep their current behavior. This is a reversible display choice. No text changes in storage.

Use the same selected tree for plain scene matches, counts and readable Markdown. Give the file the world name without adding a world heading. A top-level book, independent chapter or unassigned scene uses level 1. A chapter in a book and a scene directly in a book or independent chapter use level 2. A scene within both uses level 3. Returning to a shallower level ends the previous group without a synthetic divider. For example a direct scene after a book's chapter returns to level 2. Shift authored h1 through h3 down by the scene heading depth, up to level 6. A horizontal rule in prose stays a rule. Reuse the readable serializer's escaping and formatting. Add escaped single-line headings by durable book and chapter runs, then scene, with body headings subordinate. Preserve direct book scenes and unassigned work where they occur. Never regroup by title. Explicitly break a prior grouping when the next scene has no such parent. Count unique scenes by actual membership. Missing or conflicting parent metadata cannot silently move or drop prose. Explain unresolved grouping and keep the scene in place. Skip plans and empty sections in the file and report omissions outside it. Keep dividers. Explain when there is no writing to download.

### 3. Find pages in the open world

Search active scene titles and selected prose, including planned titles, book and chapter titles and synopses, Wiki folder names, active article names, authored aliases, summaries and prose, and genuinely loose draft titles and bodies. For books and chapters, only `title` and `synopsis` participate. Exclude `notes` and book craft fields, including `summary` and `eraNotes`. Use stored metadata with the writer's current visible edits where available. Distinguish types and repeated names with location, position or another meaningful label. Only scene writing contributes to manuscript totals and the file.

Limit this first search to writing and reference pages. Leave Scratchpad text, discussions including excerpt-derived titles, requests, old versions, Trash, private planning notes and settings out of snippets and matches. A history-wide scan would surface material the writer did not expect beside current work. Keep the query and excerpts in memory while searching. No network or persisted search index.

Match case-insensitive literal substrings with Unicode normalization. Put exact names and aliases before partial names, then body hits. Break ties predictably, using telling order among equivalent scenes. Use extracts from the matching text without splitting a character or highlighting an unrelated offset. Show bounded results with a path to remaining matches. Distinguish empty query, no results and incomplete search.

### 4. Keep writing space clear

Use a workspace Find dialog, reachable by Command+K, Control+K and a visible control even with the drawer closed. Respect composition, prior dialogs and unrelated shortcuts. The Plate floating link plugin declares these keys but the app mounts no floating link UI. Ensure one owner and preserve explicit link actions. Use the workspace's current pane, preview, Back and open-beside behavior. Enter opens the selected page. Cancel restores the invoking control or editor selection.

In Chromium a selection made immediately after programmatic editor focus sometimes collapsed before any search shortcut. The trace showed setBaseAndExtent after Shift+End. Click or established focus kept “The watch had stopped.” through both keys at all three widths. Test both sequences, including the range present when Find opens. A delay would mask that distinction.

Put counts on World home, book and chapter pages and scene records and writing pages. Leave rail titles and the four document tools alone. World home offers Download manuscript as Markdown for writers and readers, with a clear distinction from the restorable JSON backup. Leave print and book-only export for separate demand.

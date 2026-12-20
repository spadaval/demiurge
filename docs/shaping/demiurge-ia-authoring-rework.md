# Settled Shaping Brief: Demiurge IA, Authoring & AI Surfaces Rework

**Date:** 2026-12-19
**Base commit inspected:** `936ca4ae837d8bce7961dc15e532e1894c9dbffc` (re-check current `master` before implementation)

## Core Reframing
Demiurge today reads and behaves primarily as a **proofreading and editing tool** (reflected in `DESIGN.md`'s North Star of *"a late-printed edition of the writer's own manuscript, read by lamplight"*, a mostly read-only bible inspector with selective direct edits, Wikipedia-style Talk bureaucracy, and hidden un-drafted scenes), while aiming to serve as a **writing, exploration, and worldbuilding tool**. Editing and continuity checks matter deeply, but a writer cannot edit a story into existence.

This rework re-centers Demiurge on **creation and exploration first**, with its typed story bible, Night Edition reading/annotation grammar, and AI bookkeeping serving that loop instead of competing with it.

## Settled Direction & Choices

### 1. Navigation & Information Architecture (2-Place Model)
- **Two primary places: `Manuscript` and `World`.**
  - Every surface has one explicit role: **Places** (Manuscript, World), **Lenses** (Story planning & Continuity, nested under their owning place rather than competing as root sidebar peers), **Tools** (acting on the open page), and **Utilities** (History, Settings — moved out of the primary content tree).
  - **World home page:** replaces the sparse `Overview` splash screen with a real World landing page (editable world title, summary/blurb, plot premise, voice/craft defaults, calendar/era notes, World Scratchpad/Braindump, and wiki/recent activity). Fix the `Overview` active-route highlight bug (`app/src/app/rail.tsx:55-57`).
  - **Folder collection pages:** clicking a Wiki folder opens a collection page showing its description, child folders/articles (with summary cards), and quick-create inside that folder—while keeping fold/unfold disclosure intact.
  - **History relocation:** move `HistoryControl` out of the content nav tree into workspace/project controls, rename "drafts" to **versions**, and preserve the single workspace-level automatic checkpoint runner.
- *Parked for later:* an optional secondary activity mode switcher (`Write / World / Plan`) stays on the back burner until the 2-place model is tested in real use. Keep preview tabs for now, fixing component-state loss on tab switches first.

### 2. Core Data Model, Multi-World & Metadata Foundations
No more structural hacks at the core of the data model:
- **Multi-world switcher & lifecycle contract:** Retire hardcoded `WORLD_ID = "default"` / `worldName: null` (`app/src/app/main.tsx:26,61`). Use immutable, sync-compatible world IDs (`app/src/sync/protocol.ts:62`) independent of display names; register the existing `worldcrafter-default` database in place (`AGENTS.md`). Use guarded full-page switching initially (matching `app/src/app/services.ts:100-125` reload guards, given `writer-lock.ts:39` tab-lifetime locks) with world-scoped history, tabs, settings, checkout (`history-session.ts:14-58`), and import. Every JSON import creates a new world after a validated inventory preview. Leave all existing worlds untouched, even empty ones. Removal is a separate choice. Merging files is out of scope (`worldcrafter-58ir`). Separate recoverable removal from irreversible purge (noting JSON exports omit Git history bundles, `docs/rebuild/history.md:18`), and test recovery across interrupted creation, unavailable storage, failed saves, concurrent tabs, and failed deletion.
- **First-class `Book` and `Chapter` containers with ordering & compatibility invariants:** Replace `scene.book`/`scene.chapter` string runs (`app/src/story/story.ts:267-268`) with durable `Book` and `Chapter` records (`id`, `title`, `synopsis`/`notes`, `status`, optional `targetWordCount`). Keep `Story.scenes` authoritative for telling order, updating container membership and order atomically. Migrate deterministically and idempotently from the **complete ordered `Story.scenes` list** (not `manuscript.ts`'s prose-filtered view). Show **planned scenes** (no prose yet) in the Manuscript, preserving document identity on first prose. Maintain compatibility across `story/store.ts`, `story/story.ts`, CLI, agent tools, `history/git.ts` checkpoints, legacy outline/timeline (`PRODUCT.md:65`), `lighthouse.story.json`, demo, IndexedDB/memory adapters, older JSON exports, and Git bundle imports.
- **Optional zero-noise metadata foundations:**
  - World/book craft meta: display title, blurb/summary (distinct from `Story.premise`), `genre`, `tone`/style notes, default `tense` & `POV` style, editable calendar/era description, and **one World Scratchpad** (excluded from unattached Drafts and manuscript counts/export; model access limited to material the writer elects to process or discuss).
  - Folder meta: `description` and optional `defaultKind` on `WikiFolder`.
  - Article & scene meta: first-class authored `aliases: string[]` (integrated with `context/gather.ts:290-298` and legacy aliases while keeping `Story.aliases` merge redirects in `story.ts:536` distinct and without deciding `worldcrafter-54d6`), short `summary`/blurb on articles (updating `bookkeeping.ts:400-414` to target `summary` rather than `notes`), lightweight `status` and `tags` on scenes and articles, and `createdAt`/`updatedAt` timestamps on bible records.
  - Recoverable Trash commands: explicit trash/restore commands preserving document ownership, references, and prose through restore (covering scenes, articles, and unattached documents; excluding trashed items from generation, search, counts, and export; leaving irreversible purge separate).

### 3. Creation & Authoring: World Scratchpad/Braindump + Direct Page Creation
- **Shared staged-proposal contract (prerequisite for Scratchpad `Process`):** Stage multi-record AI proposals without mutating the source (`runner.ts:382,713`, `worldcrafter-a8dl`), resolve dependencies between newly created records, check target field revisions to catch stale overwrites, prevent duplicate application, define atomic vs. grouped acceptance, and recover cleanly from failure or cancellation.
- **World Scratchpad / Braindump:** Free-form capture surface where writers dump raw ideas with zero forms or type/folder picking. Clicking **"Process"** (whole pad or selection) stages reviewable article/bible creations and wiring while keeping the original Scratchpad intact.
- **Direct page creation for manual authoring:** Clicking `+ Character`, `+ Article`, or `+ Scene` opens a focused editable page immediately with title focused and kind/folder carried over—retiring thin inline empty-state forms (`Cast & motivations`) and sidebar multi-field forms. Resolve `worldcrafter-m0mw` (article first-save race) before expanding immediate page creation.

### 4. Anchored AI Discussions
- **Keep conversations anchored to artifacts** (scene, highlighted passage like a Google Docs comment thread, Wiki article, chapter, or World/Scratchpad)—not a generic docked global chat sidebar.
- **Remove Wikipedia bureaucracy while keeping compatibility:** Drop *"village pump"*, collapse `World Talk` / `Open topics` into plain-English **Discussions**, surface existing contradictions cleanly through **Continuity** when retiring the mixed footer Inbox (`talk/inbox.ts:18-34`), remove the 2-step ledger + mandatory title gate (derive a stored title from the first message and allow inline renaming after send without changing topic identity), extend `talk/records.ts:200-225` for Chapter and Scratchpad scopes while keeping existing tabs/links/topics/anchors working, and include article prose in Article Talk context.

### 5. Reconciling `DocumentTools` and Night Edition
Keep `DocumentTools`' unique capabilities (beats & passage alternatives, rewrite/brainstorm/lore presets, links & citations) and resolve its three collisions with Night Edition:
1. Replace raw JSON in `Write & revise` (`app/src/app/writing-tools.tsx:427`) with the readable context breakdown (`RequestSlip` / `Breakdown` & `BibleSections`), distinguishing auto-links/aliases from manual pins (`app/src/context/builder.ts:168`).
2. Reconcile free-text beat notes (`learns` / `holdsBack`) with typed bible tellings for an on-demand **"At this point"** scene knowledge view (explicitly showing untracked facts).
3. Fix the first-keystroke toolbar jump on new Wiki articles (`app/src/app/article.tsx:304`), preserve passage-anchor tracking independent of toolbar mount, persist pending writing previews & bookkeeping suggestions across tab switches, and build word-level diffs over the shared revision-checked proposal contract.

### 6. Sequenced Delivery & Core Authoring Basics
Deliver across five sequenced Atelier missions (never one mega-branch), updating `PRODUCT.md` and `DESIGN.md` alongside each change:
1. **Mission 1:** Data model, multi-world lifecycle, Book/Chapter containers, optional metadata, and recoverable Trash commands (split into small, revertible slices starting with compatibility fixtures).
2. **Mission 2:** Navigation IA (`Manuscript` + `World`), World/Folder/Chapter pages, History relocation, direct page creation (after `worldcrafter-m0mw`), Trash UI, and terminology cleanup.
3. **Mission 3:** Shared staged-proposal safety contract, World Scratchpad/Braindump + `Process`, and anchored plain-English Discussions.
4. **Mission 4:** `DocumentTools` reconciliation (readable context breakdown, toolbar stability, persistent pending state, word-level diffs, "At this point" view).
5. **Mission 5:** Global search (`⌘K`), scene/chapter/book/world word counts, and readable Markdown manuscript export (using one shared active-prose selection in telling order; shared selection logic can start once Mission 1 settles ordering and trash semantics).

## Decisions on 20 December 2026
1. JSON import creates a fresh world every time. There is no in-place option.
2. Use one lazily created, owned Plate document for the Scratchpad. Keep its contents out of automatic model requests.
3. World display names belong to the registry so a checkout cannot rename a world.
4. Preserve missing memberships and distinct contiguous title runs. Writers can rename a discussion inline after sending the first message.

## Explicit No-Gos (with Reasons and End Conditions)
1. **No generic docked/floating global chat sidebar as the primary AI surface.**
   - *Reason:* Keeps prose calm and ties AI context explicitly to the artifact being discussed.
   - *Ends if:* Real writing sessions show anchored discussions + Scratchpad still fail to cover spontaneous cross-world brainstorming.
2. **No ripping out `DocumentTools`' unique authoring capabilities (beats, alternatives, rewrite/brainstorm presets, citations).**
   - *Reason:* Those capabilities are distinct from Night Edition's inline continuation; only the three overlapping seams need reconciliation.
   - *Ends if:* Usage evidence shows beats or alternatives go unused and carry high maintenance cost.
3. **No mandatory metadata forms blocking capture.**
   - *Reason:* Stories stay fluid (`PRODUCT.md`); mandatory fields upfront reproduce editing-tool friction.
   - *Ends if:* Never for capture; structured validation belongs at explicit export or continuity-check boundaries.
4. **No secondary activity mode switcher (`Write / World / Plan`) in this pass.**
   - *Reason:* Validate the 2-place (`Manuscript` + `World`) IA first before adding mode-switching state and phone-layout complexity.
   - *Ends if:* After the 2-place rework ships, sessions still feel crowded by cross-concern chrome.
5. **No single mega-branch rewrite.**
   - *Reason:* Comprehensive decisions must land in sequenced, testable, reviewable Atelier missions/items.
   - *Ends if:* Never.
6. **No visual prompt canvases, executable lorebook scripts, RPG trackers, or SillyTavern full compatibility.**
   - *Reason:* Preserves Night Edition clarity and avoids recreating roleplay-wrapper bloat.
   - *Ends if:* Direct demand emerges for migrating a large external lore library.

# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Stack

Demiurge is an installable web app in `app/`. It uses Vite, TanStack Router, React 19 and Plate, with plain CSS following the Night Edition design in `DESIGN.md`. IndexedDB holds the local world. A service worker caches the built application. A Cloudflare Worker serves it and has optional Access-protected endpoints for sync and inference. See [setup and deployment](README.md).

## Users

Demiurge is for writers and worldbuilders equally. Some users mostly draft prose, some mostly build the world, and many do both. It was built first for its author, a long-form speculative-fiction writer, and is meant for others later. The user is a team of a human and an agent, so whatever holds the story has to make sense to both (decision worldcrafter-2y4g; its single-file trial format is superseded by the typed store below).

## Product Purpose

Demiurge exists to get to the best possible story. It makes that easier by making sure a story has what it needs to be interesting before final drafting begins. We use AI to assist and enhance the creative process, up to and including writing the story, because we think that's the best way to create compelling stories. We don't see AI-written work as inherently good or bad. Our hunch is that a story needs to be co-authored by a human and an AI to be good, which is a reasonable belief but an unverified one. What we don't want is a slop cannon: volume that nobody has judged (decision worldcrafter-45an). The current direction is Sumeet's of 2026-11-22, recorded in mission worldcrafter-k7uh: a story is a complex typed schema, so it lives in a typed store inside the app, not in plain files on disk. Demiurge combines three things: the story bible (`app/src/story/`), tested over five rounds of the World first mission; a story agent runtime the app owns, so the writer controls system prompts, tool schemas, context assembly, output formats and model and sampler routing, which coding harnesses obscure or fight; and the Night Edition UI (`DESIGN.md`).

How we got here, kept as record:

- **Structure first** bet that a typed story model would beat plain notes. It lost two blind comparisons and ended (decision worldcrafter-03rp, `docs/strategies/structure-first.md`, `docs/verdicts/`).
- **Notes first** followed, with plain markdown notes as the approach (`docs/strategies/notes-first.md`). It was superseded before any long run.
- **World first** (decision worldcrafter-jeue, `docs/strategies/world-demo.md`) dropped head-to-head comparisons as a poor test for short stories, brought the typed model back as the author's bible, separate from the prose, and ran five rounds of a writer agent using the story CLI and its skill. Results are in `docs/rounds/README.md`.
- **The 2026-11-22 direction** moves the bible from a JSON file driven by a CLI into the app, and replaces the dropped rebuild mission worldcrafter-3otd.

Writers develop a World and a narrative together. In a video essay, the World might describe a period of history and the narrative might reveal conflicting accounts of the same event. In a novel, a character might believe an account the reader knows is false. In either case the writer can cite the account, link it to a passage, and use a beat to decide when the reader learns which part.

The editor keeps one active reading per document. Beats capture the purpose of a passage and what it reveals or withholds. Alternatives preserve other readings of a selection. The world file includes these and the citations. World and timeline records are shared across alternatives.

The writer can assign different models to prose, ideas and tool use. Writing tools take the active prose and relevant World context, including linked or mentioned Wiki records. Pi runs a bounded editorial review. Its suggested changes wait for a writer to apply them. Talk and the story CLI remain available for broader work.

Stories get made by picking elements that seem interesting and weaving them into place, jigging things around until they fit. Fluidity is what keeps that possible: jump between levels and sides, rework in the abstract, try answers against the rest of the story, and leave things undecided or contradictory until a satisfying way through appears (first written up in `docs/rebuild/story-model.md`).

Success means a story can grow outside the writer's head without being flattened onto the page too early, and that what we build makes the team's stories better, as an independent panel judges them from the prose alone.

The web app is the current plan and not a commitment: the form follows the results.

## Positioning

Not yet earned. An earlier positioning around a typed story model the app checks was dropped with the Structure first bet (decision worldcrafter-03rp). The World first rounds showed the bible working as an author's tool but moved no judged score (`docs/rounds/README.md`), so positioning waits for evidence from the app itself.

## Operating Context

- Sessions mix outlining, building the world, arranging scenes, drafting and reviewing what the AI inferred or proposed. The agent works on the same typed bible as the writer, through the same commands.
- Mainly used on desktop Chromium, on a laptop or desktop screen, and also on a phone.
- Models are local (llama.cpp) or hosted (OpenRouter, featherless), and the user supplies their own keys. The writer controls samplers, system prompts and prompt format, which coding harnesses and chat frontends decide for you.
- A world has two sides. The **World** is the diegetic side, what the work depicts: a Wiki of articles (people, organisations, places, cultures, magic, objects and the like) in folders, each a bible record with an Infobox of structured facts and, once written, a prose document. The **Story** is the narrative side, how it is told: scenes in telling order, packaged into books and chapters, each a bible record whose prose is a document. Both live in one typed bible, so a scene names the articles it depicts, and an article lists the scenes that name it. There is no global chat; discussion happens on talk pages attached to what they discuss.

## Capabilities and Constraints

- **First article save:** reopening or splitting an article while its first link refresh is delayed or fails keeps its writing in one document. Its Article sheet and document tab share one live editor and title draft; the other pane mirrors the prose. The owned document stays out of Drafts while the link refreshes.
- **Recoverable Trash:** Wiki deletion and the scene/article removal commands keep the original identity, prose, ownership and inbound references. Restore commands reactivate that material without overwriting edits made elsewhere. Loose prose has separate remove/restore commands, which refuse owned documents and the Scratchpad. Removed material stays out of Drafts, manuscript selection, Sources, new Talk subjects, queries and model context. Backups and history retain it. Use the updated app on every device before syncing a world with Trash. A failed editor save refuses removal and keeps the editor open. Explicitly unlinking prose remains a separate operation. There is no Trash page or permanent-delete action yet.
- **World Scratchpad:** one private Plate document per world, opened from the sidebar and created only on the first text edit. It uses the normal autosave and recovery snapshots and travels with JSON backups, Git history and sync. It stays outside Drafts, scene prose, Wiki articles and automatic model requests. Partial sync or a reserved-ID collision blocks access and preserves the existing content. When two devices start a Scratchpad offline, sync keeps the other version in a local conflict snapshot. Unrelated writing at the same ID stops sync for backup and repair. Use the updated app to open a world or backup containing a Scratchpad. Processing ideas into records remains future work.

- **Worlds on this device:** the sidebar's world name opens a keyboard-accessible switcher to create, rename and switch worlds. Navigation saves prose and article drafts and refuses to leave while generation, unsent Talk, unfinished titles or other edits need attention. Each world keeps its identity, settings, tabs and versions. Removal is reversible and retains all writing and history; the startup chooser can restore the last removed world or recover an interrupted creation. Missing registered storage reports an error instead of creating an empty replacement. See the [storage contract](docs/rebuild/world-registry.md).
- **Books, chapters and planned scenes:** the manuscript's Plan form creates empty books, chapters and scenes offline. Each row's Edit control renames or moves it, including moving a chapter into another book or placing a scene in an empty chapter. A name and placement save together; a refused move leaves both unchanged. Empty books and chapters remain visible and fold independently under stable IDs, even when titles repeat. Planned scenes have an empty-page icon and open their existing scene record; Start writing creates and links one prose document before opening its editor. Duplicate starts and retries reopen that document, including while the bible refresh is pending. Viewing a plan creates nothing. Read-only tabs can browse and fold. Typed commands and the CLI also edit container synopsis, notes, status and word targets. Story v1 migrates complete runs without changing telling order or reader disclosure. Empty containers survive JSON and Git history. See the [container contract](docs/rebuild/manuscript-containers.md).
- **Workspace navigation:** Manuscript and World are the two primary places. Manuscript includes Story planning: Scene order, Timeline and Cast & motivations. The World heading opens World home independently of its fold; Wiki, Scratchpad and Continuity live inside it. Existing addresses, per-world folds, focused-pane markers, loose Drafts, Talk and Inbox remain available. Following a link dismisses the phone drawer and focuses the page even when its address is unchanged.
- **Versions:** Versions and Settings share workspace controls outside the content tree. Versions opens checkpoints, alternate versions, proposals, comparison, recovery and Git bundle import/export. Existing names, Git refs and bundle formats stay intact. One writer checkpoint runner belongs to the workspace and survives closed dialogs, hidden rails and split panes; readers get a warning without a runner. Opening Versions pins a checkpoint. An idle dialog consumes one Escape, including after loading leaves focus on the body, and restores focus to its trigger in the open drawer. Failed saves, generation, unfinished titles or World home fields and unsent discussion drafts still guard checkout. No Trash link appears until the Trash page exists.
- **World home:** the front page opens at the existing `/overview` address and saved tab key, or when a pane has no tabs. It introduces the world with its summary and premise, offers Continue for the most recently edited active scene, and keeps recent writing, active Wiki entries and World Scratchpad close. New scene, New article, World Talk and model setup remain available. Recent links use current owner titles and authored or prose edit times. Hidden writing, ambiguous ownership and the reserved Scratchpad never become loose recent drafts. An unreadable bible makes recent links unavailable until ownership can be read, including after a failed refresh. First saves of articles and planned scenes use the known owner before that refresh finishes. If only the timeline fails to load, Continue, Recent writing and Wiki links stay available.
- **Optional metadata:** World home edits summary, premise, genre, style, tense, POV and era notes through individual field commands, with explicit Save and Discard actions. Drafts belong to the world session and field, so both panes share typing, held writes and failures across tab changes. A successful older save cannot replace newer typing or another field. Unfinished fields block world departure and version checkout until saved or discarded. Demiurge asks the browser to warn before a reload or close with unfinished fields. A reload restores only saved values. The home title and world switcher rename the registry identity without reloading, and the sheet, switcher, home tab and JSON filename immediately use the saved local name. An old checkout cannot change it. Reader and demo name restrictions remain. Typed commands, the CLI and the agent also edit book summaries and craft defaults, folder descriptions and default article kinds, article summaries and aliases, and article/scene tags and status. These fields require no setup form. Premise and author notes stay separate; bookkeeping proposes article summaries without replacing notes. Authored times record explicit creation and material edits, leaving historic creation times unknown and seeds, reads, migration and unchanged saves untouched. See the [metadata contract](docs/rebuild/authored-metadata.md).
- **JSON backups:** choosing a file validates its structure and shows the inventory of documents, records and snapshots, with an editable name. Only Create separate world imports the copy, including from an empty or read-only source. Preview, invalid files and cancellation leave worlds and registry entries unchanged. The import page takes only the new world's writer lock and never opens the source world. If the new ID already has storage, import stops even if that storage is empty. There is no in-place import or merge. JSON includes records and document snapshots; Git checkpoints, versions and provider connections stay outside the file. A copy starts its own Git history.

- The content schema is restricted to node types whose AI projections are defined: paragraphs, headings, lists, quotes, rules, basic marks, links, AI segments and placeholders. Tables, media and callouts are excluded for now. The TypeScript model is the source of truth, and a world round-trips exactly through every storage and export adapter. It also exports to readable markdown, one-way.
- **AI segments** are AI-written content that is visibly marked. You can accept it, which turns it into ordinary text, or regenerate it. Its provenance (the request, model and sampler) is kept alongside it.
- **AI presence in the app: a quiet colleague.** AI work is always visible and attributed, and its interface stays in the background: margins, underlines, an inbox, talk-page topics. It never crowds the story being worked on.
- **Power controls on demand:** the assembled request can be viewed and edited, and sampler settings and logprobs are available, but none of these is in the way by default.
- **Terminology:**
  - *article*: a World Wiki record, such as a character, place, faction or object, with its Infobox and optional prose document. Older docs call it an *entry*.
  - *scene*: a unit of the Story's telling, with its prose document, placed in story time by the events it depicts
  - *topic*: a talk-page discussion
  - *arc*: an actor's drives and state traced across scenes (a lens; see `docs/rebuild/story-model.md`)
  - *timeline*, *frame*, *event*
  - *holds* and *revealed*
  - *inferred* and *asserted*: AI-inferred versus writer-confirmed data
- **World and Story** (mission worldcrafter-ux8o, settling what decisions worldcrafter-9zj1 and worldcrafter-ok5a left open): every kind of world thing, actor or not, is an article in the bible, and an article and a scene each link at most one prose document. One document is the prose of one article or one scene, never both. Folders only organise the Wiki; telling order and books and chapters only organise the Story. Legacy world entries are moved into the bible once, when an older world opens, and their aliases continue to mark mentions alongside authored article aliases. The legacy outline and timeline are not migrated: chronology and generation still read them for older worlds. Nothing new is written to any of them. The `?demo` world is seeded through the same bible commands as a real world (`app/src/demo/ninefold.ts`).

## Brand Commitments

The name is Demiurge (decision worldcrafter-cogw): Plato's craftsman, who shapes a world from material that already exists, and the Gnostics' flawed creator of a broken world who thinks he's the true god. Both sides are meant. The intended domain is demiurge.ink, which isn't bought yet. There are no other binding visual or voice commitments.

## Evidence on Hand

There are no users, testimonials or metrics yet. Don't invent any. The five World first rounds left their outlines, scenes and judges' scores in `docs/rounds/`. Design docs are in `docs/rebuild/` and the visual design in `DESIGN.md`. Past strategies are in `docs/strategies/`; the current direction is in mission worldcrafter-r7vd and its siblings under `.atelier/missions/`.

## Product Principles

1. **The best story wins.** Whatever gets to the best story is what we build, whether that's a screen, a database or an agent. An independent panel of judges decides what's good, and Sumeet can overturn it (decision worldcrafter-zybl).
2. **Stories stay fluid.** Anything can be reworked at any time, in any order, and unfinished or contradictory is a normal state for a story to be in.
3. **Change things where they apply.** Work happens at the highest level where a change applies, so a change to a motive or an event is made there and followed through, not patched sentence by sentence.
4. **The AI is an accountable teammate.** It can do the bookkeeping, drive a whole sketch or write the prose, and it signs its work. In the app it stays quiet and doesn't compete for attention.
5. **The writer stays in control.** Context is visible and editable, AI changes are reversible, and the writer's corrections always win.
6. **Results decide the form.** What holds the story (notes, a model, an app) is whatever judged runs show works best. The typed model lost two blind comparisons to plain notes (decision worldcrafter-03rp), then came back as the author's bible under World first (decision worldcrafter-jeue), and is now the app's typed store. World and story shape each other both ways.
7. **Don't lose the writer's work.** Losing data is a bug, but this is a personal project: a schema version and a backup export are enough, and breaking changes are fine when they make the model better.

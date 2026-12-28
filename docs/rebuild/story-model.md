# Story Model

This describes Demiurge's typed story model: what it is for, what it records, and how the app stores it. The model is the story bible in `app/src/story/`. Its schema is the `Story` type in `story.ts`, and `store.ts` saves it through `StorageAdapter`, one record per item. The writer, the co-author and the story CLI change it through the same commands.

The model is an executable specification of the story, and the prose is written freely within it. [Philosophy](../philosophy.md) gives the reasons and decides what belongs here. [What belongs in the model](#what-belongs-in-the-model) is the short version.

A beat is a story record of its scene (`Beat` in `app/src/story/story.ts`), with typed links beside its text. Beats written before that are still in the annotation record `passage-beats:<documentId>`, and move when a beat of their scene is changed ([history](history.md), "Beats"). What a beat links counts for its scene ([What a scene's beats tell](#what-a-scenes-beats-tell)). Mission `worldcrafter-whvh` plans world rules and simulation on top of them. Where this page mentions those, it says that they are planned.

History: the model was accepted on 2026-10-29 (decision worldcrafter-ok5a) for the Structure first mission, which ended when two blind comparisons preferred plain notes (decision worldcrafter-03rp). It came back as the author's bible under World first (decision worldcrafter-jeue), and has been the app's typed store since 2026-11-22 (mission worldcrafter-r7vd).

## Identity

Demiurge is a tool for building stories from the frame out. The world and the plot are the structure, and the AI inspects them while they're still exposed. Prose is the finish: written by hand, drafted by AI, or both, and anchored to the structure rather than compiled from it. AI can write as much of the prose as helps. What counts is the story. What we want to avoid is a slop cannon: volume that nobody has judged.

It is about stories, not manuscripts. A story that never reaches the page is still a story, and work on its structure is still progress.

The goal is to make it easier to tell great stories, by making sure a story has what it needs to be interesting before final drafting begins. The user is a team of a human and an agent, so the model has to make sense to both, and an agent using it to write well counts as success. The human's judgment settles whether the result is any good (decision worldcrafter-2y4g). We use AI to assist and enhance the creative process, up to and including writing the story, because we think that's the best way to create compelling stories. We don't see AI-written work as inherently good or bad. Our hunch is that a story needs to be co-authored by a human and an AI to be good, which is a reasonable belief but an unverified one. The product's form, web app or otherwise, follows the results (decision worldcrafter-45an).

## What belongs in the model

- **The model is the specification, and prose is the implementation.** The bible holds what scenes must agree on. Prose is anchored to it and never compiled from it, and holds more than it does.
- **Model what is non-local.** Record something if another scene could be wrong because of it: events, changes of state, ownership, counts, knowledge and beliefs, what the reader has been told, laws of the world, and events the story must arrive at. Mood, sentence rhythm and ambiguity that each reader settles stay in the prose.
- **Formalize gradually.** Unconnected and partial records are normal, and completeness is not a goal. `RETIRED_GAP_KINDS` in `story.ts` lists gaps the app stopped reporting because they pushed people to cut or link things only to clear a list.
- **Subtext is the gap between what the model holds and what the prose says.** `implies` and `withholds` on a scene record it, `leftOpen` keeps a question open for the reader, and `Version` with `Knowledge` holds characters' competing accounts of one event.

[Philosophy](../philosophy.md) explains each of these with examples.

## Fluidity

Stories get made by picking elements that seem interesting and weaving them into place, jigging things around until they fit. Fluidity is what keeps that possible once a story is written down. It isn't a stage after the first draft: it's how the story gets found, so it's the test for the model and the plan. If a rework is expensive or its effects are hidden, the model has failed, however much it can check.

Nabokov described it as a crossword: "The pattern of the thing precedes the thing. I fill in the gaps of the crossword at any spot I happen to choose." That captures most of it, though here the pattern often emerges as you go. In practice:

- **Start anywhere.** There's no required order, between levels or between sides: a character's motive, an event, a world fact or a scene can come first.
- **Blank squares are normal.** An element can sit in the model with nothing connected to it. A report that it isn't woven in yet is a prompt, not an error.
- **Each answer constrains the ones crossing it.** Connections matter more than fields inside records, because they're how one change reaches the rest.
- **Open questions are part of the story.** What isn't decided yet is held as a question with candidate answers, and a candidate can be weighed against the rest of the story before anyone commits to it.
- **Contradictions are material.** Motivations pull against each other and events overlap, and early on a story is full of contradictions. Much of the tension comes from resolving them satisfyingly, so the tool holds them and doesn't refuse them.
- **Rework happens in the abstract.** Shift when something happened, change why a character acts, or change the events that made them want it, and see what each change touches.

For example, take a premise where an orphan raised by the Thukker tribe leaves, and later helps find a girl's sister, who has been fused into a Titan. Why did he leave? "He wanted adventure" touches nothing else. "The caravans unknowingly carried something for the Titan program, and he found out" touches the sister, the conspiracies and his loyalty to the people who raised him, though it may be too neat. How much an answer touches is a signal and not a score, and whether it satisfies is a judgment call. Johnstone's idea of reincorporation is a good question to ask of it: does the answer bring back something already planted?

Fluidity isn't a free-form canvas: the structure is still typed, because that's what lets a change reach things. It also isn't strict continuity checking, which treats the story as settled (`docs/strategies/structure-first.md`, Scope).

Other writers describe parts of this. Woolf dug "beautiful caves" behind her characters, where "the caves shall connect, & each comes to daylight at the present moment", which is a good test of drives and their origins. Le Guin called a novel "a medicine bundle, holding things in a particular, powerful relation to one another and to us". Gabaldon writes pieces where she can see things happening and glues them together. Martin's "Meereenese knot", his long struggle to make converging storylines line up, shows what this costs by hand.

## Leverage

A story is easiest to make satisfying at the structural level. One change to a drive, a question or a world constraint reaches every scene it touches. The same change made in prose has to be found and repeated by hand, and is usually missed somewhere.

A story in the writer's head is high-dimensional: threads, drives, the world and the telling all evolve together. A page is linear. Writing it down too early flattens the story into one order, and after that it stops evolving. That flattening is the main reason stories never leave the head.

So the app keeps the story in its high-dimensional form for as long as possible, and makes flattening cheap, late and repeatable:

- **Change things at the highest level where they apply**, and let the change flow down. Editing prose to fix structure is the expensive path.
- **The outline is not a document.** A list or a document is already linear. The structure is a graph, and lists, grids and outlines are views of it.
- **Rework in the abstract.** The writer can shift when something happened, change why a character acts, or change the events that made them want it, and see what each change touches. They jump between levels and sides in any order. See [Fluidity](#fluidity).
- **Prose is anchored, not compiled.** Each passage hangs off the scene or beat it tells. When a beat that has text changes, the Writing model changes that text as little as it can to match, and the old text is one press away. Without a model, or if that fails, the beat says that its text may not match. After other changes, `traceDependents` lists the prose that may be out of date, and the writer decides whether to rewrite it, redraft it with the AI, or keep it.

The words still matter a great deal: the same structure told differently is a different story. The difference is reach. A structural choice affects every scene it touches, while a sentence mostly matters inside its own scene. That's why prose can hang off the structure without being an afterthought.

## Construction

A building takes months of framing, wiring and plumbing that look ugly, then becomes beautiful in a few days of drywall and flooring. The finishing sets how it feels, but it can't save a flawed structure.

- **Inspect before the drywall.** The AI's most valuable work is checking the structure while it's still visible: stale promises, drives that never collide, world constraints the plot breaks, reveals that come too early. Reviewing finished prose is reviewing the drywall.
- **Finishing is fast, and that's where generation goes.** Voice, the choice of finetune and sampler control matter most here.
- **Finishing talks back.** Unlike a building, drafting a scene can show that the structure is wrong. The tool isn't a one-way pipeline. A scene that contradicts its beat asks: update the beat, or rewrite the scene?

## Arrangement

Story v2 implements durable books and chapters, including empty containers, while `Story.scenes` remains the only telling order. Migration, placement and the shared CLI/agent command contract are in [Durable books and chapters](manuscript-containers.md).

The model is film editing, not a compiler. Footage is shot against a script, but the film is made in the edit.

- **The structure is the script**: who wants what, what happens, what the reader is waiting for.
- **The prose is the footage**: passages attached to scenes or beats, hand-written or drafted.
- **The arrangement is the edit**: which scenes go in which chapters, and in what order. It belongs to the telling layer and is held separately from the prose.

Moving a scene to another chapter, or reordering passages within a scene, changes the arrangement, and the prose travels with it. Chapters are packaging over scenes, not containers that own text. The manuscript is a view assembled from the arrangement, never a stored document. This amends decision worldcrafter-9zj1, which already made the manuscript outline a layer that references scene documents: scenes and entries stay documents, but a scene is a structural unit first, and its prose is a set of passages anchored to its beats (decision worldcrafter-ok5a).

Prose has seams. It refers outward ("later that night", a pronoun whose antecedent was two scenes back, a character acting on something the reader hasn't learned). After a move, these can break:

- **question-order breaks**: a question progressed or answered before it opens
- **story-time breaks**: constraints in `story-time.md` that the new order contradicts
- **seam passages**: the openings and closings that tie a scene to its neighbours

The app doesn't flag these as a group yet. Catching a character acting on something the reader hasn't learned also needs a record of what a scene relies on. The model doesn't have one; mission `worldcrafter-whvh` plans it.

## Layers

The story has four layers, each running from coarse to fine (snowflake-style: premise, books and chapters, scenes, beats, prose). They aren't stages: the writer moves between them in any order.

| Layer | What it holds | Narratology |
|---|---|---|
| World | places, peoples, systems, history (macro and micro, after Jemisin) | |
| Story | actors, drives, events, and how they collide | fabula |
| Telling | point of view, narrative order, reveals, what's hidden, parallels | syuzhet |
| Prose | voice: rhythm, sentence length, diction | |

The world exists before the story to some degree, but only as deep as the story needs (Sanderson's third law: expand what you have before adding something new). World and story shape each other both ways. A story need asks the world a question ("this scene needs a place where X is possible"). A world fact constrains the story ("that can't happen there, because…"). Constraints matter more than decoration (Sanderson's second law: limitations are more interesting than powers).

The unreliable narrator is out of scope. What the narration itself states is true in the world. Characters can still tell or believe false things, and a scene can reveal such an account: that is a `Version` or a `Knowledge` record, not narration.

## Primitives

These are what the tools reason about.

- **Actors**: characters and organisations.
- **Drives**: an actor's want or intention, what's at stake, and what it will do about it. Drives oppose, ally or compete. They are the engine: *why* things happen. A drive links to the events that created it, so reworking those events reaches it.
- **Questions**: what the reader is waiting for. A question opens at a scene, makes progress, and is answered (Sanderson's promise, progress and payoff). Every MICE thread reduces to one: will she get out, who did it, will he become whole, will order be restored. Questions are about reader knowledge, so they belong to the telling layer and use the "revealed" model in `story-time.md`.
- **Open questions**: what the story's makers haven't decided, such as "why did he leave?". An open question holds candidate answers and what each would connect to, and it can also record a conflict someone has noticed. When its chosen answer is replaced or withdrawn, the old answer stays on the question as superseded, with what replaced it, so a rework keeps its history; the readable form leaves that history out. These aren't the questions above, which are what the reader is waiting for.
- **Events**: what happens, with a summary, placed in story time. An event can be recorded as the cause of another; an effect placed before its cause, or a circle of causes, is reported as a contradiction and kept.
- **Scenes**: units of the telling, where drives collide and questions move. A scene records which actors are in it.
- **World facts** record discrete secrets, truths and rules. The article’s mutable attributes live in `EntityState`.
- **Deliberate gaps**: a gap the team has judged fine, such as a drive that comes from temperament and no event, or a story-wide one such as having no reader question yet. Each mark names the gap, the record it's about (or the whole story) and a reason, and the story keeps the marks in one list of their own; the gap report stops listing a marked gap.

- **The other records** the bible stores include versions, knowledge, objects, participants, counts, relationships, memberships, entity states, Etudes and World Wiki articles. [Records](#records) and the types in `story.ts` describe them.

## Lenses

These are what the writer thinks in. They are named, writer-owned groupings over the primitives. The AI can propose them and fill in membership directly, and the writer's corrections win.

- **Threads**: usually anchored on one or more questions, pulling in the actors and drives that push on them and the scenes and events they pass through. A thread can also be a motif or a parallel that has no question. Tools don't need to understand threads, so a thread that fits no pattern breaks nothing. Threads are the rows of the weave grid (scenes × threads).
- **Arcs**: one actor's drives and state traced across scenes.

Neither is a record of its own. The closest record today is the `Etude`, which follows a situation between events or an arc across scenes ([What holds in a scene](#what-holds-in-a-scene)).

## Tools this enables

Some of these exist, and some are still ideas. Each says which.

- **What this touches** (`whatThisTouches`): from any character, event, drive, question or scene, or from a candidate answer, everything linked to it. It is the review list after any change. For a candidate, it reports the connections the candidate declares, and one step on from each. It follows links only, so what free text merely mentions is out of its reach.
- **What may be out of date** (`traceDependents`): records and prose that may still state the old version after a change, each with the reason it is suspected. A beat that links the record comes first, with the paragraphs written for it, before text that only shares words with it.
- **What isn't woven in** (`storyGaps`): a drive with no origin, a drive nothing opposes, a scene with no drive under pressure. These are prompts for a sketch, and any of them can be marked deliberate. A person with no drive is not one of them.
- **What contradicts** (`storyContradictions`): impossible orders in story time, effects before their causes, knowledge or memberships that end before they start, counts past their totals or moving the wrong way, open questions marked as conflicts, a beat that shows something earlier than the beat before it did without being a flashback, a set-up that follows its payoff or reveal within a scene, and a `reliesOn` that nothing told before has established. Only beats with links are checked. The set is fixed in code. Laws of one world are rules of its own ([World rules](world-rules.md)).
- **Scene check** (`sceneCheck`): what happened before a scene, what its viewpoint character knows as it opens, and what the reader has been told. It informs and doesn't judge.
- **What is left hanging** (`looseThreads`): questions, set-ups and wants still open as a scene ends. It feeds What happens next.
- **Drafting a beat** (`beatWorldContext`): what prose for one beat may be written from. It is the scene as that beat finds it, so nothing that a later beat tells is in it, and what a later beat reveals is withheld.
- **Playing an actor** ([Simulation](simulation.md)): "given what X wants and knows at this point, what would X do?", answered by a model that is given only what X knows.
- **Pacing** (`analyzePacing`): what each scene turns, and four signals: a stretch of scenes that turns nothing, a set-up not named again, a question not answered, and a drive or Etude that goes quiet between scenes ([Pacing](#pacing)).
- **What an edit would do** (`evaluateCounterfactual`): the contradictions and rule findings a supposed edit adds and resolves, the fixed events it touches, what the reader would be told elsewhere, and how the pacing would change ([Supposing an edit](#supposing-an-edit)).
- **Collision map, seam check and weave grid** (ideas, in no current mission): drives that never meet on the page, transitions that a move has broken, and threads across scenes.

### Pacing

`story/pacing.ts` reads records only, never prose, and gives no score. What a scene turns is what the events it shows change, and what it and its beats reveal, imply, set up, pay off, open and answer.

A signal says that something stands out beside the story's own pace, not that it is wrong. So each is measured against the same story, and stays silent where there is nothing to measure against:

- **A quiet stretch** is three or more scenes in a row that turn nothing, in a story where most scenes with links turn something. A scene with no links is a sketch, not a quiet scene, and ends a stretch.
- **An unpaid set-up** has gone five or more scenes without being named, and more than twice as long as the story usually takes to pay one off. A story that has paid nothing off yet gets none.
- **An unanswered question** is measured the same way against the questions the story has answered. An open question left open on purpose gets none. A reader question can't be marked so.
- **A thread that goes quiet** is a drive or a story-wide Etude seen in at least three scenes, with a gap of five or more scenes that is more than twice its usual one.

### Supposing an edit

`story/counterfactual.ts` applies an edit to a copy in memory, with the commands a real edit uses, and compares the two stories. It saves nothing. `evaluateStoryDiff` is the part that needs no rules, and is synchronous. `evaluateCounterfactual` also runs the world's rules on both stories.

- **A rule that didn't run says nothing.** If it failed or never started on either side, or the edit rewrites it or turns it off, it is listed under `ruleErrors` or `skippedRules`, and none of its findings count as added or resolved.
- **Resolved can mean gone.** Removing a record also removes what was wrong with it.
- **Deciding is not fixing.** Choosing a candidate for an open question is reported under `decisions`, not as a resolved contradiction. No repair is proposed.
- **Contradictions are compared by the records they are about**, not by their wording, so renaming something neither breaks nor fixes anything.
- **An order that can't hold is compared by what clashes** (`time/clashes.ts`): the smallest set of dates, orders and part-of links that can't all be true. Any of the story's dates can lie on the same circle, so the circle can't tell one clash from another. Clashes over the same years are listed as one contradiction, which counts as resolved only when all of them are gone.

`bun scripts/measure-diff.ts` times both on a story of 200 scenes with ten beats each.

## What a scene's beats tell

`app/src/story/scene-links.ts` puts a scene's beats and its own links together, and everything that asks what a scene tells reads the result (`storyWithBeatLinks`). A story whose beats have no links comes back as the same object, so it behaves as it did before beats had any.

- **For later scenes**, a scene tells what it links itself and what any of its beats does.
- **For a beat**, the reader has been told what the scenes before it tell, and what the beats before it in its scene do (`toldBeforeBeat`). Reordering the beats changes that.
- **The scene's own time** leaves out events that only a flashback beat shows, so a memory doesn't move when the scene opens.
- **`reliesOn`** of a beat counts for its scene unless an earlier beat of the scene told it.

Only reading works this way. Editing a scene, and showing its record, use the links the scene itself has. The types hold to it: `storyWithBeatLinks` gives a `StoryView` of `SceneView`s, which can't be passed where a `Story` or `Scene` is wanted, so a scene with its beats' links can't be saved as the scene's own. A function that hands back a scene to edit, such as `sceneOfDocument`, returns the stored `Scene`. A paragraph that belongs to no beat is written from the whole scene's view.

## How the plan changed

Adopted on 2026-10-29 (worldcrafter-uicb). The rebuild mission (`.atelier/missions/worldcrafter-3otd/mission.md`) was narrowed to the foundation it had mostly built, and the story model continues as its own mission in `docs/strategies/structure-first.md`. Recognition, discovery and bookkeeping, AI edit proposals and talk pages moved to the backlog, to be re-planned under this model. Story time, AI segments, provenance and stable IDs keep their place.

The first version was headless: a CLI and a skill over one readable file per story, tested by a comparison against the same agent with plain notes (decision worldcrafter-2y4g). A screen was to wait for a verdict that supported it (decisions worldcrafter-45an and worldcrafter-zybl). The 2026-11-22 direction below replaced that plan.

On 2026-11-22 Sumeet directed that the story live in a typed store rather than in files on disk (mission worldcrafter-r7vd). The bible in `app/src/story/` is now the app's story schema, persisted through `StorageAdapter` (memory and IndexedDB) by `app/src/story/store.ts`, and each scene links to the Plate document that holds its prose. The readable file stays the CLI's and the skill's format, and parses into the same `Story`. `app/src/world/`, `app/src/outline/` and `app/src/time/` stay in place for what still reads them: the Wiki's one-time migration of legacy entries, and generation's legacy world context (`gatherWorldContext`), which finds nothing in a world made since.

## Records

Decision worldcrafter-ddha settled how the primitives are stored:

- Drives and questions are their own typed records, not entries or facts on entries. Actors were to stay entry documents; the unification rule below replaced that. A drive links to its origin events. A changed motivation is a second drive with its own origins, until arcs show whether drives need changes anchored to events.
- Beats are optional, inside scenes, and story records of their own, in the order the scene lists. Which paragraph belongs to which is stored beside the scene's document. A passage anchors to a beat if there is one, otherwise to its scene.
- A scene is a telling unit that depicts one or more events. `depicts` is descriptive: the scene's own event, placed in story time, alone says when the scene happens. A flashback is placed earlier, and also depicts the earlier events it shows.

The headless file keeps actors and scenes as records (decision worldcrafter-2y4g). A `Fact` is a discrete truth, rule or secret worth tracking through a disclosure. Biography belongs in article notes, a one-off occurrence in an event, and belief in `Knowledge`. Existing facts remain readable.

### What holds in a scene

`worldStateAt` in `app/src/story/world-state.ts` reads story time as an event opens. Legacy fields and new records use the same comparison in `time/holds.ts`. A change takes effect after its event ends. A value may hold, be absent or be uncertain. Uncertainty retains the possible values and their sources so a reader of the data can distinguish a transfer in progress from missing or contradictory ordering.

- `EntityState` records a resulting value for a subject and normalized attribute, either initially or at one event. A baseline and an event named `baseline` have distinct keys. Use `location`, `status` and `heldBy` for those attributes. Inventory is the inverse of the item’s `heldBy` reference. For a migrated article a typed history supersedes the matching legacy field, even when the value is absent or uncertain. Other legacy fields remain in use.
- `Relationship` records a bond from one subject to another. Its predicate reads both ways unless it gives an inverse role. Group ties still use `Membership` and the co-author writes them in `actors.memberOf`. Both use optional start and end events. `Count.about` links numeric ranks, reputations and supplies to their subjects. Each measurement gives a value at an event.
- A World `Etude` follows a situation between optional start and end events. Its status is dormant, active, ended or uncertain. A Story `Etude` spans the first through last scenes attached by `EtudeLink` in manuscript order. Moving those scenes changes the arc. Neither status is stored. An optional `trajectory` says what happens next if nobody steps in.

`sceneWorldContext` anchors the scene at `sceneEventId(documentId)`. A saved placement wins. Otherwise the scene can open with a depicted event only when the chronology establishes that it starts no later than every other depicted event. With no known opening the scene carries a placement hint. A transfer inside a span of depicted events makes ownership uncertain for that span. Wants are read at the opening because a want can motivate the scene that resolves it. Two unordered origins can agree that a want is alive even when no single origin can be named as the latest.

Prose requests keep the scene's cast, events and clues and mark what earlier scenes told the reader that the viewpoint character doesn't know. A scene can reveal a belief it creates or put pressure on a want it starts. Those links stay in the request even though the opening cannot yet state them as true. The reader also remembers a belief after the character gives it up.

Revealing or withholding someone's knowledge also controls when the request may disclose what they know. This applies through other people's knowledge, chosen answers, versions of hidden events, and facts and counts about hidden subjects. The scene, reader history and World cards keep the text of a record the scene or an earlier one showed. For example, the reader can hear a version of a wreck before learning what happened, or see a question without its answer. If a knowledge label would repeat a hidden fact, the clue keeps only its reference. A count reserved for a later reveal also keeps only its reference until then. A relationship or an entity state cannot itself be a reveal target. A reveal on a legacy field does not hide an entity state that replaces it.

The unification rule of mission worldcrafter-r7vd (approved by Sumeet on 2026-11-22) takes the file's side for the app, superseding ddha's entry-document split. Mission worldcrafter-ux8o finished it, and the boundary it draws is:

- **World** is the diegetic side: what is true in the fiction, whether or not it is ever told. Its records are actors, objects and `WorldEntity` records, each an article of the World Wiki, filed in `WikiFolder`s. An article's structured record has its kind, notes, drives, membership, knowledge, facts that name it, events it takes part in, and counts. Its prose, if any, is a Plate document it links. Facts, events, drives, knowledge and counts are World too: they are what happened and who knows it.
- **Story** is the narrative side: how the world is told. Its records are scenes in telling order, packaged by `bookId` and `chapterId`, each linking the Plate document of its prose. What a scene does to the reader lives on the scene: `depicts`, `pressures`, `reveals`, `implies`, `withholds`, `plants`, `paysOff`, `viewpoint` and versions told by an actor. An optional `reliesOn` names what the scene takes as established before it opens.
- The two meet only through refs. A scene names the articles, facts and events it tells; an article finds the scenes that tell it with `entityBacklinks`. Neither holds the other's text. A document belongs to one article or one scene, never both, and folders never change telling order.

The rules in detail:

- Actors and scenes are plain records in the bible, not entry documents.
- The World Wiki (mission worldcrafter-ux8o, item worldcrafter-htym) settles that: places, cultures, magic systems, technologies, natural laws, species and notes are `WorldEntity` records in the bible, named by an `entity` ref anywhere a ref goes. An actor, object or entity is a Wiki article: its optional `documentId` names the Plate document of its prose, and its optional `folderId` the `WikiFolder` it sits in. Folders nest; removing one moves what it holds up a level, so no article or document is lost. `app/src/story/wiki.ts` makes the starter folders once per world and turns each legacy `worldEntries` record into a bible record linked to the same document, also once. The legacy records stay, since their fields and relations have no home in the bible yet, but nothing writes new ones: the rail's World tree, the Article sheet, mention marks in the prose and the tab strip all read the bible. Mentions use an article's own `aliases`, and also a migrated entry's stored ones, read once when the world opens (`loadLegacyAliases` in `app/src/app/world.ts`). The `?demo` world (`app/src/demo/ninefold.ts`) is seeded the same way, with no outline, legacy timeline or world entries: its bible, then `prepareWiki`, then `addArticleDocument` for each article's prose. One document is one article: `setArticleDocument` refuses a document another article or a scene links. Two devices can still migrate one entry differently, each linking a same-named record the other doesn't hold, so after a merge two records can link one document. Every open folds one into the other (`reconcileArticles`), keeping a record migration didn't make and then the lowest ID, and points everything that named it at the survivor. Names alone never fold records: namesakes stay apart. An `alias` record keeps the folded ID resolving (`resolveRef`), so a talk topic or agent session scoped to it still finds the article. `entityBacklinks` in `app/src/story/queries.ts` lists the scenes, facts, events, drives and open questions that name a record.
- A `Scene` names the Plate document that holds its prose with `documentId`: a `StoredDocument` whose content tree keeps its block IDs and AI segments. A scene sketched before any prose exists has none, and two scenes never share one (`setSceneDocument`). `sceneDocuments` in `app/src/story/store.ts` reports each scene's prose as linked, unlinked or missing, and any document two scenes share.
- A scene's optional `bookId` and `chapterId` name the `Book` and `Chapter` records it sits in. Packaging only: the telling order is the order of the scenes. See [Durable books and chapters](manuscript-containers.md).

`StorageAdapter.storyRecords` stores the bible one record per item, so devices can sync and merge it record by record (`worldcrafter-4t98`, `worldcrafter-ji5d`). Each record's ID is built from the item's own identity, with its parts URI-encoded: `actor/mara`, `cause/storm/wreck`, `participant/wreck/actor/ivo`, `position/wreck/log`. Drive turns and relations stay inside their drive, and candidates inside their open question. These records are singletons: `story` (version and premise), `worldMetadata` (craft defaults and authored times, once it has any), `scratchpad` (once there is one), `timeline` (its version and world unit), `eraConfig` (the world's eras, only once it has any), `sceneOrder` (the scene IDs in telling order) and `wikiSeeded` (present once the starter folders were made). The starter folders' IDs and the `wikiSeeded` record are the same on every device, so two devices that each seed a world merge into one set. A `migratedEntry` record per document marks a legacy world entry already made a record. A save writes only the records whose content changed, stamped with the caller's `updatedAt`, and deletes the records of items the story no longer has, in one atomic batch. A load assembles the records into the file's shape and checks them with the file's own checks, so a bad record fails the load and names itself. A scene that `sceneOrder` doesn't name loads after the ones it does, by ID, so a bible whose records arrive apart still loads. Adding the collection moved the IndexedDB schema to version 2; a version 1 database upgrades with its records kept. Deleting a record leaves a tombstone with its `deletedAt`, as in every synced collection, so another device can learn of the delete; tombstones moved the schema to version 4.

## Sources

- Brandon Sanderson, 2025 writing lectures: [plot](https://www.brandonsanderson.com/blogs/blog/brandon-sandersons-2025-guide-to-plot-lecture-2) and [structure](https://brandonsanderson.com/blogs/blog/brandon-sandersons-2025-overview-of-story-structure-lecture-3); [Sanderson's Third Law](https://brandonsanderson.com/sandersons-third-law-of-magic/).
- Mary Robinette Kowal, MICE quotient: [Writing Excuses](https://writingexcuses.com/?p=16418).
- N.K. Jemisin, macro and micro worldbuilding: [Cornell Daily Sun](https://cornellsun.com/2023/10/12/n-k-jemisin-gives-bartels-world-affairs-lecture-speaks-on-building-a-better-world/).
- Ursula K. Le Guin, *Steering the Craft* (point of view, sentence length, crowding and leaping); [*The Carrier Bag Theory of Fiction*](https://prezi.com/wd4n6iucv52i/the-carrier-bag-theory-of-fiction/) (the quotation is from secondary sources, not checked against the essay).
- Vladimir Nabokov, *Strong Opinions*: [Nabokov Society](https://nabokovsociety.org/node/1620).
- Virginia Woolf, diary, 30 August 1923: [Blogging Woolf](https://bloggingwoolf.org/2023/08/30/virginia-woolf-100-years-ago-today-on-writing-mrs-dalloway/).
- Diana Gabaldon: [Goodreads Q&A](https://www.goodreads.com/questions/497460-hi--i-was-wondering-about-your-writing) (not checked against a primary source).
- George R.R. Martin, the Meereenese knot: [A Wiki of Ice and Fire](https://awoiaf.westeros.org/index.php/Meereenese_knot).
- Keith Johnstone, *Impro* (reincorporation; from memory, not checked against the book).

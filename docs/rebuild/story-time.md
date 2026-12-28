# Story Time

Status: proposal (2026-10-17). Settles the story-position decision (`worldcrafter-3ajq`). Prior art comes from Campfire, World Anvil and Aeon Timeline (see the bottom of this doc).

## Principles

1. **World-first.** The world's timeline is the truth. The manuscript is one view into it, presented in its own order.
2. **Time is local.** Relativity, alternate dimensions, stasis fields and time travel mean there isn't always one clock that applies to everyone. A global calendar is still the default reference, but it is a reference frame, not the definition of time.
3. **The AI does the bookkeeping.** We don't shrink the model to keep it cheap to maintain by hand. If a structure is useful but tedious (scene breakdowns, date conversions, ordering constraints), the AI keeps it up to date and the writer corrects it.

## Model

### Events and happens-before

- An **event** is anything that happens: a scene, a battle, a birth, the founding of a city. A non-scene event has a label and a summary. Every **scene is an event** by default. Backstory events don't need a scene.
- An event can have `tags`, a `location` (a ref to the record it happens at) and `canon: true`, which says it happens whatever else changes. Each is optional and is left out of the record while it is unset. `setEventDetails` sets and clears them.
- Events are ordered by **happens-before** constraints: `before`, `after`, `during`, `simultaneous`, optionally with a duration ("three days after"). This is a partial order. Two events with no path between them are *unordered*, and the model treats their relative order as unknown.
- An event can be **part of** another: a duel in a battle, a battle in a war. `TimeEvent.parentEventId` names the bigger one, to any depth, and an event is part of one other at most. Chronology reads it as `during`, so a part lies within the whole, and a date that says otherwise is a contradiction. Use a `during` constraint, not a parent, for an event that only happens while another goes on. An event can have both.
  - Removing an event moves its parts up to what it was part of. A command refuses a parent that doesn't exist or that would make a loop.
  - Two devices can still make a loop or leave a parent missing, so `resolveEventHierarchy` (`app/src/time/hierarchy.ts`) settles both when the story is read, the same on every device. A loop opens at the event in it with the largest ID, which then stands on its own, and the timeline reports an `event_cycle` that stops nothing. An event whose parent is missing stands on its own, silently. What is stored isn't rewritten, so undoing the deletion puts its parts back.
- Happens-before is the one ordering that holds whatever the clock: it is the order of cause and effect. It still works when clocks disagree (relativity, dimensions, stasis), which is why it's the core rather than dates.

### Frames and clocks

- A **frame** is a clock that some part of the world keeps:
  - the **world frame** (the global calendar, which every world has)
  - optional frames for a dimension, a ship, a pocket realm, or one person's own time
- An event can have a **position** in one or more frames. A position is an interval with a precision, such as "spring of 1203", "day 40 aboard", or "sometime before the war". Nothing has to be dated.
- Frames are related by **correspondences**:
  - **Sync points:** "the ship's return happens in world year 1243 and ship day 3,650."
  - **Rates:** "between these events, one day in the Fae realm is a year outside."
  - **Pauses:** "Ardelia's clock stops between being sealed and being freed."
- An **entity can follow a frame.** Ages and elapsed time are computed in the entity's own time, so a character in stasis doesn't age while the world goes on without them.
- A **calendar** is a display format over a frame (eras, months, moons). It isn't a separate model. Converting between calendars and frames is bookkeeping, done by code where a rule exists and by the AI where it doesn't, and the result is stored with its derivation so it can be inspected.
  - **Eras** are the first of it. The `eraConfig` record lists the world's eras: a label ("BL"), a name, a direction, the epoch they count from and, optionally, the year it is now. `app/src/story/eras.ts` reads "40 BL" into a position and writes a position back as "40 BL". Positions stay plain numbers of world years, so naming or changing eras moves nothing.
  - A forward era's year N is `[epoch + N, epoch + N + 1)`. A backward era's year N is `[epoch - N, epoch - N + 1)`, so its year 1 ends at the epoch and it has no year 0. Fractions of a year are read only in a forward era.
  - Eras apply where the world's unit is the year. Elsewhere they are kept and not shown.

- **Positions** (decided 2026-10-17, from the build): a position is an interval `[start, end)` in one frame, with `end = start` for an exact moment, and an optional precision label used only for display. Positions are turned into ordering constraints against their frame's clock, so positions and constraints form one order, and a conflict between them is a contradiction. On a frame that may pause (a rate-0 correspondence, or a usual rate of 0 or unknown), one reading lasts a stretch of world time: two events at the same reading are not simultaneous, only both within that stretch (2026-10-18, from review). The world frame never pauses, so one reading there is one moment. An event with a position in two frames is a sync point. "Sometime before the war" stays a constraint, not a position.
- **Frame time orders events** (decided 2026-10-18, from S10 validation): an event positioned in a frame but not in that frame's reference frame gets a derived interval on the reference clock, and that interval orders it the same way a position would (a conflict with a constraint is a contradiction). The rule, one level deep:
  - The frame's clock c(t) at reference time t never runs backwards. Its rate at t is bounded: the correspondence's rate where a correspondence certainly covers t (from the latest its `from` event can end to the earliest its `to` event can start, by their reference positions); the usual rate or the correspondence's rate where one might cover t (a fuzzy bound, or an event with no reference position, which might be anywhere); the usual rate elsewhere. An unknown usual rate is anywhere from 0 to infinite.
  - A sync point at reference time [ps, pe] and frame time [qs, qe] bounds the clock: c(t) is at most qe plus the fastest the clock can run from ps to t, and at least qs plus the slowest it can run from pe to t (both signed, so they also bound times before the sync point).
  - An event at frame time [fs, fe] starts no earlier than the first t where the upper bound reaches fs, and ends no later than the last t where the lower bound hasn't passed fe. The nearest sync point on each side (by frame time) gives bounds, which are intersected and then widened by a rounding margin (one part in 10^9).
  - Either side can stay open, and an open side orders nothing. With no sync point the event stays unordered, as before. Across a pause, a frame time the clock holds throughout maps to the whole pause ("sleep at world 1000 and her year 30, wake at world 1100 and her year 30": a dream at her year 30 lies somewhere in [1000, 1100]). With an unknown usual rate, a later frame time is only known to be later.
  - The rounding margin is relative to the largest input involved (the sync point, the correspondence bounds, frame times divided by the slowest running rate), not to the result, so an event near 0 derived from a sync point at 45,000,000 still contains its true time.
  - Elapsed time uses a derived interval where the event has no position on the frame being measured.
- **Durations are checked** (decided 2026-10-18): the duration of a `before` or `after` ("ten years after") is the gap from the end of the earlier event to the start of the later one, on the duration's frame. Where positions (or derived intervals) make that elapsed time known, a duration that can't fall within it is an error (`inconsistent_duration`), as a contradiction is. Durations don't yet derive positions.
  - **Durations are loose by unit** (decided by Sumeet, 2026-10-18): a duration without an explicit precision is as precise as its unit suggests, plus or minus half a unit. "Ten years" is 9.5 to 10.5 years, "three days" 2.5 to 3.5 days. An explicit tolerance tightens or widens it: 0 is "exactly", and any other value is a ± bound in the duration's unit. The check passes when some value within the tolerance is a possible elapsed time; rounding slack is relative to the largest position involved.

### Two orders

- **Chronology:** happens-before, plus positions in frames.
- **Narrative order:** the manuscript outline (book > chapter > scene). The outline is required, because narrative order comes from it. Under the story model (`story-model.md`), this outline is the arrangement: chapters are packaging over scenes, and the manuscript is a view assembled from it.
- By default a scene is placed **after the main line**, so a linear story costs nothing. The main line is the latest scene that continues the story: an unplaced scene follows it and becomes the new main line. Flashbacks, time skips and parallel POVs override the default, and the AI proposes the override from cues in the prose ("years earlier…"). Decided by Sumeet (2026-10-17):
  - A placed scene (a flashback, a parallel scene) doesn't move the main line, so the scene after a flashback returns to the present.
  - A placed scene that is known to come after the main line (a time skip) becomes the new main line. So can any placed scene marked as *continuing* the main line, which covers a flashback that runs over several scenes.
  - A placed first scene, such as a flash-forward prologue, doesn't start the main line.
  - Where the default is a guess (the scene right after a placed scene that doesn't continue), it stands but is surfaced as a hint for the bookkeeping pass to confirm. A scene with nothing to follow is unordered, and its facts are reported as uncertain.

### Facts change at events

- A **fact change** is anchored to an event: "from the coronation, Aldric is king." The anchor is an event ID, never a stored number.
- **Holds at scene S:** a fact holds at a scene if its change happens before that scene, and no later change to the same fact also happens before it. When the ordering is unknown, the fact is passed to the model as uncertain, not guessed.
- **Changes during a long event** (decided by Sumeet, 2026-10-17): when a change is anchored to an event that lasts a while ("the border moved during the war"), the fact doesn't hold before the event starts, holds after it ends, and is uncertain during it. A scene's own changes don't hold at that scene; facts are read as the scene opens.
- **Revealed at:** the first scene in narrative order that shows the fact. Discovery records this from the source paragraph.
- **Arc:** an entity's sequence of fact changes ("Ardelia's arc"). It's a view, not a separate thing that's stored. The arc lens in `story-model.md` adds an actor's drives to it.

### What generation sees

For the scene being written, context includes:

- facts that **hold** at its event
- facts **revealed** before its position in narrative order, which can be stated openly
- facts that hold but **haven't been revealed** yet, marked "known to the author, not yet revealed to the reader"

This makes a new kind of check possible: "this scene reveals X before chapter 20."

## Bookkeeping by AI

This is the theatrical-production *script breakdown*, kept up to date automatically:

- **Scene breakdown:** split chapters into scenes and annotate each one with POV, characters present, setting, props, events and fact changes.
- **Time placement:** turn prose cues ("the next morning", "a decade before the fall") into happens-before constraints and positions.
- **Conversions and arithmetic:** dates across calendars and frames, ages in an entity's own time, durations.
- **Consistency:** report constraint contradictions ("A is both before and after B"). These open a talk-page topic.

Rules that keep the AI's bookkeeping from becoming the writer's work (decided by Sumeet, 2026-12-23, `worldcrafter-opgy`):

- **What the AI writes counts the same as what the writer writes.** It isn't marked as inferred or unconfirmed. A mark like that asks the writer to check thousands of disconnected details, which is the work the AI is there to take away.
- **Nothing waits for confirmation.** Bookkeeping is applied as it is made. The writer changes a value where they notice it's wrong.
- **History says who wrote what.** The change log records the origin of every write, and Undo takes one back (`history.md`). That is there for a writer who goes looking, and it asks nothing of one who doesn't.
- **A background pass must not undo the writer's corrections.** How it tells is for the item that builds the pass (`worldcrafter-8agg`) to settle, without a mark the writer sees or has to clear.

## Out of scope for now

- calendar editors and timeline visualisations beyond a simple list or graph
- storylines (named POV or subplot lanes). Add them if filtering by arc isn't enough.
- branching or alternate timelines as separate worlds. Frames cover dimensions, but "what if" branches are a different feature.

## Open questions

- How eagerly bookkeeping should run on slow local models. Probably once per scene when the writer leaves it, cached by content hash.
- Whether the writer marks a scene "not happening in story time" (dreams, visions) or the AI infers it.

## Prior art

- **Aeon Timeline:** separate chronological and narrative orders over the same events, and undated events can still be ordered. It is the closest model, but it's maintained by hand and has a reputation for being heavy.
- **Campfire:** dates are mandatory (reviewers dislike this). Its **Arcs** graph how a character changes over time, built from linked timeline events. Users create one event per scene by hand.
- **World Anvil:** custom calendars and eras. Ages are computed from a single Year 0, and parallel calendars were declined. Manuscripts aren't linked to time.
- **Novelcrafter:** progressions are anchored to manuscript position (story-first).
- Sources:
  - https://www.aeontimeline.com/whats-new/introducing-aeon-timeline-3
  - https://reedsy.com/blog/guide/book-writing-software/campfire-write-review/
  - https://isobellynx.com/blog/writing-tips/campfire-writing-app-what-can-you-do-with-the-free-modules/
  - https://www.worldanvil.com/community/voting/suggestion/0da6fc5e-f2d8-46ef-8995-1ae449e967f8/view

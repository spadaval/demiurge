# Decisions: Unified World Wiki & Bible Migration (`worldcrafter-ux8o`)

Settled with Sumeet on 2026-12-06 during the `/shape light` pass (`.atelier/missions/worldcrafter-ux8o/shaping-world-ontology.md`):

1. **Diegetic (World) vs. Narrative (Story) ownership boundary:**
   - **World** owns what exists and happens in-universe: Wiki articles (`People`, `Organizations`, `Places`, `Cultures`, `Magic`, `Technology`, `Natural Laws`, `Species`, `Objects`, `History`, `Notes`), `Actor`s, `Drive`s, `Membership`s, `StoryObject`s, atomic `Fact`s, `Timeline`/`Event`s, `Cause`s, `Version`s, `Knowledge`, and `Count`s.
   - **Story** owns how *this* manuscript tells it: `Scene`s in telling order (`Book › Chapter › Scene`), `Reader-Order`, `viewpoint`, `pressures`, `reveals`/`implies`/`withholds`/`plants`/`paysOff`, `ReaderQuestions`, `OpenQuestions`, and `Contradictions`.
2. **Wikipedia Article + Infobox model (not giant forms, not unstructured-only wiki):**
   - Wiki articles are freeform Plate prose first; structured relational facets render as a compact Infobox beside/above the prose. Atomic `Fact`s remain single-sentence claims promoted when continuity/reveal tracking is wanted.
3. **One canonical identity per entity:**
   - A Character/Organization article *is* its `Actor` record; an Object article *is* its `StoryObject` record; non-actor kinds are first-class `Ref` targets. Optional `documentId` keeps quick graph sketches lightweight.
4. **Arbitrary nested folders with pre-created starter folders:**
   - Chosen over rigid Kind-only trees so writers can organize like an IDE/Obsidian vault while still getting a clean out-of-the-box structure. The initial starter-folder set (`People`, `Organizations`, `Places`, `Cultures`, `Magic`, `Objects`, `History`) is a reversible default of ordinary editable/deletable folders, seeded once via a persisted marker.
5. **Migrate real-world Manuscript rail & layers before/with the UX overhaul:**
   - Fixes the `?demo`-vs-real-world seam so Mission `worldcrafter-ejbb` builds on real data.

Settled by the mission lead on 2026-12-06:

6. **An older build may refuse a story with the new record kinds (plan review `1-pw7v.7`):**
   - `storyFromRecords` returns `invalid_story` for a record kind it does not know. Once a device on the new build saves a `WikiFolder` or a non-actor entity and sync delivers it, a tab still running an older build cannot load that story until it reloads.
   - Accepted. Demiurge has one user, a reload picks up the new build, and no change made now can reach a build that is already deployed. Skipping unknown kinds instead would let an old build save a story with records missing, which is worse than refusing to load.

7. **Legacy-entry migration is settled per device; its cross-device ordering waits for app sync (`worldcrafter-htym` review finding `3-wpul.1`):**
   - Migration makes one record per legacy entry (`entry-<documentId>`), and links the entry to an existing unlinked record of the same kind and name when the migrating device holds one. Two records linked to one document fold into one, leaving an alias.
   - If a device receives another device's migration before it migrates, it skips the entry and never links its own same-named record, so both records stay. The finding is real for the functions as written.
   - It cannot happen in the app today: nothing calls `syncWorld` (`worldcrafter-zvj0` is open, and `docs/rebuild/sync.md` says the backend is left uncalled), so no device ever receives another device's records. Name matching is a guess made from the records a device holds, so no one-time step makes it independent of sync order; the proposed per-device step had the same hole when the entries arrive after it has run.
   - Accepted for this mission. `worldcrafter-zvj0` owns it: it decides when `prepareWiki` runs relative to a device's first sync, and what happens when two devices' separate worlds first meet.

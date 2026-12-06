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

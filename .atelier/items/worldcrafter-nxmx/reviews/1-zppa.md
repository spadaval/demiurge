---
schema: atelier.review
schema_version: 3
round: 1
commit: 63dda77c941e8782db50c13e9b5a91003b79cb23
reviewers:
- thread:delegated-task:command%3Amcp%3A928fcc0a-bdc4-4327-81b5-dc2230fde373%3Adelegate-task%3Areview-worldcrafter-nxmx-r1
model: null
verdict: changes
created_at: 2026-12-26T04:44:03.021Z
---

## Summary

The shared time engine, `worldStateAt`'s purity, the prompt budget and the orphan link fix hold up. The prose request does not: it gives away some later secrets, and it drops things the scene itself puts before the reader.

**Size**

- **Complexity: high.** It adds a resolver and a disclosure rule, and rewrites what every prose request contains.
- **Value: high.** Mission criteria 7 and 8 depend on it.
- **Risk of merging: high.** A wrong slip fails silently. The writer sees only worse prose or a spoiled secret.

The value is worth the cost, and I see no smaller change that gets it.

**What I checked**

- Read the diff except for parts of the write and inspect plumbing, which I read once without tracing every caller.
- `holds.ts`: legacy facts and new records both go through `valueAt`. The tests cover `absent` and all six reasons. `world-state.ts` imports no UI or storage code.
- Ran small stories and the lighthouse fixture through `buildContextPacket` with `forProse: true`, `worldStateAt` and the co-author tools. Findings 1 to 5 come from that output. Finding 6 also does, and finding 7 is from reading only.
- `bun scripts/eval-coauthor.ts --measure-only` gives 13,223 characters combined, or 13,231 serialized.
- `removeEtudeLink` removes a link whose target is gone and still refuses one whose target is in Trash.
- `bun run check:fast` failed for me. Two tests in `src/undo/merge.test.ts` passed their 60 second limit while other work ran beside them. This change does not touch that code, and the file run alone passed all 93 tests in 48 seconds. No other test failed. I do not count it as a finding.
- `bun run build` passes.

**Not checked**

- `check-private-terms.ts` exits 0 but skips the scan, because this machine has no denylist.
- No real model was run. I did not run the serial `bun run check`.

## Finding 1: Critical: A later secret reaches an earlier scene through the answer, version or count that names it

Recommendation: fix now

This breaks the Done when line on `sceneWorldContext`, "zero future-secret or uncertain-future leaks". `hidden` in `app/src/story/world-state.ts:307-341` holds only the exact ref a scene reveals or withholds, plus the fact behind a knowledge record. Three cases leaked:

- **Question and answer.** In the lighthouse fixture, make `confession` reveal `open-question:why-leave` instead of its candidate. The slip for the first scene, `arrival`, then says `knows candidate:why-leave/debt ("He owes the guild a ship.")`. `toldBefore` already treats revealing a question as revealing its chosen answer.
- **Event and version.** Scene 2 reveals event `a`. An actor in scene 1 knows a version of `a`. Scene 1's slip prints the version's text, "The king was poisoned".
- **Count.** Scene 2 reveals `entity:cellar`. Scene 1's slip prints "Bodies in the cellar: 3", a count about that entity. `app/src/story/scene-evidence.ts:61-66` checks only the count's own ref before adding the line.

Done when hiding a record also hides its chosen answer, its versions, knowledge of either, and counts about it, with an outgoing slip test for each of the three cases.

## Finding 2: Important: A scene loses its own event, cast and plants when a later scene reveals them

Recommendation: fix now

`hidden` starts with everything any scene reveals or withholds. It removes only what an earlier scene reveals and what this scene reveals. It ignores what this scene depicts, implies, plants or casts, and what earlier scenes showed.

I tried a story where scene 1 depicts event `a`, casts `villain`, implies fact `f` and plants `object:letter`, and scene 3 reveals all four. Scene 1's prose request then has "Events it depicts: (none)", no villain, no plant and no implied fact. Scene 2, whose only actor is `villain`, has "People in it: (none)". Its "What the reader has been told" is also "(none)", although scene 1 showed `a`. `gatherWorldContext` drops the matching World cards by the same set.

Planting something and revealing it later is the ordinary use of these links, so the model is asked to write the scene without its event or the clue it must plant.

`sceneEvidence` feeds Check scene as well, so the check loses the same records.

Done when a scene's slip keeps what that scene depicts, casts, implies, plants or pays off and what earlier scenes told the reader, while the later disclosure itself stays out, with a slip test.

## Finding 3: Important: A character's want vanishes from the scene that resolves it, or when it has two origins

Recommendation: fix now

`drivesAt` on `master` kept both wants below. The new projection drops them from People and from the scene's pressures, because `sceneWorldContext` hides every drive that isn't `holds` (`app/src/story/world-state.ts:329-330`).

- **Resolved in the scene.** The want starts at `a` and is satisfied at `c`. The scene depicts `c` and lists the want under `pressures`. The slip never mentions it, though it is what the scene is about.
- **Two origins.** The want comes from `a` and `b`, both before `c` but unordered with each other. `worldStateAt` at `c` returns `uncertain` with two candidates that both have the value `true`. The same happens when a second origin falls inside the scene.

`life()` turns each origin into a separate change, and `valueAt` treats two sources of one value as a disagreement.

Done when a want alive as the scene opens is in its slip, and a drive whose candidates all agree is `holds`, with a test for each case.

## Finding 4: Important: The prose request no longer says what the viewpoint character doesn't know

Recommendation: fix now

`master` built this section with `readerOrderQuery`. For the lighthouse scene `confession` it says of the wreck "Ivo doesn't know, believes version:guild-account", and lists what is held back. The new section in `app/src/agent/context.ts` prints only refs and how each was told.

`PROSE_GUIDANCE` in `app/src/agent/prompt.ts` still tells the model that the context holds "what has been held back" and "what the reader knows that the viewpoint character doesn't", and that the character acts only on what they know. The model is left to guess, and can let a character act on something they don't know. The reader already has these facts, so stating the gap spoils nothing.

The assertions that covered this, "through the eyes of Mara" and the comparison with `readerOrderQuery`, were removed from `scenarios.test.ts`.

Done when the slip states the viewpoint's gaps for what the reader has been told, the guidance promises only what the slip contains, and a test covers it.

## Finding 5: Important: The co-author can't delete a relationship, state or Etude, and is told to use a tool that can't either

Recommendation: fix now

`remove` refuses `relationship:debt`, `etude:watch` and `entity-state:actor/mara/status/event/storm` with "Use write to change world links". `write` can remove only Etude links. Sending `value: null` for a state is refused.

A state's key includes its event, so moving one means deleting it. When I wrote the storm state again at `event:wreck`, both records stayed. A co-author asked to fix a transfer dated to the wrong event therefore leaves the wrong one in place, and it keeps feeding inventory and scene slips. The commands `removeRelationship`, `removeEntityState` and `removeEtude` already exist.

Done when the co-author can delete all three kinds within the 14,000 character limit, with a test that moves a state from one event to another.

## Finding 6: Useful: A saved placement with no constraints makes the scene ignore the event it depicts

Recommendation: defer

`placeScene` accepts an empty constraint list. `anchor` (`app/src/story/world-state.ts:244-245`) then keeps that placement and skips the depicted opening. In my test an actor's location, known without the placement, disappeared with it. No hint appeared, because the depicted event had already counted as an opening.

## Finding 7: Useful: A relationship or state can't be marked as a secret

Recommendation: defer

`reveals` and `withholds` take refs, and these new kinds aren't refs. By reading, not by test: a secret bond with no start event goes into every slip where both ends are visible, and an `EntityState` that replaces a legacy field also bypasses a reveal scheduled on that field. The report says the disclosure rules cover structured records, so it should name this limit until there is a way to mark them.

---
schema: atelier.review
schema_version: 3
round: 1
commit: 9cedfbf710e77b656adaa772808c765b398d41a9
reviewers:
- thread:delegated-task:command%3Amcp%3A6041ead5-8921-421a-9414-2bce93ec94a9%3Adelegate-task%3A02a14ec7-4349-4f61-888b-5bc2521220bd
model: gemini-4-neon
verdict: changes
created_at: 2026-12-28T11:15:56.577Z
---

## Summary

Reviewed the full diff of `worldcrafter-zdud` (`5eede06d`, `6e312046`, `13a7bf90`, `38508160` across 56 files), targeting the five risk areas in the lead's brief: ordered per-beat visibility and drafting briefs, unchanged behavior for untyped beats, the three new contradiction checks, single-Undo Co-author beat writes and selective legacy beat migration, and deduplicated scene roll-ups.

**Checked:**
- Read all changed production modules across `app/src/story/`, `app/src/time/`, `app/src/context/`, `app/src/generate/`, `app/src/layers/`, `app/src/agent/`, `app/src/app/`, and `docs/rebuild/`, plus the new and updated test suites (`scene-links.test.ts`, `beat-contradictions.test.ts`, `co-author-beats.test.ts`, `scene-beats.test.ts`, `trace.test.ts`, `stored-prose.test.ts`, `as-written.test.ts`, `writing-work.test.tsx`).
- Ran `cd app && bun run check`: `tsc --noEmit`, `biome check` (860 files), and `bun test` (6,761 pass, 1 skip, 0 fail across 279 files).
- Ran `cd app && bun run build`: passed (`built in 1.00s`).
- Ran `cd app && bun scripts/eval-coauthor.ts --measure-only`: 14,293 chars combined (14,301 serialized), under the 16,500 ceiling.
- Ran targeted reproduction scripts against `sceneOfDocument` + `linkArticleCommand`/`unlinkArticleCommands`, `projectScene` + `sceneEvidence` + `gatherWorldContext` + `gatherBibleContext`, `storyContradictions`, `effectiveSceneLinks`, `tellingOrder`, `scenesTouching`, `entityBacklinks`, `articleSceneCounts`, and `bibleScene`.

**Could not check:** Did not re-run the headless Chrome trials (`check:regenerate`, `check:co-author`, `check:script`) or `sync-builds-trial.ts` against `d2b622d0` on this shared low-memory host; verified `spec-fields.test.ts`, `proposals.test.ts`, `store.ts`, and `write.ts` untouched-world behavior by inspection and unit tests.

### Sizing

- **Complexity:** medium — adds read-only beat roll-up and ordered beat visibility projections, intra-scene contradiction checks, beat-first trace ranking, and Co-author beat tools across `story/`, `context/`, `generate/`, `layers/`, `agent/`, and `app/` without adding new storage collections.
- **Value:** high — connects first-class typed beats and `reliesOn` into every temporal, epistemic, drafting, contradiction, tracing, and Co-author consumer required by mission `worldcrafter-whvh`.
- **Risk of merging it:** medium — touches shared scene lookup, prose context, contradiction checks, and Co-author edits where returning projected beat links to an editor mutates stored scene records and ordering bugs silently hide contradictions.

## Finding 1: Important: Linking or unlinking an article in Scene Details copies beat links onto the stored Scene record

Recommendation: fix now

`sceneOfDocument` in `app/src/story/scenes.ts:107-113` was changed from `activeStory(story)` to `storyWithBeatLinks(story)`, returning a projected `Scene` whose `reveals`, `implies`, `withholds`, `plants`, `paysOff`, `depicts`, `pressures`, and `reliesOn` include every beat's links.

`SceneDetails` (`app/src/app/scene-details.tsx:49`) passes that projected `scene` directly into `<WorldLinks>` (`app/src/app/sources.tsx:99,211`), which builds `setSceneLinks` commands from `scene[how]` via `linkArticleCommand` and `unlinkArticleCommands` (`app/src/app/sources-model.ts:471-523`).

Reproduced directly against `sceneOfDocument` + `linkArticleCommand`/`unlinkArticleCommands` on a scene `s1` with stored `reveals: []` and beat `b2` having `reveals: [fact:secret, object:key]`:
1. Linking `object:lamp` as `reveals` emits `setSceneLinks` with `refs: [fact:secret, object:key, object:lamp]`, permanently writing all beat links of that kind onto the stored `Scene` record (violating `scene-links.ts`'s rule that editing uses stored lists, and stranding those links on the scene if the beat is later edited or deleted).
2. Clicking Unlink on `object:key` (linked only on beat `b2`) leaves `object:key` on `b2.reveals` so it stays linked, while still writing `fact:secret` onto the stored `scene.reveals`.

Every other caller of `sceneOfDocument` (`world-home-page.tsx`, `names.ts`, `manuscript.ts`, `pages.tsx`, `writing-count.tsx`, `document-tools.tsx`, `what-next.ts`) only reads `.id`, `.title`, or existence. Revert `sceneOfDocument` to `activeStory(story)` so editing paths never receive projected beat links.

## Finding 2: Important: Intra-scene set_up_late check misses beat reliesOn when an actor in the scene knows the secret

Recommendation: fix now

In `app/src/story/beat-contradictions.ts:102-112`, when checking `beat.reliesOn`, `holds(ref, scene, momentOf(beats, i) ?? opens())` runs before `if (later)`:

```ts
const later = beats.slice(i + 1).find((b) => setsUp(b, key, keyOf));
if (!later && (how === "paysOff" || own.has(key))) continue;
if (
  how === "reliesOn" &&
  (each[i]?.has(key) ||
    holds(ref, scene, momentOf(beats, i) ?? opens()))
)
  continue;
if (later) { ... }
```

Because `holdsIn` (`beat-contradictions.ts:293-297`) returns `true` whenever any actor in `scene.actors` or `scene.viewpoint` has a holding `Knowledge` record of `ref` (and also for any event already over in story time), a scene where beat `b1` declares `reliesOn: [fact:secret]` and a later beat `b2` first declares `reveals: [fact:secret]` produces no `set_up_late` contradiction whenever a character in the scene knows that secret.

Reproduced on a scene with `actors: ["mara"]`, `depicts: ["storm"]`, `knowledge: [{ id: "k1", actor: "mara", how: "knows", what: fact:secret, since: "dusk" }]`, beat `b1` with `reliesOn: [fact:secret]`, and beat `b2` with `reveals: [fact:secret]`: `storyContradictions` returns `[]`, whereas removing Mara's knowledge record makes it report `set_up_late`. In a confession or mystery scene, the actor holding the secret is normally present in the scene, so this misses a plain intra-scene inversion.

Keep `holds(...)` for the `!later` unmet-`reliesOn` branch only, so an explicit later `plants`/`reveals` beat in the same scene still triggers `set_up_late` when nothing before beat `i` told the reader `ref` (and beat `i` itself does not tell it).

## Finding 3: Useful: beatView drops beat.reliesOn from beatWorldContext, omitting it from sceneEvidence and gatherWorldContext

Recommendation: defer
Dropped by mcp:launch:082053e945cb760035cddc90ec128ed8eeb2aee0a3c8191b2808ba558886520f: Fixed in the item's round 2: beatView has reliesOn, with a test in story/scene-links.test.ts.

`beatView` in `app/src/story/world-state.ts:302-347` builds the per-beat `Scene` view over `SCENE_LINK_KINDS` (`reveals`, `implies`, `withholds`, `plants`, `paysOff`) and omits `reliesOn`, even though both `sceneEvidence` (`app/src/story/scene-evidence.ts:114`) and `sceneLinkedRefs` (`app/src/context/gather.ts:557`) were updated to iterate `BEAT_LINK_KINDS`.

Reproduced via `projectScene(story, "s1", "b1")` and `gatherBibleContext(storage, "doc-s1", "b1")` when beat `b1` has `reliesOn: [object:lamp]` (already revealed in an earlier scene) and `scene.reliesOn` is unset: `context.scene.reliesOn` is `undefined`, `sceneEvidence` emits no `reliesOn:` line, and `gatherWorldContext` does not include `object:lamp` in `sceneLinkedRefs`. (`scene-links.test.ts:318` placed `reliesOn` on the scene rather than on the beat, so it did not cover this.)

Extending `links` in `beatView` to `BeatLinkKind` and setting `reliesOn` with `withReliesOn` fixes both beat-level `reliesOn` visibility and filtering of scene-level `reliesOn` claimed by other beats.

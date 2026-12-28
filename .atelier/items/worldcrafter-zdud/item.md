---
schema: atelier.item
schema_version: 3
id: worldcrafter-zdud
title: Wire typed beats and reliesOn into worldStateAt, sceneCheck, contradictions, trace, and Co-author tools
status: changes_requested
mission: worldcrafter-whvh
labels: []
priority: high
blocked_by:
- worldcrafter-10u4
implementers:
- thread:delegated-task:command%3Amcp%3A7045c948-1d89-4160-9acd-d9e933cce0af%3Adelegate-task%3A199a058c-5ca9-4639-8ba2-1ddf5580c8bb
ready: null
trivial: null
caused_by: null
created_at: 2026-12-28T06:56:45.825Z
---

## Goal

Connect first-class typed `Beat` records and `Scene.reliesOn` into the temporal, epistemic, contradiction, tracing, drafting, and Co-author layers, respecting intra-scene beat order so earlier beats never leak later beats' reveals.

See [architecture.md](../../missions/worldcrafter-whvh/architecture.md) §§1 and 4.

Owes mission criterion 4:
- Implement both `effectiveSceneLinks(story, scene)` (for what later scenes inherit) and ordered per-beat `beatWorldContext` / `toldBeforeBeat` (so Beat `k` sees Scenes `0..S-1` plus Beats `0..k-1`, never leaking Beat `k+2`'s reveal into Beat `k`'s draft brief).
- Wire beat links across ALL consumers: `learning.ts`, `scene-check.ts`, `world-state.ts`, `scene-evidence.ts`, `story.ts:questionState`, `threads.ts:unusedSetUps`, `queries.ts`, `layers/bible.ts`, and `beat-drafting.ts` / `beat-telling.tsx` / `writing-work.ts`.
- Extend `app/src/story/contradictions.ts` to catch:
  - Intra-scene beat chronology inversions (unless the later beat has `flashback: true`).
  - Intra-scene plant/reveal inversions (`paysOff` or `reliesOn` before the beat that first `plants` or `reveals` the ref).
  - Unmet `Scene.reliesOn` / `Beat.reliesOn` (`Ref`-based prerequisites).
- Upgrade `app/src/story/trace.ts` so changes to a record linked to a beat pinpoint that beat (and its anchored blocks when supplied) ahead of keyword suspects.
- Expose `beats`, `Event.tags`/`location`/`canon`, `Scene.reliesOn`, and `Etude.trajectory` in Co-author `write`, `read`, `search`, and `check` (using `ensureSceneBeatsMigrated` on closed scenes and compact schema signatures keeping total serialized prompt + tool overhead well within the `<= 16,500` char mission ceiling).

- Lead's note after `worldcrafter-8xec` landed (architecture.md section 10): add `setEventDetails` to `changedRef` in `story/edit-report.ts`, so that changing an event's location, tags or canon traces its stale dependents (review finding `worldcrafter-8xec/1-mi2x.1`), and wire the five fields into `scene-evidence.ts`, `learning.ts` and `context/gather.ts` where they have a use.

- Lead's note after `worldcrafter-10u4` landed (architecture.md section 10): beats are written only with the story commands `addBeat`, `setBeat`, `setBeatLinks`, `setBeatEvents`, `setBeatPressures`, `moveBeat` and `removeBeat` through `executeStoryPlan`, which moves a scene's older beats itself. Two of that item's known limits fall to this one where they are cheap: `setBeatLinks` doesn't report links it dropped, and an edit report doesn't name beats.

## Ready for review

- [x] `effectiveSceneLinks` and ordered `beatWorldContext` / `toldBeforeBeat` feed `learning.ts`, `scene-check.ts`, `world-state.ts`, `scene-evidence.ts`, `story.ts:questionState`, `threads.ts:unusedSetUps`, `queries.ts`, `layers/bible.ts`, and `beat-drafting.ts`. Tests verify: (a) Beat 1's draft brief keeps a fact withheld even when Beat 3 reveals it, (b) `questionState` and `unusedSetUps` honor beat-only reveals/plants/payoffs, and (c) reordering beats updates disclosures accurately.
- [x] `storyContradictions` detects intra-scene beat chronology inversions (skipping `flashback: true`), intra-scene plant/reveal inversions, and unmet `Ref`-based `reliesOn` on scenes and beats, without flagging untyped plain-text beats.
- [x] `trace` ranks affected beats (and anchored paragraphs when provided) above fuzzy keyword suspects.
- [x] `beat-drafting.ts` and `beat-telling.tsx` read/write `storyRecords` beats without breaking bidirectional sync.
- [x] Co-author `write`, `read`, `search`, and `check` handle `beats` (including writing to a closed legacy scene via `ensureSceneBeatsMigrated`), `Event.tags`/`location`/`canon`, `Scene.reliesOn`, and `Etude.trajectory`; `asWritten` round-trip tests pass; and `bun scripts/eval-coauthor.ts --measure-only` stays `<= 16,500` chars.
- [x] `cd app && bun run check` and `cd app && bun run build` pass.

## Scope

In: Ordered beat visibility & roll-up across story queries/context/bible layers, `contradictions`, `trace`, `beat-drafting`/`beat-telling`, and Co-author tools.
Out: Inline Notion-style Plate editor UI (`worldcrafter-vrfy`), `StoryRule` (`worldcrafter-dgiq`), pacing/counterfactuals (`worldcrafter-meyc`), and D&D simulation (`worldcrafter-cwqk`).

## Report

What a beat links now counts in everything that asks what a scene tells, and prose for one beat is written without what later beats reveal. The co-author can write, read, find, check and remove beats.

Two test limits were raised, and no other existing expectation changed. `agent/prompt.test.ts` and `scripts/eval-coauthor.test.ts` held the prompt and tools to 14,000 characters, a limit from an earlier mission. Both now say 14,700, inside this mission's 16,500. Two round-trip tests also needed a beat in their fixture, because they loop over every kind.

### How it works

`story/scene-links.ts` joins a scene's own links with its beats' (`effectiveSceneLinks`, `storyWithBeatLinks`). A story whose beats link nothing comes back as the same object. `beatWorldContext` and `toldBeforeBeat` give one beat's view. Model context, the bible notes and regeneration all take that view when the text belongs to a beat. In a scene with typed beats, text on a beat not saved yet gets the first beat's view, so nothing leaks.

### Tests for what must hold

| What must hold | Test |
|---|---|
| (a) An earlier beat's brief keeps a fact withheld | `story/scene-links.test.ts` "the first beat's brief keeps withheld what the third reveals"; `app/writing-work.test.tsx` "drafting an earlier beat never sends what a later one reveals, and reordering them changes that", on the requests sent |
| (b) Reveals, set-ups and payoffs only a beat has | `scene-links.test.ts` "an answer only a beat reveals is revealed, and a set-up only a beat pays off is used" |
| (c) Reordering | `scene-links.test.ts` "reordering the beats moves what each has been told" |
| Stories with no typed links are unchanged | `scene-links.test.ts` "a story whose beats link nothing is read as it is, the same object"; `story/beat-contradictions.test.ts` "beats that link nothing raise nothing" |
| Beats out of story order | `beat-contradictions.test.ts` "a beat that shows an event before an earlier beat's is reported". Silent: "a flashback, the same event again and beats in order are not" |
| Payoff before its set-up | "a payoff or a reliance before the beat that plants or reveals it". Silent: "is not reported when told before, by the same beat, or never planted" |
| Unmet `reliesOn` | "is reported when nothing before it establishes it". Silent: "is met by what an earlier scene or beat told" and "is met by what holds as it opens in story time" |
| `trace` | `story/trace.test.ts` "they and the paragraphs written for them come before keyword suspects" |
| One change, one Undo, on a closed scene with older beats | `app/scene-beats.test.ts` "the co-author's write to a closed scene with older beats is one change, and one Undo", in memory and IndexedDB |
| An open editor shows it | `scene-beats.test.ts` "the co-author's beats show in the open editor, and go with one Undo" |
| A script | `scene-beats.test.ts` "a script writes to older beats, as one change" |
| Reading stores nothing | `scene-beats.test.ts` "the co-author reads a closed scene's older beats, and moves none by it" |

### Time of `storyContradictions`

Median milliseconds. The first run in a page is slower: 4 to 20 ms on the generated stories.

| Story | Before | After |
|---|---|---|
| Lighthouse fixture | 0.40 | 0.28 |
| Ninefold, the largest fixture | 0.18 | 0.11 |
| 200 scenes, 2,000 beats, events with no order | 6.97 | 4.94 |
| The same, every event dated | 6.09 | 10.30 |
| The same, ordered only by constraints | 3.39 | 5.99 |
| The same, ordered only by scenes | 2.11 | 6.48 |

My first version took 62 ms with constraints, because it walked the order graph for each pair of beats. `Chronology.notBefore` now settles most pairs without a walk.

### Size of the prompt and tools

13,561 characters before, 14,293 after, which leaves 2,207 of the 16,500. Of the 732 added, `beats` takes 348, event `tags`, `location` and `canon` 168, the sentences on beats and `reliesOn` 148, an Etude's `trajectory` and a scene's `reliesOn` 61, and `beat` as a kind to search 7. No live models ran, so how well a model uses beats is not measured.

### Older worlds and saved reviews

`story/spec-fields.test.ts`, the `d2b622d0` review fixture and its test are untouched and pass. A saved Scratchpad review is compared with `storyToolDefinitions` in `story/tools.ts`, which this doesn't change. The co-author's tools are a separate list that no review replays. `replayModel` does compare whole requests, so a co-author log recorded before this no longer replays exactly. Only tests use it.

### What the plan missed or had wrong

- Drafting passed no beat to model context at all. That was in `app/generation.ts`, `generate/generator.ts`, `context/gather.ts`, `agent/context.ts` and `app/writing-work.ts`. `beat-drafting.ts` itself needed no change.
- More readers of scene links than it lists: `story/scenes.ts`, `render.ts`, `gaps.ts`, `edit-report.ts`, `agent/bookkeeping.ts`, and `app/event-model.ts`, `etudes-model.ts` and `inspector-model.ts`.
- `executeStoryPlan` planned before it saw older beats, so a write naming one was refused, and a script writing one was told the world had changed. It now takes the scenes whose beats a plan needs to see.

### Done differently

- An Etude's `trajectory` is left out of prose context, because it says how things go on after the scene. An event's `canon` and `tags` are left out too, as they don't help write it. Location and `reliesOn` are in. `learning.ts` had no use for the new fields.
- A `reliesOn` that nothing on the page establishes, and whose order can't be known, is reported.

### Checks

- `bun run check`: 6761 pass, 1 skip, 0 fail, 6762 tests in 279 files.
- `bun run build`: "built in 995ms".
- `bun run check:regenerate`, `check:co-author` and `check:script`: PASS.

### Known limits

- The co-author can't clear the "its prose changed since" mark on a beat.
- Finding text that mentions a record (`storyTexts`) doesn't read a beat's own words. `search` does.
- Text that belongs to no beat is written with the whole scene's view.
- Regenerating text sends the stored request as it was, even if a beat's links changed since.
- A beat order the editor hasn't saved yet isn't in the brief.
- What happens later in the scene still goes into a draft brief as the beats' names, as before. A name that gives a secret away is sent.
- Each beat that goes back in time is its own finding, so one misplaced beat can raise several.

### Round 2

All three findings held.

- **`1-ykjl.1`, beat links saved onto the scene.** Linking or unlinking an article in Details did write the beats' links into the scene. `sceneOfDocument` returns the stored scene again, as it did before this item. So that it can't come back, the roll-up now has its own types: `storyWithBeatLinks` returns a `StoryView` of `SceneView`s, whose lists are read-only. A `Scene` can be passed where a `SceneView` is wanted, but not the reverse. With the types in and the bug still there, `tsc` failed on the bug's own line. Most of this round's diff is functions that only read taking the wider type, with no change in what they do.
- **`1-ykjl.2`, `set_up_late` missed when someone in the scene knows the secret.** The later beat is now looked for first, whatever holds in story time. The same mistake was there once more: someone in the scene's cast counted as known from the start, which hid a beat that relies on them before a later beat introduces them. That is fixed too. The other two checks don't have it. `out_of_order` compares only events. A scene's own `reliesOn` has no beat order to be late in, so an actor who knows the record still meets it.
- **`1-ykjl.3`, a beat's own `reliesOn` missing from its view.** It was as small as it looked. `beatView` now has it by the same rules as the other links, so it reaches `beatWorldContext`, `sceneEvidence` and `gatherWorldContext`. Relying on what a later beat reveals gives the brief that record's ref and not its words.

Tests, each seen to fail with its fix taken out:

- `app/scene-writes.test.ts` runs the link and unlink commands of Details, the co-author's `write` and the commands for a scene's other fields on a scene whose beat has a link of each kind, and compares the scene's stored links.
- `app/sources.app.test.tsx` and `app/event-editor.app.test.tsx` do it through the page.
- `story/scene-links.test.ts` fails to compile if a `SceneView` can be passed as a `Scene`, and has the test for `1-ykjl.3` with `context/unified-context.test.tsx`.
- `story/beat-contradictions.test.ts` has the ones for `1-ykjl.2`.

Who gets a scene with its beats' links, and whether anything downstream writes a scene from it:

| Function | Who calls it | Writes a scene from it |
|---|---|---|
| `sceneOfDocument` | `scene-details.tsx` | **Yes, the bug.** Gets the stored scene now |
| `sceneOfDocument` | `manuscript.ts` `rename` | A title, by the scene's ID. Gets the stored scene now |
| `sceneOfDocument` | `names.ts`, `writing-count.tsx`, `world-home-page.tsx`, `what-next.ts`, `pages.tsx`, `document-tools.tsx` | No: the ID, the title, or whether there is one |
| `eventRows` | `timeline-model.ts` and the Timeline, `inspector-edits.tsx` | No: links to scenes, and the list of events |
| `eventRow` | `event-editor.tsx` | Yes, `setSceneEvents`. Never had the beats' links, and reads the scene's own list again as it saves |
| `event-model.ts` touches, `etudes-model.ts` | event and Etude pages | No: refs, words and the first and last scene's titles |
| `scenesTouching` | `queries.ts`, `trace.ts` | No: query results |
| `learning.ts`, `threads.ts`, `gaps.ts`, `questionState` | gaps, reader order, questions, `render.ts` | No: what the reader knows, and prompts |
| `sceneCheck` | `app/scene-check.tsx` | No: labels |
| `sceneWorldContext`, `beatWorldContext`, `sceneEvidence` | `gather.ts`, `agent/context.ts`, `layers/bible.ts`, `etudes-model.ts`, `agent/bookkeeping.ts` | No: model context. Bookkeeping then writes only a summary, by the scene's ID |
| `render.ts`, `queries.ts`, `trace.ts` | printed story, co-author and CLI reads | No: text |
| `edit-report.ts` | after each edit | No: it compares stored scenes, and asks `storyContradictions` for the rest |

What writes a scene's lists from what it had: `linkArticleCommand` and `unlinkArticleCommands` in `sources-model.ts` (which take a `Scene`, so a rolled-up one doesn't compile), the event editor, and the co-author's `write` in `story/write.ts`, which reads the active story's stored lists. The CLI and the agent's older tools send the lists they are given.

Checks, run again: `bun run check` 6776 pass, 1 skip, 0 fail, 6777 tests in 280 files. `bun run build` "built in 1.16s". The prompt and tools are as in round 1 (14,293 characters). `storyContradictions` takes 0.27, 0.12, 4.54, 10.34, 6.50 and 6.15 ms on the stories in the table above.

### Responses

- 1-ykjl.1: fixed in ba3ec3d20775f6d897db59b1b0128e7410f20ca8
- 1-ykjl.2: fixed in ba3ec3d20775f6d897db59b1b0128e7410f20ca8

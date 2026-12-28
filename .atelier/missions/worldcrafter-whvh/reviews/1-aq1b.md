---
schema: atelier.review
schema_version: 3
round: 1
commit: e8e417b8d46bc39159538047557236cd61e51a81
reviewers:
- thread:delegated-task:command%3Amcp%3Abd9c62c9-0c11-481c-bbee-bb28ddc3ef78%3Adelegate-task%3Areview-plan-whvh-r1-fable
model: null
verdict: changes
created_at: 2026-12-28T07:00:43.461Z
---

## Summary

The plan should change before it is merged. Its direction is what Sumeet asked for, and most of what it says about the code is true. Seven things in it would go wrong in normal use or cannot be proved the way it says. The largest is that beats are moved out of a record that History, Undo and sync each read in their own way, and the plan lists none of that code.

**Size**

- **Complexity: high.** Two new record kinds, a migration between two stores, a new editing surface inside Plate, stored code that runs, and a pipeline of several model calls, in eight items that all pass through the same files.
- **Value: high** for the documents, typed beats and the editor, which Sumeet named ("the critical missing piece"). **Medium** for rules and simulation: he asked for them, and whether they help is left for him to judge.
- **Risk of merging: high.** Beats and their order sync between devices, so a mistake is silent and spreads: a paragraph that loses its beat, an order that no longer matches the text. Rules are code that arrives by sync and runs.

**What I checked, and how**

- Read `mission.md`, `decisions.md`, `design.md`, `architecture.md` and all eight items at `e8e417b8`, and formed the findings from the code at that commit.
- Sumeet's two quotes are his words, read in the planner's thread.
- True as stated: `docs/philosophy.md` is 16 lines; the stale banner is on line 3 of `docs/rebuild/story-model.md`; there are 40 `STORY_RECORD_KINDS` (`story/store.ts:100`); `Beat` in `app/passages-model.ts:44` has `learns` and `holdsBack`; `Scene` already has `depicts`, `pressures` and the five link kinds; `TimeEvent` has four fields; `storyFromRecords` refuses an unknown kind with the reload message; the Text, Both and Beats switch exists; `shots.ts` uses 3840x2160 and 875x915; every file and function named in architecture §§1, 3 and 4 exists, except the one below.
- Ran `bun scripts/eval-coauthor.ts --measure-only`: 1,941 + 11,620 = 13,561 characters, as the plan says.
- Ran `npm view ts-blank-space` and `npm view sucrase` for Finding 3.
- Read the sync merge (`sync/combine/merge.ts`, `lists.ts`, `loads.ts`), the change log's record splitting, `undo/undo.ts`, `undo/plan.ts`, `undo/describe.ts`, `agent/prose-tools.ts`, the script hosts, and the four browser checks the editor item relies on.

**Small corrections, not findings**

- The in-process script host is `scriptInPlace` in `agent/script-in-place.ts`. The plan calls it `inPlaceScriptHost`.
- The mission's list of a beat's typed links leaves out `reliesOn`, which the architecture and the items give it.
- `check:co-author` and `check:sync` need a folder argument.

**What I could not check**

- How Plate's `render.aboveNodes` behaves around a `contentEditable={false}` header in a real browser. I ran no browser check, trial or build.
- Sucrase's size once bundled. I have only its 1.1 MB unpacked size.
- Whether a sync pull applies a scene's story records and its annotation in one step.

**The other review**

I did not open `1-4kfa.md`. While checking Sumeet's quotes in the planner's thread I saw the planner's one sentence listing that review's topics. Findings 1, 3, 4, 5, 6 and 7 were already drawn from the code by then. I looked into Finding 2's closed-scene case after reading the words "closed-scene beat migration", and checked it myself.

## Finding 1: Important: History, Undo and sync read beats and anchors as parts of one record, and the plan moves the beats without listing that code

Recommendation: fix now

Criterion 2 and item `worldcrafter-10u4` name nine registration points. None of these is among them, and each depends on a beat and its anchors being in the same `passage_beats` record:

- **A paragraph restored from History loses its beat.** `beatsBack` (`undo/undo.ts:1732`) gives a returning paragraph its beat only `if now.has("beat:<id>")` in the same record. With beats in `storyRecords` that is never true. `docs/rebuild/history.md:221` promises the opposite.
- **Undoing a beat no longer carries its anchors.** `undo/plan.ts:446` keeps or takes back a `beat:` part together with the `anchor:` parts that name it. After the move these are two collections, and nothing in the plan says how one undo covers both.
- **An anchors-only record reads as empty.** `isEmptyPassages` (`undo/undo.ts:404`) calls a record with `beats: []` empty, and an undo plan then treats its document as holding nothing.
- **Beat order stops merging.** Today two devices that each add or move a beat are merged item by item (`mergeItems(views, "beats", "beat:")`, `sync/combine/merge.ts:538`). `Scene.beats` as an ordinary field goes through `mergeText` (`merge.ts:214`): one device's list wins and a conflict is raised. `sceneOrder` has its own `mergeSceneOrder` for this reason. The plan's fallback for unlisted beats keeps them, at the end of the scene, out of step with their paragraphs.
- **The co-author's `editProse` keeps anchors by reading the record itself** (`agent/prose-tools.ts:451-523`, `parseBeatsRecord(...).unwrapOr(null)`). If the anchors-only shape changes the version, this returns null and text the co-author edits silently loses its beat.
- **Ctrl+Z after a reorder** restores beat order through a tagged Slate batch (`passages-controller.ts:1700`) that is saved with the document. `SidecarWrites` carries only annotations (`workspace/document-session.ts:94`), so writing `Scene.beats` in the same save needs a change the plan does not name. `BatchWrite` can hold a story record (`storage/types.ts:323`), so it is possible.
- Also untouched in the plan: the change log's `beats`, `beat:<id>` and `anchor:<block>` parts (`storage/change-log.ts:470-510`), History's wording for them (`undo/describe.ts:383`, `:438`), and `undo/agreed.ts:180`.

The proof does not cover this either. The combine trial's beat steps add, remove and move beats in `passage-beats:d1` only (`sync/combine/trial-steps.ts:302`), and `sync-builds-trial.ts` has no beats at all. Both would pass while exercising only the old shape.

What to change: Add these files and the behaviour each must keep to architecture §3 and to `worldcrafter-10u4`. Say how `Scene.beats` merges, how one undo covers a beat and its anchors, and how a reorder saves both stores at once. Extend the trial steps to story-record beats, `Scene.beats` and anchors, and name `docs/rebuild/history.md` and `sync.md` as files to update. Fork 1 weighed its three options without this cost, so weigh it again with it.

## Finding 2: Important: Old beats are read and migrated only by an open editor, so the engine and the co-author do not see them

Recommendation: fix now

Architecture §2.1 puts both the reading of old beats and their migration in `passages-controller.ts`. A controller exists only for an open document (`workspace/document-session.ts:713`). `worldStateAt`, `sceneCheck`, `storyContradictions`, `trace`, the co-author's `read` and the CLI read a `Story` and never an annotation.

- In a world that already has beats, criterion 3's roll-ups see none of them until each scene is opened and one of its beats is changed.
- The co-author can write a beat to a closed scene that still has old beats. The scene then has beats in `storyRecords`, and the rule "read the old ones only when there are none in `storyRecords`" hides the old ones.
- The same happens between two devices: one migrates a scene while the other, offline, edits its old beats.

What to change: Put the one function that reads a scene's beats, old or new, where every reader can call it, and state what happens when a scene has both. Or migrate a whole world in one recorded change the first time a typed beat is written. Add a test for each of the three cases above.

## Finding 3: Important: `ts-blank-space` is the TypeScript compiler, which the plan rules out

Recommendation: fix now

`npm view ts-blank-space dependencies` gives `{ typescript: '5.1.6 - 6.0.x' }`. It parses with the compiler, so bundling it bundles `typescript`. That is Fork 3's rejected Option B and the scope's "Bundling the full TypeScript compiler", and `scripts/offline.ts` puts every built `.js` file in the offline cache of every device. The fallback, `sucrase`, is 1.1 MB unpacked. The mission's "Not proven" section states "~25 KB, zero WASM" as fact, and item `worldcrafter-dgiq` must show "a small zero-WASM bundle". Neither named library can meet that.

What to change: Decide now, with real sizes. The choices I see are sucrase in a chunk loaded only when a world has rules; `typescript` in such a chunk, which would also give the type errors the plan gives up; or rules in plain JavaScript. Correct the figure in the mission.

## Finding 4: Important: The plan does not say when rules run or how their findings reach the code that lists contradictions

Recommendation: fix now

`storyContradictions(story)` is synchronous and is called that way by the sidebar's counts (`app/rail.tsx:283`), `app/story-sheet.tsx:26`, `agent/context.ts:124`, `story/reading.ts:579`, the report after each co-author edit (`story/edit-report.ts:364`), `story/render.ts:923` and `check` (`story/queries.ts:1492`). A rule runs in a frame and a worker, so its findings arrive later, and the sandbox is in `agent/`, which nothing in `story/` imports today.

- Criterion 6 calls `counterfactual.ts` pure and has it run `runWorldRules`. It cannot be both.
- Nothing says whether rules run on every change or on request, where results are kept (the design shows a status dot and "last run time" that the record has no field for), or whether the sidebar's count and the edit report include them.
- Architecture §6 gives three shapes for the `world` API joined by "OR". The mission writes a rule as `(world) => RuleFinding[]`, and the recommended shape makes every call asynchronous. A starter rule that asks for the state at each event makes one round trip per event inside a 2 second limit.

What to change: Settle these in architecture §6 before `worldcrafter-dgiq` starts: when rules run, where findings are held, which of the seven callers show them, and one `world` API with its real signature.

## Finding 5: Important: Running stored rules in the CLI breaks the mission's own rule against network and storage access

Recommendation: fix now

Architecture §6 and `worldcrafter-dgiq` run rules through the in-process host "in CLI/unit tests". That host says of itself: "It keeps nothing in and can't stop a loop, so nothing in the app uses it" (`agent/script-in-place.ts`). Only tests use it. A rule is stored data that sync and the co-author write. Run in place by `bun scripts/story.ts contradictions`, it has the shell's rights, on a machine with service keys in `~/.config`, and an endless one never stops.

What to change: The CLI lists a world's rules as not run, or runs them somewhere that keeps them in. The in-process host stays for tests with rules the test wrote.

## Finding 6: Important: The blindfold's tests cannot show what criterion 7 claims, and nothing says what an actor knows by default

Recommendation: fix now

- **Free text.** The packet includes the actor's `notes`, their drives' `want`, `stakes` and `method`, summaries of events they took part in, and `situation`. The author writes all of these from above. A secret told in a sentence of notes passes every test that checks typed refs.
- **No record means two things.** `Fact` is `{ id, text, about }` (`story/story.ts:234`) with nothing that marks a secret. A fact is hidden from an actor only by there being no `Knowledge` record. The hard invariant leaves out every fact with no such record, so in a world modelled a little at a time, which the mission calls normal, the actor knows almost nothing about where they are. Any looser rule lets through a secret nobody recorded. This is the open question `worldcrafter-lfyv`, which waits on Sumeet.

What to change: Say which text fields go into the packet, and list under "Not proven" that their wording is not checked. Give the rule for a fact with no `Knowledge` record, by settling `worldcrafter-lfyv` with Sumeet or by writing a default in the plan, and make it a named test.

## Finding 7: Important: The four browser checks that are to prove the caret is safe run on pages with no beats

Recommendation: fix now

`worldcrafter-vrfy` proves caret and selection safety by `check:arrows`, `check:undo`, `check:regenerate` and `check:first-prose` passing unchanged. `scripts/arrow-caret.ts`, `undo-trial.ts`, `regenerate-trial.ts` and `first-prose.ts` never mention a beat. They open `doc-arrival`, which has none. Passing unchanged shows only that a page without headers still works.

What to change: Extend `check:arrows` and `check:undo` to a scene with beats in Both view, as `shots.ts` already opens `/doc/scene-4-2`, at 875 pixels with touch. Cover an arrow across a header, Home and End beside one, Backspace at the start of a beat's first paragraph, a selection across two beats, a reorder followed by Ctrl+Z, and the caret in a beat as it is collapsed.

## Finding 8: Important: The design does not say what happens to what beats do today

Recommendation: fix now

`DESIGN.md:466-481` describes the present beats: Keep hidden, the arrows between drafts, "Ask for another draft…", "The text was changed to match" with Put it back and Keep, "Updated", "+ Beat here", Enter for the next beat, Backspace to remove an empty one, and Suggest beats. The mission's `design.md` §1 gives the new header a title, a grip, a chevron, pills, Draft, Regenerate and a menu. It does not say the margin track goes, nor where each of those states now lives. `DESIGN.md:344` says the side columns "never move the text", which headers in the flow and collapsing both give up. Below 1080px each beat already stands above its text (`DESIGN.md:352`), so on the Fold the change is smaller than the plan suggests. As written, the implementer decides which of these survive.

What to change: In `design.md` §1, say that the header replaces the margin track at both widths, place each state listed in `DESIGN.md:466-481` or say it is removed, and say that the "never move the text" rule no longer holds for beats.

## Finding 9: Useful: Whether the co-author can write typed beats and rules is not measured, and the size limit has no number after the third item

Recommendation: defer

The last kinds added with compact signatures were measured on live models, and `v2EntityState` scored 0 of 5 on both (`docs/rebuild/coauthor-eval.md:257`). This plan adds beats with eight link fields and rules written as code against an API the co-author is never shown, with tests of the schema only. The 16,500 limit replaces a 14,000 target (`coauthor-eval.md:253`) without saying so, and the rules, pacing, counterfactual and `simulate` items say "within budget" with no figure.

What to change: Add a case for each new kind to `scripts/coauthor-v2-cases.ts`, or list it under "Not proven". Give one figure for the end of the mission, and say where the co-author reads the `world` API.

## Finding 10: Useful: The Authority section does not cover pacing, counterfactuals or `reliesOn`

Recommendation: defer

Sumeet's words were "This editor rework, make beats strongly typed, document the TLA+ concept" and "Let's include the TS rules, and the D&D-style generation tools as well. Create a mission with all of this". Just before, the planner had listed "Event preconditions and scene `reliesOn`" and "Structural pacing diagnostics" as separate pieces, and counterfactual diffs as overlapping `worldcrafter-9vtb`. That item says it "needs a plan of its own" agreed with Sumeet. "All of this" can be read either way. The mission's Outcome delivers all three, and `worldcrafter-meyc` says it supersedes `worldcrafter-9vtb`.

What to change: Say in Authority that pacing, counterfactuals and `reliesOn` are the planner's reading of "all of this", so that Sumeet can strike them. Leave whether `worldcrafter-9vtb` is replaced to him.

## Finding 11: Useful: Three items are too large to review in one pass

Recommendation: defer

- `worldcrafter-dgiq` holds a record kind with its registrations and sync trials, a stripper, a runner and its API, three templates, a Rules page, the Continuity changes, the co-author's tools and a browser check.
- `worldcrafter-10u4` joins five small optional fields to the beat move and its migration, which is where the risk is.
- `worldcrafter-0tvf` joins the simulation's page to the whole mission's verification, so a finding on the page holds up the verification of everything else.

What to change: Split `worldcrafter-dgiq` into the engine and its pages. Land the fields on existing records ahead of the beat move. Make the assembled verification its own last item.

---
schema: atelier.review
schema_version: 3
round: 1
commit: 0a7a80003bd791b7de057b66ba6550a9565b6c4b
reviewers:
- thread:delegated-task:command%3Amcp%3A308ae987-b666-4921-b8e6-f04728ce4b98%3Adelegate-task%3A26acaddf-e4c1-4325-a2bb-3d55af4952f3
model: null
verdict: changes
created_at: 2026-12-22T20:44:13.398Z
---

## Summary

I checked the mission plan (`mission.md`, `decisions.md`, and all eight items at `0a7a80003bd7`) against Demiurge's storage, sync, world-file, Git history, world-registry, provider-settings, context-gathering, story-schema, and staged-proposal code. I formed this assessment and verdict without reading the other round-1 reviewer's file.

- **Complexity:** high — introduces a new synced storage collection, world-file and IndexedDB schema bumps, a zoomable tree surface, new World/Story context filtering, multi-branch agent proposals, and scene-placement proposals.
- **Value:** high — directly addresses Demiurge's blank-page gap (the stated reason Sumeet leaves for Vibe Tavern and LM Studio) with a well-placed trial gate after `worldcrafter-l8bu` before building the later five items.
- **Risk of merging it:** high — touches persistence, sync, backups, world creation, and the strict story-proposal contract; the gaps below would either break the stated Done when lines or cause silent leakage, lost trees, or schema churn across items.

The overall direction, scope boundary, and trial gate after `worldcrafter-l8bu` are sound and worth building. Six fix-now plan gaps (one Critical, five Important) need to be settled before the mission is marked ready, plus one deferred Useful note.

## Finding 1: Critical: worldcrafter-04yg cannot generate without a form and conflicts with world-registry rules and startup

Recommendation: fix now

Mission Success Criterion 6 (*"From the start screen, a writer reaches a text box in a new tree without naming a world or filling in a form"*) and `worldcrafter-04yg` Done when lines 1, 3, and 4 (*"**New story tree** on the start screen and in the world switcher opens a focused text box with no form first"*, *"Opening it and leaving without typing doesn't leave an empty world behind"*, *"If creation is interrupted or saving fails, recovery follows the existing world registry rules and loses nothing typed"*) conflict with the current codebase in three ways:

1. **A new world has no configured model.** Provider connections, API keys, and role assignments are stored per world under `worldcrafter:${worldId}:backend-profile` (`app/src/generate/providers.ts:293`), and `app/src/app/world-management.ts:1` explicitly does not copy world-scoped settings. Opening a brand-new world straight into a story-tree text box leaves the writer unable to send a prompt until they open Settings and fill out the model form, defeating the no-form goal.
2. **Leaving without typing contradicts the never-delete world registry.** `app/src/storage/world-registry.ts` has no permanent deletion (`remove()` moves a world to `state: "removed"` under "Removed & unfinished"), and `app/src/app/main.tsx` requires an active `RegisteredWorld` and opened IndexedDB database before booting the workspace. Eager creation leaves an empty or removed world behind on departure; deferred creation until first input requires a pre-world composer outside `world-management.ts` that has no registry row yet and therefore cannot follow existing registry recovery rules before the first save.
3. **Normal startup has no chooser screen.** `app/src/app/main.tsx:91-125` and `app/src/app/world-startup.ts:39-67` immediately open `lastSelected` or `default` to World home (`/overview`); `WorldRecovery` (`app/src/app/world-chooser.tsx:113`) only renders at `/?worlds=` or after a startup error. Putting the action only in the chooser and switcher misses normal app launch.

Decide and write into `worldcrafter-04yg` (and Criterion 6): (a) how a new quick-start world gets a working model (for example, shared/reusable browser-level providers or explicit reuse of an existing world's connection, or reframing quick-start until shared providers exist); (b) whether world allocation is deferred until the first keystroke/send or an explicit untouched-empty-world discard rule is added to the registry; and (c) which screen counts as the start screen (including World home if normal launch stays unchanged).

## Finding 2: Important: worldcrafter-gkw1 and worldcrafter-acfb leave node-provenance links without a storage contract or atomic write path

Recommendation: fix now

Mission Success Criterion 5 (*"each created record links back to its nodes"*), `worldcrafter-gkw1` Done when line 6 (*"Each accepted record links back to the nodes it came from. The link survives reload and backup, and says so plainly if the node was later pruned or removed"*), and `worldcrafter-acfb` Done when line 4 (*"Each scene has a title and synopsis, and links back to its nodes"*) do not specify where those links are stored or how they commit atomically with proposal acceptance:

- `app/src/story/story.ts:1569-1770` validates every `Story` record (`Actor`, `Object`, `WorldEntity`, `Fact`, `Scene`, etc.) with strict `checkKeys`, and none carries a node-provenance field. Adding fields to `Story` records (or a new `StoryRecordKind`) changes `STORY_VERSION` / `storyFromJson` and breaks older builds even after a tree is removed unless `worldFileVersion` also checks for provenance links.
- Keeping links outside `storyRecords` (for example, in the new tree collection or in inert `agentRecords` alongside `story-identity` and `proposal`) preserves `Story` envelopes, but requires `StorageAdapter.batch` (`BatchWrite` in `app/src/storage/types.ts:311`) and `transactStory` to write those companion link records atomically in the acceptance batch—which `worldcrafter-zni2` does not scope.
- Criterion 5 says *"each created record"* whereas `worldcrafter-gkw1` says *"Each accepted record"* (which includes updates to existing articles per `gkw1` line 4), and neither item defines which record kinds carry links (articles and scenes only, or also facts, memberships, drives, and events) or where the UI renders the link and its pruned/removed notice.

Settle the link storage shape, its `worldFileVersion` / `BatchWrite` / `transactStory` contract across `worldcrafter-zni2` and `worldcrafter-gkw1`, whether updates to existing records append links, and where links appear in the UI.

## Finding 3: Important: worldcrafter-gkw1 and worldcrafter-acfb rely on proposal capabilities absent from app/src/agent/proposals.ts

Recommendation: fix now

`worldcrafter-gkw1` and `worldcrafter-acfb` assume they can reuse `docs/rebuild/story-proposals.md` with only incremental additions, but four concrete pieces of the required behavior do not exist in the current staged-proposal contract:

1. **Article summaries and aliases are not in `PROPOSAL_MUTATIONS`.** `worldcrafter-gkw1`'s Scope says *"ideas arrive as article fields, summaries and notes"*, yet `PROPOSAL_MUTATIONS` (`app/src/agent/proposal-plan.ts:25-43`) omits `setArticleMetadata` (the only command that sets `summary` or `aliases`; `addActor`/`addObject`/`addEntity` only accept `name`, `kind`, `notes`, and `folderId`).
2. **Staged proposals cannot run tree-reading query tools or snapshot trees for replay.** `worldcrafter-gkw1` Done when line 2 requires the agent to read *"any other node on request"*, but `app/src/agent/proposals.ts:76-116, 705-765` restricts `offered` tools to `STORY_TOOLS`, executes queries only against a `Story` memory snapshot, and validates stored proposals strictly under `PROPOSAL_VERSION = 1`. Adding tree queries requires extending tool dispatch, snapshotting/replaying tree state, and bumping/gating the proposal schema so older builds treat tree-tool proposals as inert unsupported diagnostics.
3. **Contradiction reporting has no defined surface in saved proposals.** `worldcrafter-gkw1` Done when line 5 requires the agent to state contradictions *"in the proposal instead of choosing silently"*, but `StoryReviewPanel` (`app/src/app/story-review.tsx`) renders planned command effects and source disclosure rather than agent prose, and `addOpenQuestion` is also outside `PROPOSAL_MUTATIONS`.
4. **Scene placement into a chosen book or chapter needs ordering commands and guards.** `app/src/story/commands.ts:179`'s `addScene` only appends to the end of `story.scenes` with no `bookId` or `chapterId`. Satisfying `worldcrafter-acfb` Done when lines 2, 3, and 5 requires pairing `addScene` with `moveScene` (or a placement-aware scene command) plus new `sceneOrder` and container-membership guards in `proposal-plan.ts` that respect `containerProblem`'s contiguous-run invariant (`app/src/story/containers.ts:68`).

Add these explicit proposal-contract extensions (including `setArticleMetadata`, tree-query snapshotting/versioning, how contradictions render in review, and `sceneOrder`/container placement guards) to `worldcrafter-gkw1` and `worldcrafter-acfb`.

## Finding 4: Important: worldcrafter-34g9 clashes with app/src/context/ on World vs. Story boundaries and leaves Story selection undefined

Recommendation: fix now

Mission Success Criterion 4, Decision 6, and `worldcrafter-34g9` ("reusing `app/src/context/`") have two concrete mismatches with `app/src/context/`:

1. **`gatherWorldContext` leaks Story `drives` and omits World `memberships`.** Decision 6 assigns `memberships` to **World** and `drives` to **Story**, yet `app/src/context/gather.ts:350-356` and `app/src/context/cards.ts:144-146` attach actor `drives` directly to every actor's `WikiCardData` and do not include `memberships`. Reusing `gatherWorldContext` / `renderCardAt` as-is will leak Story drives when **Use the Story** is off and omit World memberships when **Use the World** is on.
2. **"Use the Story" has no selection, scene-prose budget, or scene-position rule.** Existing `gatherBibleContext` (`app/src/context/gather.ts:523`) builds a packet for a specific scene, and `app/src/agent/context.ts:11-22` for `{ kind: "world" }` omits events, drives, reader disclosures, and scene prose. A story tree has no current scene position—so *"reader disclosures"* has no "before this scene" boundary, and including *"scenes and their prose"* without a selection/truncation/priority rule against the tree path and World articles will blow the context budget on any real manuscript.

Update `worldcrafter-34g9` (and Decision 6) to split `drives` out and add `memberships` (and state whether World craft defaults like `genre`/`style`/`eraNotes` belong under World), define exact selection and budget priority for Story records without a scene position (for example, premise, book/chapter/scene outlines and summaries, and relevant events/drives/open questions, keeping scene prose opt-in or bounded and dropping scene-position reader disclosures), and define priority between the tree path and World/Story context when both compete for the model's window.

## Finding 5: Important: worldcrafter-zni2 leaves tree removal unrecoverable and omits root-node and sync-conflict invariants

Recommendation: fix now

Mission Success Criterion 2 (*"Nothing is lost"*) and the storage/sync contract across `worldcrafter-zni2`, `worldcrafter-6ntl`, `worldcrafter-l8bu`, and `worldcrafter-qy5b` leave three normal-use cases unaddressed:

1. **Removing a tree has no recovery and can orphan nodes across sync.** Branch pruning has reload-surviving undo (`worldcrafter-l8bu`), but removing a whole tree (`worldcrafter-zni2` line 1, `worldcrafter-6ntl` line 1) has no undo or Trash—conflicting with Criterion 2 (*"Nothing is lost"*) and `PRODUCT.md` (*"There is no permanent deletion"*). Moreover, if Device A hard-deletes/tombstones a tree while Device B adds a node to it offline, sync delivers an orphaned node whose tree is missing; `worldcrafter-zni2` requires commands to refuse missing parents and cycles, but never specifies how loading handles sync-created orphans or cycles (compare `WikiFolder` in `app/src/story/story.ts:171`, which loads and surfaces them) or concurrent edits to the same node (`app/src/sync/client.ts:13` drops local edits on non-document conflicts without saving a conflict snapshot).
2. **Multiple root nodes and empty-tree state are not accounted for in `zni2`.** `worldcrafter-l8bu` Done when line 4 (*"Regenerate adds a new result beside the old one... The old result and everything below it stay"*) applied to the first node of a tree requires multiple sibling root nodes (`parentId: null`) or an explicit virtual root, and `worldcrafter-qy5b` lines 1 and 4 require unused suggestions to survive reload even on an empty tree with no nodes yet. `worldcrafter-zni2` also omits the persisted fields later items store (`label`, prompt override, World/Story switches and exclusions, suggestions), risking repeated schema/version churn across items.
3. **Backward-compatible v3–v6 export requires omitting the new collection key.** `app/src/storage/world-file.ts:123-129` serializes every key of `WorldRecords`, and older builds run strict `checkKeys` against `VERSION_COLLECTIONS` (`world-file.ts:183`), while `app/src/history/git.ts:213` hardcodes `[3, 4, 5, 6]`. Note explicitly in `worldcrafter-zni2` that worlds without trees must omit the new collection key from `records` on export so older builds accept them.

Update `worldcrafter-zni2` to make tree removal recoverable (or explicitly reconcile it with Criterion 2), define load-time tolerance for sync-created orphans/cycles, allow multiple `parentId: null` roots (or a virtual root) and forward-compatible tree/node metadata fields, and note the v3–v6 `records`-key omission rule.

## Finding 6: Important: Mission Success Criterion 7 is not satisfied for post-trial items

Recommendation: fix now

Mission Success Criterion 7 requires: *"Local Chromium trials cover 320, 860 and 1,400 pixels with keyboard and simulated touch, including a 300-node tree. PRODUCT.md and DESIGN.md describe the result."*

In the current item breakdown, `PRODUCT.md` and `DESIGN.md` updates appear only in `worldcrafter-6ntl` and `worldcrafter-l8bu`, and responsive Chromium trials appear only in `worldcrafter-l8bu`—both *before* the trial gate. None of the five post-trial items (`worldcrafter-34g9`, `worldcrafter-qy5b`, `worldcrafter-04yg`, `worldcrafter-gkw1`, `worldcrafter-acfb`) updates `PRODUCT.md` or `DESIGN.md` or verifies its new interactive UI (context breakdown and exclusions, suggestion chips, start-screen quick-start, multi-branch node selection, and scene-placement review) at 320, 860, and 1,400 pixels. Ticking every item's Done when list would still leave Criterion 7 unmet at mission close.

Add `PRODUCT.md` / `DESIGN.md` documentation updates and responsive Chromium checks for the post-trial UI surfaces to the post-trial items (or to a final integration/verification step on the last item).

## Finding 7: Useful: Completion-layout profiles and disabled Brainstorm role are unspecified for tree generation and suggestions

Recommendation: defer

Decision 7 assigns the existing `Writing` (`prose`) role to generate nodes and `Brainstorm` (`ideas`) to suggest directions. In `app/src/generate/profile.ts:56-62`, both roles support `layout: "completion"` (raw text completion rather than chat messages), and in `app/src/generate/providers.ts:75`, the `Brainstorm` role can be disabled or unassigned independently of `Writing`.

Neither `worldcrafter-6ntl` nor `worldcrafter-qy5b` specifies how completion-layout models format multi-node ancestor paths or suggestion prompts, or how `worldcrafter-qy5b` behaves when `Brainstorm` is disabled or unset (whether it prompts the writer to configure `Brainstorm` or falls back to `Writing`). Clarifying both in `6ntl` and `qy5b` will avoid ad-hoc handling during implementation.

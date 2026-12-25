---
schema: atelier.review
schema_version: 3
round: 2
commit: 09f3d37dfd033f68f662626e581e6aa5ec0d82a5
reviewers:
- thread:delegated-task:command%3Amcp%3Ab88b1d87-18ff-4746-947e-1ffcab944c53%3Adelegate-task%3Af28b2a6c-3daa-4a48-b339-ddf8aca6046e
model: null
verdict: changes
created_at: 2026-12-25T01:54:51.628Z
---

## Summary

- **Complexity:** high. Commit `09f3d37d` adds a browser sandboxed script-execution tool (`run`) with structured read/write round-tripping and speculative replay on top of the 5,804-line `draft/six-tools` change, the `pi-durable` agent/sync rewrite, and four rebuilt UI surfaces.
- **Value:** high. Every part comes directly from Sumeet's 2026-12-24 direction (including adding a code-mode script tool in a sandboxed iframe).
- **Risk of merging it:** medium. This merges a plan, not code, but the plan now contains two conflicting sync contracts and bundles two large subsystems (the 6 tools and the `run` sandbox) into one item (`worldcrafter-ref9`).

All three round-1 fix-now findings (`1-4ute.1`, `1-4ute.2`, `1-tdi4.1`) are fixed in the revised plan. The verdict is `changes` for three new fix-now findings introduced by the round-1 revision and by commit `09f3d37d`: splitting `run` out of `worldcrafter-ref9` (`Shrink`), fixing the `run` commit/retry architecture seam in `architecture.md`, and resolving the mixed-build sync contradiction (and Worker misstatement) in `architecture.md`.

What I checked at `09f3d37dfd03` (before reading round-1 reviews, then verifying the round-1 fix commits `e4a90198`, `9ce969fd`, `922d4beb`):

- `mission.md`, `decisions.md`, `architecture.md`, `tools-draft.txt`, and all six items (`worldcrafter-ref9`, `worldcrafter-2tw1`, `worldcrafter-f31n`, `worldcrafter-qltf`, `worldcrafter-kdz0`, `worldcrafter-swgq`).
- Live codebase on `master`: `app/src/sync/client.ts`, `app/src/sync/bodies.ts`, `app/src/sync/combine/talk.ts`, `app/src/sync/combine/loads.ts`, `app/src/storage/world-file.ts`, `app/src/storage/discussion-version.ts`, `app/src/storage/indexeddb.ts`, `app/src/storage/change-log.ts`, `app/src/talk/records.ts`, `app/src/talk/talk.ts`, `app/src/worker/index.ts`, `app/src/worker/bodies.ts`, `app/src/worker/schema.ts`, `app/src/workspace/workspace.ts`, `app/src/undo/undo.ts`, `app/src/undo/world.ts`, `app/src/app/document-history-page.tsx`, `app/src/app/versions-dialog.tsx`.
- Local branch `draft/six-tools` (`aecbc5a4`): `git diff --stat origin/master...draft/six-tools` (38 files, 5,804 insertions), `app/src/story/write-schema.ts`, `app/src/story/store.ts` (`executeStoryPlan`), `app/src/agent/co-author-tools.ts`, `app/src/agent/prose-tools.ts`, `app/src/agent/runner.ts`.

What I could not check: the `pi-durable` trial in Chrome, the 132 ms demo-world history trial, and the live model token counts beyond what `decisions.md` reports.

## Finding 1: Important: The plan treats session sync as still being built, but it is live
Recommendation: fix now
Was: 1-4ute.1
Response: fixed in e4a901987b0fd4c6f2a7e8b24b35629e371f4d55
Now: fixed

Decision 3, `architecture.md`, `mission.md` Criterion 6, and `worldcrafter-2tw1` now account for live session sync, keep talk records and R2 agent bodies separate, require re-running `bun run measure:requests`, and ask `worldcrafter-2tw1` to cover older server sessions and migration checks. The remaining contradiction between Criterion 6 and `architecture.md` on mixed-build compatibility is filed separately as Finding 6.

## Finding 2: Important: Sumeet first judges the new interface after everything has been built on it
Recommendation: fix now
Was: 1-4ute.2
Response: fixed in 9ce969fde8f0c48f5228b9ef0b0c980d0be75bc0
Now: fixed

`mission.md` (Scope step 3 and Authority) and `worldcrafter-f31n` now schedule an explicit stop for Sumeet to use the sidebar on both screens before `worldcrafter-qltf` deletes the old loops or `worldcrafter-kdz0` builds in its frame.

## Finding 3: Important: The plan treats session sync as unbuilt, and it landed with rules worldcrafter-2tw1 must keep
Recommendation: fix now
Was: 1-tdi4.1
Response: fixed in 922d4beb50500561319cb4b6ea9f9d62e89085a8
Now: fixed

The mission branch merged `origin/master`, decision 3 and `worldcrafter-2tw1` were rewritten against `docs/rebuild/sync.md`, Criterion 6 names `bun run check:sync`, and "Not proven" notes that a second device continues without earlier tool results. The factual error and contradiction carried over into `architecture.md`'s version-fence paragraph are tracked separately in Finding 6.

## Finding 4: Shrink: Split the `run` script engine out of `worldcrafter-ref9` into its own item
Recommendation: fix now

`worldcrafter-ref9` already inherits an unreviewed 5,804-line diff across 38 files on `draft/six-tools` (`write.ts` alone is 1,987 lines, plus `write-schema.ts`, `reading.ts`, `co-author-tools.ts`, `prose-tools.ts`, `runner.ts`, `prompt.ts`, and tests). Commit `09f3d37d` adds a second, independent high-risk subsystem into the same item:

- A browser sandboxed `<iframe sandbox="allow-scripts">` + Blob Web Worker + CSP + MessagePort RPC runtime with cancellation and timeouts.
- A new structured JavaScript return API for all six tools (on `draft/six-tools`, `search`, `read`, and `check` return formatted plain-text `lines` with `data: {}`, not write-compatible objects) plus a full-world read-then-write round-trip test.
- Speculative execution on `createMemoryStorage`, concurrent-edit detection and replay, and unified single-transaction commit under open editors.
- A new headless Chrome isolation and infinite-loop check in `AGENTS.md`.
- Dual-mode live model trials comparing 6-tools-only against `run` across three Scratchpad pages per model.

Putting both subsystems into `worldcrafter-ref9` makes it too large to review thoroughly in one pass, and delays landing the 6-tool base — which is all `worldcrafter-2tw1` needs to start the `pi-durable` walking skeleton.

Keep `worldcrafter-ref9` as the six tools (reviewing `draft/six-tools`, finishing first-prose `editProse`, prompt, legacy session compatibility, and the baseline Scratchpad model trial). Split `run` (sandboxed worker, structured `read`/`write` round-trip, atomic commit/retry, Chrome isolation check, and the `run` comparison trial) into a dedicated item blocked by `worldcrafter-ref9`, which can land alongside or right after `worldcrafter-2tw1`.

## Finding 5: Important: `run`'s commit seam and concurrent-edit retry contradict `executeStoryPlan` / `Workspace.writeOutside` and leave retries unbounded
Recommendation: fix now

`architecture.md` states: "`executeStoryPlan` (on `draft/six-tools`) already saves planned commands, documents and the session's log in one transaction, and prepares removals so open editors close. A script's calls can be tried on `createMemoryStorage` and then saved through it once. `Workspace.writeOutside` holds the open editors of the documents it changes."

Checking `draft/six-tools:app/src/story/store.ts` and `draft/six-tools:app/src/agent/prose-tools.ts` shows three gaps in that contract:

1. **The commit seams do not compose as written.** `executeStoryPlan` only serializes in the story queue (`serialised`) and calls `prepareRemoval` *before* acquiring that queue, whereas `editProse` commits inside `Workspace.writeOutside` (`host.write`) so open editors are flushed, held against input, updated with `OutsideWritten` (including `beats`/`branches` annotations), and coordinated with `starting?: Ref` for first prose. A script that calls `write`, `remove`, and `editProse` together (e.g., creating a scene and writing its first prose, or editing an open scene while removing another) cannot commit "through `executeStoryPlan` once". The commit path must hold all edited and removed documents under `Workspace.writeOutside` and serialize across story, documents, and annotations in one batch, and the script's initial `createMemoryStorage` snapshot must include live unsaved editor content (`host.live`) so `read` and `editProse` do not read stale storage or spuriously fail `staleBlocks`.
2. **Unbounded re-runs on concurrent writer edits.** `decisions.md` and `worldcrafter-ref9` require that when the writer changes the world while a script runs, the change is kept and "the script runs again on it." Open editors auto-save continuously while the writer types, so an unbounded re-run loop can spin until the timeout expires rather than failing cleanly. Define a bounded retry limit (for example, at most 2 retries, then a clear refusal telling the model the writer is editing) and specify whether the timeout covers the whole call or each attempt.
3. **Structured return contract and token headroom.** `decisions.md` says "`run` adds only what a script gets back," while `worldcrafter-ref9` caps all 7 tool definitions at 6,500 tokens (`draft/six-tools`'s 6 tools are already ~5,950 tokens, leaving ~550 tokens / ~1,100 bytes for `run`'s schema and return-value docs). Because `co-author-tools.ts` on `draft/six-tools` currently returns plain-text `lines` with `data: {}`, `architecture.md` should call out the structured return contract for `run` and confirm its docs fit the token cap.

Update `architecture.md`, `decisions.md`, and the `run` item's checklist to specify the unified `Workspace.writeOutside` + live-editor snapshot commit seam and a bounded retry policy.

## Finding 6: Important: `architecture.md` contradicts Criterion 6 on mixed-build sync and misstates what the Worker validates
Recommendation: fix now

`mission.md` Criterion 6 and `worldcrafter-2tw1` require that "a device on today's build and one on the new one don't damage each other's [conversations]." Meanwhile `architecture.md` ("Conversations and sync") states: "What a conversation is about is checked in four places: topic and session versions, world JSON, IndexedDB's version, and the Worker. A subject for each message (decision 4) changes all four, and every syncing device needs the new build first."

Checking the codebase reveals three problems in this contract:

1. **Factual error about the Worker.** Neither `app/src/worker/worlds.ts` nor `app/src/worker/bodies.ts` inspects or validates talk record payloads or scopes (they store `json` opaquely in D1 and stream R2 bodies opaquely). That claim came from stale prose in `docs/rebuild/talk-pages.md` line 98. Leaving it in `architecture.md` misleads `worldcrafter-2tw1` into expecting a Worker change or D1 migration for decision 4.
2. **Direct contradiction on old-build sync.** Today's client validates every pulled `talkRecords` row with `checkStoredRecord` (`app/src/sync/client.ts:237`) -> `discussionVersionProblem` (`app/src/storage/discussion-version.ts:34`) and `readTopic`/`readMessage` (`app/src/sync/combine/loads.ts:79`). If decision 4 bumps `Topic.version` above 2 or adds a new `Topic.scope.kind`, today's build will reject the entire pull with `invalid_record` (`docs/rebuild/sync.md`, "A revision a device refuses"), stalling sync on the old device. Conversely, `discussionVersionProblem` ignores `kind: "message"` and `readTopic`/`readMessage` tolerate additive optional fields on v1/v2 records, so keeping `Topic.version` at 1/2 with a valid `scope` (e.g., `{ kind: "world" }` for following) and storing per-message subjects additively lets today's build sync and combine without halting.
3. **Split item ownership and R2 `isWhole` seam.** `worldcrafter-2tw1` owns Criterion 6 (mixed-build sync safety), while `worldcrafter-f31n` owns decision 4 (per-message subjects). If `2tw1` does not settle the talk-record shape for decision 4, `f31n` can break mixed-build sync after `2tw1` proved it. In addition, `app/src/sync/bodies.ts:318` (`isWhole`) requires a `kind: "session"` record with matching `step` count when today's build opens another device's R2 bodies; `architecture.md` should note that seam for `worldcrafter-2tw1`'s piecewise `pi-durable` store.

Correct `architecture.md` (remove the Worker validation claim, name `checkStoredRecord`/`discussionVersionProblem` and `bodies.ts:isWhole`), resolve the contradiction between Criterion 6 and "every syncing device needs the new build first" (either commit to an additive talk-record shape that today's build accepts, or explicitly carve decision 4 out of Criterion 6), and assign the talk-record schema choice to `worldcrafter-2tw1` (or require `worldcrafter-f31n` to re-verify mixed-build sync).

## Finding 7: Useful: Two small mismatches across `decisions.md`, `worldcrafter-kdz0`, and `worldcrafter-ref9`
Recommendation: defer

1. **Page restore vs whole-world restore:** `decisions.md` (decision 5) says "Restore, in the history, takes the page or the world to a moment," whereas `worldcrafter-kdz0` Ready for review says "Restore takes the world back to the moment shown" (today `app/src/app/document-history-page.tsx` supports restoring one document or one paragraph). When the lead completes `worldcrafter-kdz0`'s checklist, clarify whether page-level restore stays in the page-history sidebar alongside whole-world restore.
2. **Competing model-trial sentences in `worldcrafter-ref9`:** Bullet 13 says "Until he names his models, Claude models stand in, and the report says that his own are not shown. The models are the ones his Agent role is set to, or that he names." Clarify the precedence, and note that if Claude stands in during `ref9`, Criterion 3 still needs Sumeet's own models before closing the mission.

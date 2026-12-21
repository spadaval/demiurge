---
schema: atelier.review
schema_version: 3
round: 1
commit: 3dfdcbc01f41dc36509580dc8feb2f2421522cc8
reviewers:
- thread:delegated-task:command%3Amcp%3A925ca4c1-eafc-4f2b-9bb9-72323e7c425e%3Adelegate-task%3A7d2b671c-44ab-467c-917b-1146cdfdf0be
model: null
verdict: changes
created_at: 2026-12-21T11:00:04.701Z
---

## Summary

- **Complexity:** high. Seven items across storage/proposal guards, workspace document lifecycle, request breakdown compatibility, word diffs, and on-demand scene knowledge checks introduce shared in-memory lifetime/guard contracts and touch hotspot authoring surfaces (`DocumentTools`, `WritingTools`, `Bookkeeping`, `ContextViewer`).
- **Value:** high. Fixes a live data-loss bug (stale Bookkeeping summary overwriting newer saved work), prevents losing in-flight/pending writing tools on tab switches, stops first-keystroke layout shift on new articles, and delivers the remaining Mission 4 authoring tools requested in `docs/shaping/demiurge-ia-authoring-rework.md#5`.
- **Risk of merging it:** medium. This is a mission plan rather than production code, so it is cheap to revise now; however, two unresolved cross-item contracts in the plan (Trash policy vs. Trash-restore guard, and where "At this point" mounts for reader tabs and planned scenes) would cause rework or silently break stated Ready-for-review criteria during implementation.

The value warrants the plan. Scope stays faithful to Mission 4 of the settled shaping brief, puts the data-loss fix (`worldcrafter-kd6e`) and layout/anchor enablers (`worldcrafter-vfow`, `worldcrafter-6i2j`) ahead of dependent delivery (`worldcrafter-gs2x`, `worldcrafter-z2ab`), and keeps explicit exclusions clear. No `Shrink:` or `Reject:` finding is warranted.

Reviewed `mission.md`, `decisions.md`, and all seven item files (`worldcrafter-kd6e`, `worldcrafter-vfow`, `worldcrafter-6i2j`, `worldcrafter-gs2x`, `worldcrafter-z2ab`, `worldcrafter-uiqt`, `worldcrafter-bp3y`) at `3dfdcbc01f41dc36509580dc8feb2f2421522cc8` against `docs/shaping/demiurge-ia-authoring-rework.md`, `docs/rebuild/story-proposals.md`, `worldcrafter-lfyv`, and the current codebase (`app/src/agent/{proposal-plan,proposals,bookkeeping}.ts`, `app/src/story/{store,trash,commands,learning,order}.ts`, `app/src/context/{builder,gather,requests}.ts`, `app/src/generate/context-viewer.tsx`, and `app/src/app/{article,article-drafts,articles,bookkeeping,document-tools,generation,generation-ui,gloss,history-session,inspector,pages,passages-controller,services,story-review,story-reviews,trash,work-guards,writing-tools}.ts*`). Did not read any other round-1 reviewer's file before forming this assessment or recording this verdict (only `1-eivb.md` was present in `.atelier/missions/worldcrafter-b62u/reviews/`).

Could not check runtime Chromium behaviour or live provider execution; this is a static plan and codebase contract review.

## Finding 1: Important: Trash guard policy contradicts `worldcrafter-gs2x`, and `checkGuards` does not catch Trash-and-restore
Recommendation: fix now

Two linked gaps affect `decisions.md` §1–§2, `worldcrafter-kd6e`, `worldcrafter-6i2j`, and `worldcrafter-gs2x`:

1. **Unresolved Trash policy for idle offscreen work.** `decisions.md` §2 explicitly separates active writes from idle comparisons for automatic checkpoints (*"Active writes also guard automatic checkpoints. An idle comparison alone need not stop them"*), but does not draw that line for Trash (*"Protect departure, checkout and removal"*), and `worldcrafter-6i2j` asks for *"shared guards for offscreen work, including ... Trash."* Meanwhile, `worldcrafter-gs2x` requires *"Verify stale refusal after ... restoring from Trash."* If the shared Trash guard blocks removal while an *idle* pending Bookkeeping review or Write & revise preview exists (as `preventDeparture` does for checkout/departure), a writer cannot Trash-and-restore a document with a pending review through the app's Trash UI without discarding the review first. If Trash instead blocks only on *in-flight* streaming/collection/apply/insert operations and permits removal while idle previews/reviews exist, the plan needs to state that rule and specify how the orphaned preview/review stays reachable to copy or discard after `app/src/app/trash.ts:514` closes the document's tabs.
2. **Trash + restore bypasses `proposal-plan.ts`'s `checkGuards`.** In `app/src/story/store.ts:471-494` and `app/src/story/trash.ts`, moving an article or scene to Trash creates a separate `trash/<kind>/<id>` record and restoring it deletes that `trash` record, without deleting or modifying the underlying `actor/<id>` or `scene/<id>` record. The target's `story-identity` marker therefore does **not** rotate across a Trash-and-restore cycle. Because `checkGuards` (`app/src/agent/proposal-plan.ts:450-481`) only compares `generations[guard.id]` and checks whether the record is *currently* in `story.trash`, reusing it unchanged in `worldcrafter-kd6e` will **allow** applying a pre-Trash Bookkeeping suggestion after Trash restoration, violating `worldcrafter-gs2x`'s Ready-for-review check.

Clarify in `decisions.md` and the affected items (`worldcrafter-kd6e`, `worldcrafter-6i2j`, `worldcrafter-gs2x`) (a) whether Trash blocks only active operations or also idle offscreen previews/reviews (and how orphaned items remain reachable to copy/discard), and (b) require `worldcrafter-kd6e`'s single-suggestion guard (or shared guard helper) to cover the target/referenced `trash/<kind>/<id>` identity markers—or explicitly invalidate retained reviews on Trash—so a Trash-and-restore cycle cannot slip past Apply.

## Finding 2: Important: Unsettled entry point for "At this point" (`worldcrafter-bp3y`) breaks reader/planned scenes or collides with `worldcrafter-vfow`
Recommendation: fix now

`worldcrafter-bp3y` requires opening "At this point" from both **written** and **planned** scenes and explicitly checks *"Verify readers, split panes, keyboard and phone widths."* It has `blocked_by: []` and runs in parallel with `worldcrafter-vfow`.

In the current codebase:
- `DocumentTools` (`app/src/app/document-tools.tsx:27`) returns `null` whenever `session.readOnly` is true, so anything placed inside `DocumentTools` is unreachable in read-only **reader** tabs (and is also absent from non-live split-pane mirrors in `app/src/app/pages.tsx:80`).
- Planned scenes (no `documentId`) open in `RecordSheet` (`app/src/app/inspector.tsx:2039-2124`), not `DocumentPage`, so they never mount `DocumentTools`.
- Adding a fifth button to `DocumentTools` on written scenes conflicts with `decisions.md` §2 (*"Keep all four tools in reach"*) and with `worldcrafter-vfow`'s stabilization of the 4-button `.document-toolbar` (which uses a 2×2 narrow-width grid in `app/src/app/styles.css:5287`).
- Beat notes (`PASSAGE_BEATS_KIND`) are stored in document `annotations`, and `DocumentTools` skips `getPassagesController(session)` on read-only sessions (`document-tools.tsx:25`), so checking a written scene from a reader tab or `RecordSheet` needs a read-only annotation read rather than instantiating a mutating passages controller.

Settle in `decisions.md` §4 and `worldcrafter-bp3y` where "At this point" mounts so one consistent on-demand control works on written scenes (including read-only reader tabs and split panes) and planned scenes (`RecordSheet`) without adding a fifth button to `DocumentTools` or colliding with `worldcrafter-vfow`, and state that beat notes are read read-only without mutating annotations.

## Finding 3: Useful: Capture anchored-beat source text in `worldcrafter-6i2j` and surface active/pending tool state after remount
Recommendation: defer

In `app/src/app/writing-tools.tsx:178-187`, when `job === "Draft beat"` on an already-anchored beat, `excerpt` is forced to `""` (`beat || cleared === selectedText ? "" : selectedText`) even though `rewriteTarget` is `{ kind: "beat", beatId: beat.id }` and `Keep as alternative` replaces those anchored blocks. If `worldcrafter-6i2j` only retains `draft.quote` (`excerpt`) as the known source text, `worldcrafter-z2ab` will display a beat rewrite as pure additions instead of a word diff against the anchored beat prose.

Additionally, `DocumentTools` currently keeps `active` in local component state (`app/src/app/document-tools.tsx:20`, defaulting to `null`), so returning to a tab after switching pages or swapping split-pane focus remounts all four tools collapsed. Ensuring `worldcrafter-6i2j` and `worldcrafter-gs2x` show an active/pending indicator on the toolbar button (and open the relevant tool when followed from the offscreen recovery action) keeps streaming progress, Stop, and unapplied suggestions visibly reachable on return.

## Finding 4: Useful: Freeze `runBookkeeping` query reads to the review snapshot and keep saved requests on failed `Write & revise` runs
Recommendation: defer

Two smaller consistency seams against the current code:
1. In `app/src/agent/bookkeeping.ts:1080-1143`, `runBookkeeping` loads `story` once for `subject` and `createProposalTools`, while `createQueryTools(storage, ...)` queries live `storage` on each tool call. If the writer saves an edit while Bookkeeping is running, query tools can see post-edit bible state while proposal tools validate and stage against the pre-edit snapshot (unlike `app/src/agent/proposals.ts`, which serves all queries from the frozen initial active snapshot).
2. In `app/src/app/generation.ts:488-522`, `tryText` saves the assembled `ContextRequest` before `send(...)`, but discards `record` when `send` fails or returns empty text (`{ ok: false, problem }`). Retaining `record` on error lets `worldcrafter-uiqt` inspect why a `Write & revise` attempt failed or returned empty text, matching its goal of diagnosing unexpected results from the request itself.

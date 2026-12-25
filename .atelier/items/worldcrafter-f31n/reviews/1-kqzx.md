---
schema: atelier.review
schema_version: 3
round: 1
commit: cce7d5f2160ada3e460a8064558668b977a31477
reviewers:
- thread:delegated-task:command%3Amcp%3Afdaaa54f-b299-485c-8312-b403806a4e11%3Adelegate-task%3Aff69546c-80fa-46fd-8cc1-a4f4b175e0c4
model: null
verdict: conditional
created_at: 2026-12-25T09:57:47.057Z
---

## Summary

- **Complexity:** high — replaces the old discussion pages with a persistent sidebar subsystem spanning state (`co-author.ts`), UI and keyboard/screen-reader handling (`co-author-view.tsx`, `co-author.css`), live tool narration (`agent/doing.ts`), turn change summaries (`run-change.tsx`, `undo/describe.ts`), routing/shell integration, and two-screen layout tokens.
- **Value:** high — delivers the core outcome of mission `worldcrafter-9t1b` (one co-author sidebar beside every page, following or pinned, plain-language live status, one-step undo over later edits, and two-screen layout).
- **Risk of merging it:** medium — touches every page's frame and retires the old discussion pages, though nothing stored or synced changes and old routes and saved tabs are migrated cleanly.

The value outweighs the complexity and risk; nothing exceeds the item's outcome.

What I checked and how:
- Read the full diff for the core implementation (`co-author.ts`, `co-author-view.tsx`, `co-author-parts.tsx`, `co-author.css`, `talk.ts`, `run-change.tsx`, `reply-text.tsx`, `reading-line.ts`, `references.ts`, `anchored-talk.tsx`, `scratchpad-discussion.tsx`, `shell.tsx`, `router.tsx`, `services.ts`, `tab-routes.ts`, `work-guards.ts`, `agent/doing.ts`, `agent/runner.ts`, `agent/script.ts`, `undo/describe.ts`, `talk/scope.ts`, `talk/talk.ts`), tests (`co-author.app.test.tsx`, `anchored-talk.app.test.tsx`, `scratchpad.app.test.tsx`, `run-change.app.test.tsx`, `doing.test.ts`, `reply-text.test.tsx`, `frame.styles.test.ts`), scripts (`co-author-trial.ts`, `shots.ts`), and docs (`DESIGN.md`, `PRODUCT.md`, `AGENTS.md`, `docs/rebuild/talk-pages.md`).
- Ran `bun run check:fast` in `app/`: lint, type-check, and all unit/app tests passed.
- Ran `bun run build && bun run check:co-author && bun run check:undo` in `app/`: all passed. Reproduced the browser timings on the built app: 500-message conversation opened in 84 ms (24 drawn); key latency in the prose beside it was 7 ms median (p95 10 ms) idle and 17 ms median (p95 25 ms, worst 34 ms) while the co-author worked; screen reader announced `"Thinking…"`, `"Writing a reply…"`, `"The co-author is done."`.
- Inspected the screenshots in `~/f31n-shots/final3`, including `fold-keyboard/co-author-changed.png` and `fold-side-keyboard/co-author-changed.png` as requested in the Report (plus `fold-keyboard/co-author-raised.png`, `4k/co-author-{changed,following,sent}.png`, `fold/co-author-{working,working-above,pinned,home,changes,failed,empty,settings,scratchpad}.png`, and `fold-side/co-author-changed.png`). Confirmed the Fold keyboard title fix: the single-line header truncates cleanly with an ellipsis (`The harbour bells are rung fr…`) with balanced vertical breathing room, the back button carries the amber raised dot, the conversation ends at a crisp horizontal rule above the message box, and `What was sent` is underlined.
- Did not re-run `bun run shots`, `bun run check:sync`, or `scripts/sync-builds-trial.ts` (relied on the Report's run plus code/diff inspection and `final3` pictures).

## Finding 1: Important: `⌘J` / `Ctrl+J` cannot focus or close the sidebar when no message box is mounted, and leaves `wantsCaret` stuck

Recommendation: fix now

In `app/src/app/shell.tsx` (`useCoAuthorFrame`), the `j` shortcut toggles the sidebar by checking whether focus is currently inside `#co-author`:

```ts
useShortcut("j", () => {
  const inside = document.activeElement?.closest("#co-author");
  if (inside) {
    coAuthor.setOpen(false);
    focusThePage();
    return;
  }
  coAuthor.setOpen(true);
  coAuthor.wantsCaret.set(true);
});
```

However, `coAuthor.wantsCaret` is only read and cleared inside `Box` (`app/src/app/co-author-view.tsx`). In three normal states, `Box` is not rendered:
1. No model is configured yet (`NeedsModel` renders instead of `Box`).
2. A resolved or archived conversation is open (`Closed` renders instead of `Box`).
3. The tab is read-only (`!talk.readOnly` is false).

In all three states, pressing `⌘J` / `Ctrl+J` from the page opens the sidebar once but never moves focus into `#co-author`, so pressing `⌘J` / `Ctrl+J` again sees `inside === null` and neither focuses the sidebar nor closes it. In addition, `wantsCaret` stays `true` until a `Box` later mounts (for example after navigating back to the list or clicking Reopen), unexpectedly stealing focus into the textarea even after a mouse or touch tap.

This breaks the Done when lines for opening/closing the sidebar with a key on every page and full keyboard operation.

**Required fix:** Consume `coAuthor.wantsCaret` in `Sidebar` (or fall back in `Sidebar` when no `.composer textarea` exists) so that it always clears `wantsCaret` and focuses `.composer textarea` if present, otherwise a sensible target inside `#co-author` (e.g. `.thread-scroll`, `.needs-model a`, `.thread-closed button`, or `.co-author-hide`). Add a test in `app/src/app/co-author.app.test.tsx` verifying that `⌘J` / `Ctrl+J` opens, focuses, and closes the sidebar when there is no message box (e.g., no model configured or a resolved conversation).

## Finding 2: Important: Editing "What is sent" on the list's draft with no message text, then clicking Discuss, orphans an unreachable draft that blocks departure and version switching

Recommendation: fix now

In `app/src/app/co-author.ts`, `restart()` preserves an edited `fresh` draft when `coAuthor.discuss(about)` is called:

```ts
function restart(scope: TopicScope, aim: Aim) {
  let { fresh } = state.get();
  // What is sent was edited for another subject, so that one stays.
  if (talk.heldSubject(fresh)) fresh = talk.draft(scope);
  else talk.rescope(fresh, scope);
  ...
}
```

If the writer opens **What is sent** on the list's new conversation, edits **From your world** (`heldSubject(fresh)` becomes non-null and `nextEdited` becomes `true`), leaves the message box empty, and then clicks **Discuss** on any scene, passage, or record, the old draft ID remains in `talk.drafts` and `talk.nextTurns`.

In `app/src/app/co-author-view.tsx`, `Conversations` builds the **"Not sent yet"** list by requiring non-empty message text:

```ts
const left = [...drafts.keys()].filter(
  (id) =>
    id !== fresh && !running.has(id) && (unsent.get(id)?.text ?? "") !== "",
);
```

Because `unsent.get(oldId)?.text` is `""`, the orphaned draft is never listed anywhere in the UI, so the writer cannot return to it or discard it. Meanwhile `app/src/app/work-guards.ts` checks `[...services.talk.nextTurns.get().values()].some(nextEdited)`, permanently blocking switching versions, changing the whole world, and triggering `beforeunload` warnings ("Send or discard your edits to what the co-author is sent...") until the page is force-reloaded.

**Required fix:** Include drafts where `nextEdited(nextTurns.get(id))` is true in `left` in `Conversations` (`app/src/app/co-author-view.tsx`), and give `Unsent` a fallback label when `text` is empty (such as naming its subject or `"Edited request"`), so the writer can open it and send or discard it (`Box` already enables `Discard` when `isEdited` is true). Add a test in `app/src/app/co-author.app.test.tsx` covering this case.

## Finding 3: Useful: Retrying a stopped turn that stops again with the same reason does not reload its changes in `useTopicRuns`

Recommendation: defer

In `app/src/app/run-change.tsx`, `useTopicRuns` triggers a reload of session runs using `const turns = `${messages.length} ${stop?.reason ?? ""}``. If a stopped turn (e.g., `step_limit` or `model_error`) is retried via Go on / Try again, writes additional records, and stops again with the same `stop.reason`, `messages.length` and `stop.reason` are both unchanged, so `undo.runsOf` and `undo.load(last)` do not re-run until the conversation is reopened. This dependency key was already on `master`, so it is pre-existing; passing `running !== undefined` into `useTopicRuns` (or keying on a run completion counter) would make `RunChange` refresh whenever any turn finishes.

---
schema: atelier.review
schema_version: 3
round: 1
commit: 8b48fd7caf0dfa6a97eae847dfd094b6d2b0d1b9
reviewers:
- thread:delegated-task:command%3Amcp%3Ab3a7f092-0398-4b05-974c-b3e78c34cbd0%3Adelegate-task%3A7eec9601-b694-49c4-be58-578a07785f56
model: grok-4.6
verdict: approve
created_at: 2026-12-24T08:33:28.663Z
---

## Summary

- **Complexity:** medium. One layout contract, several owners: the document request, the discussion slip, the Settings provider page, toasts, story-tree notes, and Versions asking.
- **Value:** high. Sumeet asked for no random cards over the writing. This is the second item of that pass.
- **Risk of merging it:** medium. It reaches every scene, article, discussion, Settings, and toast. Failures show. A revert undoes it.

The value is worth the rest. No `Shrink:` or `Reject:` finding.

Reviewed `master...8b48fd7caf0dfa6a97eae847dfd094b6d2b0d1b9` (28 files, +559/−635) against the item, `DESIGN.md`, and the Done-when lines. Did not change product source.

Reproduced each line that could fail, against `app/dist/` in headless Chrome with focus emulation:

- Scene, article (`/doc/entry-ardelia`), and discussion requests open as `.page-frame > .side-panel`. Opening Prompt moved nothing on the scene or the article (prose boxes identical). Discussion Context at 1440 sits in the side column, does not cover the composer, and adds no sideways scroll. At 390 both are a sheet at the bottom (`top: auto`, pane max-width 1059px).
- Closing a scene or article request returns focus to the prose. Closing discussion Context, after focusing the opener, returns focus to Context.
- Add provider is a `.provider-page` inside Settings, not a second dialog. Escape, Back, and Close Settings on a clean page leave Settings open; with an unsaved API key they stay and say "Save what you changed".
- Toasts sit at the middle of the page foot (bottom 56px, centre aligned with the pane) and miss the rail: a move, a removed beat, a story-tree deletion, and a World-page edit report.
- A story-tree failure is plain amber text under the page (`story-tree-note`, no box). "What was sent" is off an idea's menu; it stays on a page that has a direction.
- Versions opens on `.dialog-title`, not Refresh. Naming a moment is asked under its buttons (12px gap).
- `bun scripts/shots.ts --only scene,scene-request,scene-generate,discussion,discussion-context,settings-provider,settings-add,versions,versions-moment,tree-failed,tree-sent,tree-deleted,article,article-tool,moved` passed at 1440×900 and 390×844, including every `still` shot in that set.

Ran `cd app && bun test` on `topics.styles.test.ts`, `topics.app.test.tsx`, `settings.app.test.tsx`, `document-tools.app.test.tsx`, `generate.app.test.tsx`, `story-trees.app.test.tsx`, `versions-dialog.app.test.tsx`, `beats.app.test.tsx`, `inspector.test.tsx` (262 pass), and `bun run build`.

Could not check Safari, a physical phone, a live model turn, or the rest of the shot catalog. The item's acknowledged phone limit holds: at 390 the Context sheet covers the composer.

## Finding 1: Useful: Escape does not close a discussion slip while its panel has the focus it is given on open

Recommendation: defer
Dropped by 905adc02-8d96-421b-845f-771f42259f38: Fixed in worldcrafter-xbn5: SlipHost, which takes focus, handles Escape.

`DESIGN.md` still says Escape closes a slip except from a field. `SlipHost` focuses `.side-panel.topic-slip` when the slip opens. Escape is handled on the inner `.context-viewer` (`closeOnEscape` in `agent-slip.tsx`), which never sees a key whose target is the wrapper.

Reproduced against `app/dist/` with focus emulation: open Context, leave focus on the panel, dispatch Escape. The slip stays. The same key on a scene request closes it, because `RequestSlip` handles Escape on the focused `.request-slip` itself.

Master already focused the wrapper and listened on the child. Close still returns focus to Context. Put `closeOnEscape` on the focused panel, matching the document request, so Escape from the open discussion slip does what the design says.

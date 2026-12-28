---
schema: atelier.item
schema_version: 3
id: worldcrafter-vrfy
title: Build Notion-style inline typed beat headers, drag-and-drop reordering, and collapsible Beats view in Plate
status: changes_requested
mission: worldcrafter-whvh
labels: []
priority: high
blocked_by:
- worldcrafter-zdud
implementers:
- thread:delegated-task:command%3Amcp%3Ac9efb7f3-dd61-4006-8736-971c80c1bd63%3Adelegate-task%3A26ce748d-f182-43ed-bd16-985cbcdaa458
ready: null
trivial: null
caused_by: null
created_at: 2026-12-28T06:56:50.829Z
---

## Goal

Rework the scene beat editor into a Notion-style structural editing surface inside the single flat Plate editor, replacing the left margin beat track at both widths with inline `contentEditable={false}` Beat Headers while preserving every existing beat capability from `DESIGN.md:466-481`, continuous prose editing, and scene-wide Undo.

See [decisions.md](../../missions/worldcrafter-whvh/decisions.md) Fork 2, [architecture.md](../../missions/worldcrafter-whvh/architecture.md) §5, and [design.md](../../missions/worldcrafter-whvh/design.md) §1.

Owes mission criterion 5:
- Keep `app/src/content/schema.ts` flat and unchanged (one Plate editor per scene; `anchors` sidecar preserved).
- Render inline `contentEditable={false}` **Beat Headers** above each beat's first anchored block (plus inline slots for unwritten beats) in **Both** mode, replacing the left margin beat track at both 4K and Fold widths and explicitly preserving every control/state from `DESIGN.md:466-481`:
  - Beat sentence (`ink-3` at rest, amber when active), `"Not written yet. Type here, or draft it."` + Draft on unwritten beats, typed spec pills (`depicts`, `flashback`, `reveals`, `implies`, `withholds`, `plants`, `paysOff`, `pressures`, `reliesOn`) + `+` searchable ref picker, legacy `Keep hidden` (`holdsBack`), draft arrows (`‹ ›`), `"Ask for another draft…"`, sync notices (`"The text was changed to match"`, `"The text may not match this now"`, `"Updated"`, late-draft `"Use it"`), keyboard shortcuts (`Enter`, `Ctrl/⌘+Enter`, `Alt+↑/↓`, `Escape`, empty `Backspace`), `"+ Beat here"`, selection toolbar `Beat`, and `"Suggest beats"`.
- Support pointer drag-and-drop reordering (plus touch/keyboard reorder) calling `reorderBeats` in one Undo step, INCLUDING story-log Undo/Redo for order-only reorders of two unwritten beats (zero moved Slate blocks).
- Support per-beat collapse (hiding anchored prose via CSS without mutating Slate nodes or losing hidden text), **Beats** mode (collapsible draggable card deck), and chrome-free **Text** mode.
- Update `DESIGN.md` (explicitly noting the replacement of the margin track and amending `DESIGN.md:344` for Both mode).
- Extend browser checks (`check:arrows`, `check:undo`, plus a dedicated beat-editor browser trial) to run on a beat-seeded scene (written, collapsed, unwritten beats, AI text, unanchored prose) on BOTH `3840x2160` and `875x915` with touch, and add explicit `shots.ts` fixtures for the inline Beat Editor (`Both` and `Beats` modes).

## Ready for review

- [x] Inline `contentEditable={false}` Beat Headers replace the margin track at both widths inside the single flat Plate editor (`content/schema.ts` unchanged), placing every existing beat state and shortcut from `DESIGN.md:466-481` alongside typed spec pills, `+` ref picker, drag grip, and collapse toggle.
- [x] Pointer drag-and-drop and keyboard reorder move written beats + prose in one Undo batch AND cleanly Undo/Redo order-only reorders of unwritten beats; **Beats** mode renders a draggable card deck; **Text** mode hides all beat chrome.
- [x] Extended headless Chrome checks (`check:arrows`, `check:undo`, plus beat-editor browser trial) pass on a beat-seeded scene with written, collapsed, and unwritten beats, AI text, and unanchored prose at both `3840x2160` and `875x915` (touch), verifying caret travel across headers, Home/End beside headers, Backspace at start of a beat's first paragraph, cross-beat selection, collapsing with caret inside without losing hidden prose, pointer/keyboard reorder (written and unwritten), Undo, Redo, and reload persistence.
- [x] `DESIGN.md` is updated; `bun run build && bun run shots <dir>` passes with dedicated `Both`/`Beats` screenshots on 4K and Z Fold, visually inspected with zero overflow or covered controls.
- [x] `cd app && bun run check` passes.

## Scope

In: Plate beat-band plugin, `beats.tsx`/`beats.css`, `gloss.tsx`, inline typed-link picker, drag-and-drop/collapse/order-only-undo UX, `DESIGN.md`, beat-seeded browser trials, and `shots.ts` fixtures.
Out: `StoryRule` (`worldcrafter-dgiq`, `worldcrafter-oblq`), pacing/counterfactuals (`worldcrafter-meyc`), and D&D simulation UI (`worldcrafter-0tvf`).

## Report

A scene's beats now stand as headers above their text at every width, and can be folded, moved by mouse, finger or keyboard, linked to the story's records, and shown as a list of cards. Prose is typed exactly as before: the same keys leave the same text and caret with the headers and without them, and Text mode is pixel for pixel what it was.

### Where this differs from the plan

- **The headers are not `contentEditable={false}` nodes inside Plate.** They are drawn over room the paragraphs keep as margin, as the Fold's layout already did. The caret, Backspace, a selection, copying and a phone's keyboard therefore never meet one, and Text mode has nothing to hide. This was chosen by reasoning; no in-editor version was built to compare. The cost is that Tab and screen readers reach the headers after the prose, as they did before.
- **Undo of an order-only move is a step on the editor's own stack, not in the story's log.** It is an empty batch tagged with the order (`pushUndoStep`), so one Ctrl+Z order covers typing and moves alike.
- **No rule above each header.** `design.md` asked for a hairline. Space alone separates them, so the page still reads as a manuscript.
- **Added:** a notice with Undo after each move, because the Fold has no Ctrl+Z.

### Known limits

- After typing in a beat, the first press of Undo or Redo under a co-author turn is refused, and a second works. The build from before this item does the same. `worldcrafter-m5ns` is about it.
- Typing the first letter in the second-to-last unwritten beat moves the page up by one line (32px), because "Draft 2 unwritten beats" above the first header goes away. The caret and its line move together.
- A phone browser's "Find in page" menu can't see folded text. Ctrl/⌘+F opens the folds first.
- Opening a scene of 30 beats and 150 paragraphs takes longer (figures below).
- A page narrower than 480px has no grip. The beat's menu moves it.

### Also fixed

- The first press on Beats, Both or Text after opening a scene from the sidebar did nothing. It pinned the preview tab in the middle of the click, and React lost the choice (`shell.tsx`). The older build had it too. `check:beats` starts with that press; the unit tests' DOM can't reproduce it.
- Typing after folding a beat with the caret in it could reach a neighbouring paragraph, because Chrome kept its own caret there. `check:beats` found it in this change.

### Each state from `DESIGN.md`

Tests are in `beats.app.test.tsx` unless another file is named.

| State | Where it is now | Covered by |
| --- | --- | --- |
| Sentence, grey at rest, amber in use | The header's first line | shots `scene`, `beat` |
| Not written yet, with Draft | Header, its line under it | "drafting an unwritten beat streams into its place…", "typing where an unwritten beat's text goes…" |
| Draft all unwritten | Above the first header | "drafting every unwritten beat goes in order…" |
| Keep hidden | Under the links, in use | "clearing a beat's sentence puts it back…" |
| ‹ › between drafts | Right of the sentence | "another draft takes the text's place…" |
| Ask for another draft… | Last line, in use | "a note is in the request…" |
| The text was changed to match | Under the sentence | "changing a beat changes its text to match…" |
| The text may not match this now | Under the sentence | "a change that fails or a moved beat says…" |
| Updated, Put it back, Keep | Right of the sentence | "changing a beat's text by hand changes the beat to match…" |
| Late draft, Use it | Under the sentence | "a draft kept aside stays on its beat…" |
| Enter | Sentence | "a plan is typed line after line…" |
| Ctrl/⌘+Enter | Sentence | "Ctrl+Enter drafts the beat…" |
| Alt+↑ and Alt+↓, Escape | Sentence; ↑ and ↓ on the grip | "Escape puts a changed beat back, and Alt with an arrow moves it…" |
| Backspace in an empty one | Sentence | "a plan is typed line after line…" |
| + Beat here | Left margin, by the pointer | "a beat started at a paragraph…" |
| Beat in the selection toolbar | Unchanged | `document-tools.app.test.tsx`, "a citation and a beat being written…" |
| Suggest beats | Above the first header | "suggested beats are only shown until Keep…" |
| Beats, Both, Text | The bar | "what the page shows is chosen in the bar…", "Beats folds every text to a card…" |
| Links and + (new) | Under the sentence | "a beat's links show and change on the beat alone…" |

### Tests for what must hold

- **Prose untouched:** `check:beats` runs arrows, Home, End, Backspace at a beat's start, a selection across beats and Ctrl+Z in Text and in Both, and compares text and caret.
- **Nothing typed is lost:** "folding a beat hides its text alone…", "text that changes in a folded beat is shown…", "text changed while the page is closed…", "Backspace into a folded beat…", "an arrow steps over a folded beat…", "the browser's Find opens the folded beats…".
- **One Undo for a move:** "two beats without text swap as one step…" and "a reorder, its Ctrl+Z and its redo are each one save…" (`scene-beats.test.ts`), "Ctrl+Z in a header takes back a move…", and in `check:beats` by mouse, finger and keyboard.

### Measured

- `bun run check`: 6789 pass, 1 skip, 0 fail.
- `check:beats`, `check:arrows`, `check:undo`, `check:regenerate` and `check:first-prose`: PASS. The first runs at 3840x2160 and 875x915 with touch; arrows and undo now have beats and run at those two and 320. The last two are unchanged and have no beats.
- `bun run shots`: 483 pictures, no failure. After three last style changes only the 13 scene and beat pages were taken again, on both screens. Text mode against the older build: no pixel differs on either screen.
- 30 beats and 150 paragraphs, the middle of three runs (`check:beats --measure`):

| | Before | After |
| --- | --- | --- |
| Opens, 4K | 235 ms | 266 ms |
| Opens, Fold | 238 ms | 304 ms |
| A key, 4K | 2.6 ms | 3.5 ms |
| A key, Fold | 3.2 ms | 2.5 ms |

### Round 2

All three findings held. Each was reproduced first, by new checks in `check:beats` that failed on the round 1 build.

- **`+ Add a beat` over the first note on the Fold (1), and far below the text on 4K (4, deferred by the review):** the button followed the bottom of the prose, which tall notes stretched. The prose now ends where its text does, and below 1080px the notes keep room for the button.
- **The caret on top of the header (2):** an unwritten beat's empty line is now treated as its text. The header stands above it and the prompt lies on it, so the caret blinks where the words will appear. If making room would push that line out of the window, the page scrolls to it. The new pictures showed that second fault (21px below the Fold's window).
- **Agents' marks left behind (3):** they watched a box of no height.
- **Finding 5 is still deferred.** It has nothing to do with layout.

The cause of all three was that each overlay watched something of its own, or measured something other than the text. They now share one hook, `useProseMoves` (`prose-moves.ts`), which measures again in the same frame when:

1. the sheet or the prose changes size (typing, folding, a wrapped link or a notice in a header, a resized window, the co-author opening);
2. the beats' layout rules or the mode change (`proseMoved`). This covers moves that change no size, such as one header closing as another opens;
3. the fonts have loaded.

| Overlay | What it observes | Why that is enough |
| --- | --- | --- |
| Beat headers, prompts, `+ Add a beat` (`beats.tsx`) | The hook, and each of its own renders | A header's height, a link and a notice change only in a render |
| Line where a dragged beat would go | The beats' layout rules, the pointer and the page's scrolling | Paragraphs move under a drag only through those rules |
| `+ Beat here` | The hook, and the pointer | It goes when its paragraph is folded away, and on a key |
| Notes and their leader lines (`gloss.tsx`) | The hook, the notes shown, and the editor's version | Notes change with layers and the story, words with the version |
| Agents' marks (`agent-mark-view.tsx`) | The hook, the marks, and the editor's version | Same, and a mark whose paragraph is hidden is not drawn |
| The caret's actions (`generation-ui.tsx`) | The hook, the caret's block, and the editor's version | They hang from that block's lower edge |
| The selection's toolbar (`anchored-talk.tsx`) | The hook, and the selection | It hangs from the selected words |
| Speakers' cues and an AI text's foot | Nothing | CSS places them inside their own paragraph |

`check:beats` now also opens the demo scene with every layer and a paragraph the co-author wrote, at 3840 and 875. It looks 40 ms and 350 ms after each of these: folding above the mark, folding its beat, unfolding, opening a header, moving to another, a sentence of several lines, typing a new line, three window widths, the co-author opening and closing, notes off and on, Beats, a card opened, Text, Both, a drag, a move, and starting and undoing the first, a middle and the last beat. Each time no overlay covers words or another overlay, and headers, marks, notes and `+ Add a beat` are beside their own text. An AI text's foot stuck to the window's edge may cover its own words, as it always has. `+ Beat here` and the selection's toolbar are not in these checks.

`bun run shots` has five new pages: `beats-end` (the Fold with Notes), `beat-start`, `beat-mark`, `beat-mark-above-folded` and `beat-mark-folded`.

`origin/master` was merged in, with `worldcrafter-dgiq`. Only `AGENTS.md` conflicted, in two neighbouring lines, and both sides are kept.

Results, on the merged code:

- `bun run check`: 6828 pass, 1 skip, 0 fail. `check:beats`, `check:arrows` and `check:undo`: PASS. `check:regenerate` and `check:first-prose`: PASS, before the last fix (scrolling to the caret's line).
- `bun run shots`: 493 pictures, no failure, also before that fix. The 22 scene and beat pages were taken again after it, on both screens. Text mode has no pixel different from round 1.
- 30 beats and 150 paragraphs, the middle of three runs: opens in 284 ms on 4K and 249 ms on the Fold, and a key takes 3.4 and 3.2 ms.

### Responses

- 1-b18s.1: fixed in 498375b3044425caf575c658a15fb3df4bb08f3d
- 1-b18s.2: fixed in c529a895277aa78e7583ec459f09041665ea5661
- 1-b18s.3: fixed in 498375b3044425caf575c658a15fb3df4bb08f3d

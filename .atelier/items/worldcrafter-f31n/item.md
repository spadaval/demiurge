---
schema: atelier.item
schema_version: 3
id: worldcrafter-f31n
title: Put the co-author in a sidebar beside any page, following it or pinned to a subject
status: building
mission: worldcrafter-9t1b
labels: []
priority: high
blocked_by:
- worldcrafter-9gxz
implementers:
- thread:delegated-task:command%3Amcp%3A05c69dbf-e981-469d-91b4-daa55f644933%3Adelegate-task%3A7fac8324-918c-4549-a330-72ff73c42a1e
ready: null
trivial: null
caused_by: null
created_at: 2026-12-24T18:34:03.131Z
---

## Goal

The co-author sits in a sidebar beside any page, with a surface and an edge of its own. It follows the writer or is pinned to a subject, says what it is doing in the writer's words ("Adding Orrin Pell", never "Running addActor"), and shows under each turn what changed, with links to the records and one Undo.

Discuss stays on every page, passage and record that has it now, and opens a pinned conversation here. The page of a subject lists its conversations. It owes the mission decisions 4 and 6 and criterion 9. worldcrafter-9gxz settled how a message records its subject and how a page's conversations are listed (`about` and `topicsOn`), and this item changes neither.

`sidebar-mock.png` beside the mission is the direction Sumeet was shown on 2026-12-24. It fixes what is there and in what order, not colours or sizes. For those, `DESIGN.md` is right.

## Ready for review

Working with it:

- [x] The sidebar opens and closes with a control in the frame and a key, on every page, and stays as it was left when the writer changes page or reloads. The page beside it can be written in while the co-author works.
- [x] **Following.** The message box names the open page, and the next message is about it. Changing page changes the name and nothing already said or typed. The writer can take the page off, and the message is then about the world.
- [x] **Pinned.** Discuss on a page, a passage, a record, a chapter and a row's menu opens a conversation pinned to that, and says so. Changing page leaves it. The writer can switch between following and pinned.
- [x] The Scratchpad's text is sent only with a message whose box names the Scratchpad when it is sent. A test follows the writer onto the Scratchpad and off again, and looks at both requests.
- [x] The writer can start a new conversation, and find and open any earlier one: this page's first, then the rest. Those a model raised are still marked and counted. Everything a discussion's page can do now can still be done: rename, resolve, reopen, see and edit what is sent, stop, try again, add a message to a running turn, and keep what is typed but not sent.
- [x] Links and saved tabs to discussions from before open the conversation. The old pages are gone unless one still has a use, and the Report says which.

What it says:

- [x] While it works, one line says what it is doing, with the names of the records, for all six tools and for a script. A test goes through every tool and finds no tool name, ID or field name in what the writer sees.
- [x] Under a turn are the records and texts it created, changed and removed, by name. Pressing one opens it, with the conversation still there. One Undo takes back the whole turn.
- [x] A test takes back a turn that wrote many records and prose, after the writer has changed some of them, and keeps what the writer wrote (criterion 7).

How it looks:

- [x] On the full 4K window (3840 by 2160 at 100%) and the Fold's inner display (875 by 971 with touch, and turned on its side), the sidebar and the page beside it look made for that size. With the Fold's keyboard open, the message box and the last lines can still be seen. The Fold's window is a little lower than 971, by the browser's own bars.
- [x] `bun run shots` takes both sizes by default, with the sidebar closed, following, pinned, working, after a turn that changed many records, failed, and with a long conversation. The rule that prose never moves is gone from the checks and from `DESIGN.md`. What prose does instead is move once, when the sidebar opens or closes, with the line being read still in sight.
- [ ] A reviewer who saw none of the work looks at those pictures as a design review, and finds nothing broken or cramped.

And:

- [x] A conversation of 500 messages opens, and typing in the page beside it while the co-author works, without a delay the writer would notice. The Report gives both times.
- [x] It can all be done from the keyboard, and a screen reader is told what the co-author is doing without being told every word.
- [x] `DESIGN.md`, `docs/rebuild/talk-pages.md`, `PRODUCT.md` and `AGENTS.md` describe what is there now.
- [x] `cd app && bun run check`, `bun run build`, `bun run check:undo`, `bun run check:sync` and `bun run shots` pass.

## Scope

In: the sidebar, the layout around it on the two screens, removing the rule and check that prose never moves, `DESIGN.md`, `docs/rebuild/talk-pages.md`, what `PRODUCT.md` says of Discussions, and what `AGENTS.md` says of `bun run shots`. Also where discussions a model raised, and their count, are found. Out: Process, page history and the world's history. The sidebar's head leaves room for page history, which worldcrafter-kdz0 adds, and shows nothing for it yet.

After it lands the mission stops until Sumeet has tried it on both screens.

## Report

**Done:** the co-author is a sidebar beside every page. It follows the writer or is pinned, says what it is doing by name, and lists what each turn changed with one Undo. Every line above is ticked but the design review.
**Next:** a fresh design review of the new pictures by someone who saw none of the work, which the lead starts. They are in `~/f31n-shots/final2` on the shared machine, outside the repository: `4k`, `fold`, `fold-side`, `fold-keyboard` and `fold-side-keyboard`. The co-author's start with `co-author-`. The first review's pictures are still in `~/f31n-shots/final`.

Nothing stored changes, so the Worker, the database and older builds are as they were. `scripts/sync-builds-trial.ts` passes against master's build.

### What the first design review asked for

I checked every point against its picture before changing anything. All 14 held.

1. **The name in the message box** has a row of its own where the box is under 480 px wide, so "The whole world" and "4.2 The Sealed Door" are whole on the Fold. The × is 44 by 44 px on touch.
2. **See changes** scrolls so that its head, with Hide changes and Undo, and the first change are in view, and takes the caret out of the message box. `bun run shots` fails if it doesn't. The conversation used to jump to its end when anything in it was opened, which hid them. In a window under 600 px high the two heads are one and the box starts as one line. A long title is cut after two lines there.
3. **A row in the list** has the date on its second line, which wraps and is never cut. Only ··· is at the right.
4. **Without a model** there is one sentence and one ordinary button, and no message box.
5. **A short conversation** begins under its head. The line that says what the co-author is doing stands under its turn, and sticks to the edge above the box while the turn is out of sight.
6. **That line** is worded to fit in two lines ("Adding The Low Ringers and 3 more, and changing 2 others"), has a light running along the rule over it, and has Stop as a filled button. With reduced motion the rule is lit and still. The row in the list says the same in place of "Working…".
7. **What a model raised** is an amber dot on the button that opens the co-author. A screen reader still hears the number.
8. **Wording**, changed in `undo/describe.ts` so that History, Versions and the co-author agree: Person, Organization, Name in place of Label, "Place in a group" in place of Membership, and several values on one line. The line that counts names up to seven kinds, so "2 other records" reads "1 motivation" and "1 place in a group". Past seven it names four and says "and 4 more". In What was sent, the context packet is "From your world" with its sections inside it, the address is inside Model, and every line that opens has a chevron.
9. **What a turn changed** has a rule over it and a head: "11 changes", See changes, Undo. New is on a fill and Changed is plain. "Show 5 more" has a chevron and goes once all are shown, and See changes puts the changes in place of the names. Scenes have their numbers.
10. **The whole world** has no pin, on Home or after ×. × clears a pinned name too. "What is sent" has its words at every size.
11. **The AI passage** stands 8 px in from the edge on a narrow page, and the word count is back. It goes only under 440 px. I left the story tree's outline.
12. **The time** is under the last answer and under one that came more than an hour after the one before. Pointing at the foot of any answer shows it.
13. **The tab** says Scratchpad, and so does its History.
14. **Each group in the list** is sorted by the date its rows show, newest first. Renaming a conversation counts as its last change, as that date already did. No date of the last message alone is stored.

The request slip of a passage, on a scene's page, still has its address in the line on top. It is another panel, and the review didn't look at it.

### Where to look

- `app/src/app/co-author.ts` decides what a message is about, `co-author-view.tsx` and `co-author.css` are the sidebar, and `app/src/agent/doing.ts` words what it is doing.
- `run-change.tsx` lists what a turn changed.
- The tests are `co-author.app.test.tsx` (following, pinned, reload, keys, the Scratchpad, screen reader), `run-change.app.test.tsx` (criterion 7: one Undo after the writer changed some of it) and `doing.test.ts` (all six tools and a script).
- `bun run check:co-author <folder>` is new. It tries the long conversation, typing beside a working co-author, the keyboard and the screen reader in Chrome.

### The two times

Measured in headless Chrome over the built app on the shared development machine, with a stub model.

| A conversation of 500 messages | Opens in | A key shows, co-author idle | A key shows, co-author working |
| --- | --- | --- | --- |
| The last 30 turns run by the app, the rest copied in | 76 ms | 9 ms (95% within 25, worst 42) | 17 ms (95% within 23, worst 27) |
| All 250 turns run by the app (`--whole`) | 298 ms | 6 ms (95% within 10) | 13 ms (95% within 68, worst 71) |

The first row is from the last code. The second is from before the design review, and ran while other tests did. A few keys in a turn wait up to 71 ms there. I didn't look into why, because it is under the 100 ms people start to notice.

### What a reviewer should know

- **All the old pages went.** `/talk`, `/topic/…`, `/topics` and `/inbox` stay as addresses that open the sidebar, and saved tabs do the same.
- **Following the writer onto the Scratchpad** names it in the box like any page (finding 1 of `4-ldfg.md`), so the next message sends its text, and × takes it off. The page's subtitle now says so. The mock's words, "only when you attach it", would not have been true. Home, folders, Trash and other pages that are no subject mean the world.
- **The Fold on its side and with its keyboard open** (finding 2) are in the default pictures of the co-author.
- **A new conversation has no title field.** Its first message names it, and it can be renamed after.
- **What was sent** is the literal request, so it shows IDs. It is the one place that does.
- The Scratchpad's extra "history" fold is gone, because What was sent shows the same.
- The Settings role "Agent & Discussion" is now "Co-author", and the interface says conversation where it said discussion or Talk. The code still says topic.
- At 2800px and wider every size is a step larger, everywhere in the app, and prose is 760px wide.

### Bugs found on the way and fixed

- A message was refused while the page it was about was being typed in. It is refused now only when the page can't be saved.
- Beats out of the text's order could hang a wide window. This was on master too.
- Shift+Tab out of a long conversation walked every message and drew older ones as it went. Escape now goes to the conversation first, one Shift+Tab from its head.
- A message about a passage could be sent with a blank quote (the finding deferred in `worldcrafter-9gxz/reviews/1-flzn.md`).
- Margin notes and the request slip ran to 1,300 px wide on a 4K window.
- A conversation could stop following its end by itself, when text came in the moment after it had scrolled there. On the Fold on its side with the keyboard open, a failed turn's Try again then stayed out of sight. Only scrolling up stops it now, and `bun run shots` fails if Try again can't be seen.

### Checks

All passed on 2026-12-25, on the last code: `bun run check` (5,978 tests), `bun run build`, `bun run shots` (388 pictures, no failure), `check:undo`, `check:co-author`, `check:script`, `check:history`, `check:versions`, `check:regenerate`, `check:settings`, `check:first-prose`, `check:sync`, `check:story-trees`, and `scripts/sync-builds-trial.ts` against master's build. After the pictures and the browser checks, only three test files and the documents changed.

- `check:story-trees` failed once before, on one slow unfold (154 ms) while the machine was busy. By itself it passes.
- The first `bun run check` after the design changes failed four tests that still expected the old words and markup. The four are brought up to date, and what they protect still holds.
- `/tmp` on the shared machine reached its quota during the runs, which lost some output. Most of it is other work's (`demiurge-chrome-*` folders from 23 December among it), so I left it alone.

### Design

- **Nothing stored changes.** Whether a conversation follows or is pinned is kept in this browser, beside the rail's own state (`worldcrafter:<world>:co-author`). A conversation begun while following is stored as one about the world, and each message carries `about`, the page it was sent from. A pinned one is stored about its subject, as today.
- **The subject is settled once, when the writer presses Send.** The page is read then, and so is the Scratchpad's text, which is held nowhere else. A page that is no subject (Home, a folder, Trash) means the world. If the writer edited what is sent, the message stays about the page they edited it for.
- **The Scratchpad** (first finding of `4-ldfg.md`): following onto it names it in the message box like any page, and it can be taken off. An empty one has nothing to send, so the message is about the world. Its subtitle says so.
- **What it is doing** is read from the tool call while the model is still writing the call, so "Adding Orrin Pell and 3 more" shows during the slow part. A script reports each call it makes.
- **The frame** gets a third column. The sidebar opens from the right end of the head, and ⌘J or Ctrl+J opens it with the caret in the message box. It is a second column down to about 700px and covers the page below that. The page is scrolled as it opens so that the line being read stays put.
- **Pictures** (second finding of `4-ldfg.md`): 4K, the Fold upright, the Fold on its side, and the Fold with its keyboard open, which also needs `interactive-widget=resizes-content`.
- **Old links** (`/topic/…`, `/talk`, `/topics`, `/inbox`) open the sidebar over the page that was last open. The pages behind them go.

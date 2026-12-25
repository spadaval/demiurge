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

- [ ] The sidebar opens and closes with a control in the frame and a key, on every page, and stays as it was left when the writer changes page or reloads. The page beside it can be written in while the co-author works.
- [ ] **Following.** The message box names the open page, and the next message is about it. Changing page changes the name and nothing already said or typed. The writer can take the page off, and the message is then about the world.
- [ ] **Pinned.** Discuss on a page, a passage, a record, a chapter and a row's menu opens a conversation pinned to that, and says so. Changing page leaves it. The writer can switch between following and pinned.
- [ ] The Scratchpad's text is sent only with a message whose box names the Scratchpad when it is sent. A test follows the writer onto the Scratchpad and off again, and looks at both requests.
- [ ] The writer can start a new conversation, and find and open any earlier one: this page's first, then the rest. Those a model raised are still marked and counted. Everything a discussion's page can do now can still be done: rename, resolve, reopen, see and edit what is sent, stop, try again, add a message to a running turn, and keep what is typed but not sent.
- [ ] Links and saved tabs to discussions from before open the conversation. The old pages are gone unless one still has a use, and the Report says which.

What it says:

- [ ] While it works, one line says what it is doing, with the names of the records, for all six tools and for a script. A test goes through every tool and finds no tool name, ID or field name in what the writer sees.
- [ ] Under a turn are the records and texts it created, changed and removed, by name. Pressing one opens it, with the conversation still there. One Undo takes back the whole turn.
- [ ] A test takes back a turn that wrote many records and prose, after the writer has changed some of them, and keeps what the writer wrote (criterion 7).

How it looks:

- [ ] On the full 4K window (3840 by 2160 at 100%) and the Fold's inner display (875 by 971 with touch, and turned on its side), the sidebar and the page beside it look made for that size. With the Fold's keyboard open, the message box and the last lines can still be seen. The Fold's window is a little lower than 971, by the browser's own bars.
- [ ] `bun run shots` takes both sizes by default, with the sidebar closed, following, pinned, working, after a turn that changed many records, failed, and with a long conversation. The rule that prose never moves is gone from the checks and from `DESIGN.md`. What prose does instead is move once, when the sidebar opens or closes, with the line being read still in sight.
- [ ] A reviewer who saw none of the work looks at those pictures as a design review, and finds nothing broken or cramped.

And:

- [ ] A conversation of 500 messages opens, and typing in the page beside it while the co-author works, without a delay the writer would notice. The Report gives both times.
- [ ] It can all be done from the keyboard, and a screen reader is told what the co-author is doing without being told every word.
- [ ] `DESIGN.md`, `docs/rebuild/talk-pages.md`, `PRODUCT.md` and `AGENTS.md` describe what is there now.
- [ ] `cd app && bun run check`, `bun run build`, `bun run check:undo`, `bun run check:sync` and `bun run shots` pass.

## Scope

In: the sidebar, the layout around it on the two screens, removing the rule and check that prose never moves, `DESIGN.md`, `docs/rebuild/talk-pages.md`, what `PRODUCT.md` says of Discussions, and what `AGENTS.md` says of `bun run shots`. Also where discussions a model raised, and their count, are found. Out: Process, page history and the world's history. The sidebar's head leaves room for page history, which worldcrafter-kdz0 adds, and shows nothing for it yet.

After it lands the mission stops until Sumeet has tried it on both screens.

## Report

**Done:** the sidebar works in the app at both sizes, every Discuss opens it, and the old pages are gone. `bun run shots` takes it on both screens.
**Next:** carry the old pages' tests over (step 10), then steps 8 and 9. Until then `bun run check` fails on those tests.

### Order of work

Each step is one or more commits, and this list is kept up to date.

- [x] 1. Refuse a passage with a blank quote as a message's subject (the finding deferred in `worldcrafter-9gxz/reviews/1-flzn.md`).
- [x] 2. The line that says what the co-author is doing, from any tool call, with its test.
- [x] 3. Following and pinned: the store, and the subject each message is sent with.
- [x] 4. The sidebar itself: its place in the frame, its control and key, the list, the conversation, the message box.
- [x] 5. Every Discuss opens it. Old links and tabs too. The old pages go.
- [x] 6. What a turn changed, with links and one Undo.
- [ ] 7. The two screens: layout, text size, the keyboard, the line being read kept in sight.
- [ ] 8. `bun run shots` at both sizes in every state; the pictures looked at and what they show put right.
- [ ] 9. 500 messages, typing beside a running turn, keyboard, screen reader.
- [ ] 10. Tests of the old pages carried over, documents, all checks.

### Design

- **Nothing stored changes.** Whether a conversation follows or is pinned is kept in this browser, beside the rail's own state (`worldcrafter:<world>:co-author`). A conversation begun while following is stored as one about the world, and each message carries `about`, the page it was sent from. A pinned one is stored about its subject, as today.
- **The subject is settled once, when the writer presses Send.** The page is read then, and so is the Scratchpad's text, which is held nowhere else. A page that is no subject (Home, a folder, Trash) means the world. If the writer edited what is sent, the message stays about the page they edited it for.
- **The Scratchpad** (first finding of `4-ldfg.md`): following onto it names it in the message box like any page, and it can be taken off. An empty one has nothing to send, so the message is about the world. Its subtitle says so.
- **What it is doing** is read from the tool call while the model is still writing the call, so "Adding Orrin Pell and 3 more" shows during the slow part. A script reports each call it makes.
- **The frame** gets a third column. The sidebar opens from the right end of the head, and ⌘J or Ctrl+J opens it with the caret in the message box. It is a second column down to about 700px and covers the page below that. The page is scrolled as it opens so that the line being read stays put.
- **Pictures** (second finding of `4-ldfg.md`): 4K, the Fold upright, the Fold on its side, and the Fold with its keyboard open, which also needs `interactive-widget=resizes-content`.
- **Old links** (`/topic/…`, `/talk`, `/topics`, `/inbox`) open the sidebar over the page that was last open. The pages behind them go.

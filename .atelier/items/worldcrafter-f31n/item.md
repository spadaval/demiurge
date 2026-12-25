---
schema: atelier.item
schema_version: 3
id: worldcrafter-f31n
title: Put the co-author in a sidebar beside any page, following it or pinned to a subject
status: approved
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
- [x] A reviewer who saw none of the work looks at those pictures as a design review, and finds nothing broken or cramped.

And:

- [x] A conversation of 500 messages opens, and typing in the page beside it while the co-author works, without a delay the writer would notice. The Report gives both times.
- [x] It can all be done from the keyboard, and a screen reader is told what the co-author is doing without being told every word.
- [x] `DESIGN.md`, `docs/rebuild/talk-pages.md`, `PRODUCT.md` and `AGENTS.md` describe what is there now.
- [x] `cd app && bun run check`, `bun run build`, `bun run check:undo`, `bun run check:sync` and `bun run shots` pass.

## Scope

In: the sidebar, the layout around it on the two screens, removing the rule and check that prose never moves, `DESIGN.md`, `docs/rebuild/talk-pages.md`, what `PRODUCT.md` says of Discussions, and what `AGENTS.md` says of `bun run shots`. Also where discussions a model raised, and their count, are found. Out: Process, page history and the world's history. The sidebar's head leaves room for page history, which worldcrafter-kdz0 adds, and shows nothing for it yet.

After it lands the mission stops until Sumeet has tried it on both screens.

## Report

The co-author is a sidebar beside every page. It follows the writer or is pinned, says what it is doing by name, and lists what each turn changed with one Undo. Nothing stored changes, so the Worker, the database and older builds are as they were.

### The design review

Two fresh reviewers looked, neither of whom saw any of the work. The first asked for 14 changes, all made. The second, on the pictures after those, found the sidebar deliberate and one thing broken: with the Fold's keyboard open, a conversation's title was cut with no sign that it went on. That is fixed, with the small points below. No third reviewer has looked, so **the code reviewer is asked to confirm the title** in `~/f31n-shots/final3` on the shared machine: `fold-keyboard/co-author-changed.png` and `fold-side-keyboard/co-author-changed.png`. The folder has the full set at all five sizes. `final2` is what the second reviewer saw.

What the second review asked for, by its numbers:

1. **The title in the single head of a short window** is one line that ends in "…", with room above and below. New conversation is gone from that head, and the way back carries the amber dot.
2. **The conversation ends at a rule** over the message box. The outline around Hide changes is whole, and `bun run shots` fails if it isn't.
3. **What was sent** is underlined like the other actions.
4. **See changes** keeps the summary's order, so the scene comes first. A field that only repeats the name over it is left out, in `undo/describe.ts`, so History and Versions do the same.
5. **"Scene 6" beside a page called 4.2** is unchanged on purpose. The agent's tools list and count scenes in telling order, and `toldScope` in `talk/scope.ts` uses that same number for the model. What is sent is the literal request, so the writer reads it there. Changing it means giving the tools the writer's numbers too, which is an item of its own. One of the two notes at the foot is gone.
6. **The word Co-author** stays on its button until the page is under 720 px wide, where the other controls fold away too.
7. **With no model and no conversation** the head has only its name and Close.
8. Left as it is, as asked: the scene's bottom bar.
9. **A short window's message box** is 14 px lower with its targets still 44 px, and "Raised by …" stands under the title.
10. Nothing to change: what it is doing already ends in "…" and not in three full stops. The interface face draws the two alike.

### The code review

The first round approved it on two conditions. Both held, and both are fixed in `4cf73a2b`. Each has a test that fails without its fix.

- **Ctrl+J with no message box** (finding 1). What stands in the box's place now takes the focus: Set up a model, or the conversation or list that can only be read. The key then closes the co-author from there, and no focus is left waiting for a later box.
- **An edit nobody could reach** (finding 2). The guard on leaving and the list each had their own idea of what is unsent. Both now ask `unfinishedTalk` in `app/src/app/talk.ts`, and the list shows all of it first, under Unfinished (it was Not sent yet). Three more ways to be held with nothing to find are fixed with it:
  - words typed before the model was removed or turned off had no box. The box stays until they are sent, cleared or discarded.
  - a message in a conversation another device closed was in the fold of closed ones. It is under Unfinished, and the conversation says so beside Reopen.
  - a refused name, or a message left in one conversation among many, had no mark in the list.
- **A turn that stops twice for the same reason** (finding 3, deferred) was one argument to fix, so it is fixed too.

Undo and going back in time never remove a conversation, so nothing is stranded that way. White space alone no longer holds the writer. The new pictures are `co-author-unfinished.png` and `co-author-model-off.png` at each size in `~/f31n-shots/fix1`. No design reviewer has seen those two states.

### Where to look

- `app/src/app/co-author.ts` decides what a message is about, `co-author-view.tsx` and `co-author.css` are the sidebar, `run-change.tsx` lists what a turn changed, and `app/src/agent/doing.ts` words what it is doing.
- The tests are `co-author.app.test.tsx`, `run-change.app.test.tsx` (criterion 7: one Undo after the writer changed some of it) and `doing.test.ts` (all six tools and a script).
- `bun run check:co-author <folder>` is new: the long conversation, typing beside a working co-author, the keyboard and the screen reader, in Chrome.

### The two times

Headless Chrome over the built app on the shared machine, with a stub model.

| A conversation of 500 messages | Opens in | A key shows, co-author idle | A key shows, co-author working |
| --- | --- | --- | --- |
| The last 30 turns run by the app, the rest copied in | 91 ms | 7 ms (95% within 11, worst 43) | 17 ms (95% within 26, worst 37) |
| All 250 turns run by the app (`--whole`), before the design changes | 298 ms | 6 ms (95% within 10) | 13 ms (95% within 68, worst 71) |

### What a reviewer should know

- **All the old pages went.** `/talk`, `/topic/…`, `/topics` and `/inbox` stay as addresses that open the sidebar over the page last open, and saved tabs do the same.
- **What a conversation is about.** Following is kept in this browser only. A conversation begun while following is stored as one about the world, and each message carries `about`, settled once when the writer presses Send. A pinned one is stored about its subject. Home, folders and Trash mean the world.
- **The Scratchpad** (finding 1 of `4-ldfg.md`) is named in the box like any page, so the next message sends its text, and × takes it off. Its subtitle says so. The mock's words, "only when you attach it", would not have been true.
- **The Fold on its side and with its keyboard open** (finding 2) are in the default pictures.
- **What was sent** shows IDs, because it is the literal request. It is the one place that does.
- At 2800 px and wider every size in the app is a step larger, and prose is 760 px wide.
- Known limits: renaming a conversation counts as its last change in the list, as its date already did. A passage's request slip still has the address in its top line.

### Bugs found on the way and fixed

- A message was refused while the page it was about was being typed in.
- A message about a passage could be sent with a blank quote (the finding deferred in `worldcrafter-9gxz/reviews/1-flzn.md`).
- A conversation could stop following its end by itself, which hid a failed turn's Try again in a short window.
- Beats out of the text's order could hang a wide window. This was on master too.
- Shift+Tab out of a long conversation walked every message.
- Margin notes and the request slip ran to 1,300 px wide on a 4K window.

### Checks

All passed on 2026-12-25. After the code review's fixes: `bun run check` (5,988 tests), `bun run build`, `check:co-author`, `check:undo`, `check:sync`, and `bun run shots` for the co-author's 22 pictures at all five sizes. Only the script that takes the pictures changed after that check, and it was linted and type-checked again.

Before those fixes, and not run again because they touch none of it: the other pictures of `bun run shots` (388 in all then), `check:script`, `check:history`, `check:versions`, `check:regenerate`, `check:settings`, `check:first-prose`, `check:story-trees`, and `scripts/sync-builds-trial.ts` against a build of master from before this item landed.

An earlier `check:story-trees` failed on one slow unfold (154 ms) while the machine was busy. It has passed both times it ran by itself.

### Responses

- 1-kqzx.1: fixed in 4cf73a2b56ee866fee60caf061ccfa1874d45f5e
- 1-kqzx.2: fixed in 4cf73a2b56ee866fee60caf061ccfa1874d45f5e

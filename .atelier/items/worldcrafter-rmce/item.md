---
schema: atelier.item
schema_version: 3
id: worldcrafter-rmce
title: Wire Wikipedia-style per-page Talk backstage and quiet World Talk / attention queue
status: approved
mission: worldcrafter-ejbb
labels:
- ui
- talk
priority: high
blocked_by:
- worldcrafter-oo8z
- worldcrafter-of0g
- worldcrafter-v21q
implementers:
- thread:delegated-task:command%3Amcp%3Aeae8fa7f-1645-4a6b-9aee-0a7f334d7bc8%3Adelegate-task%3Add2eca7a-7d0c-4e9e-810f-97d33cc2b4eb
ready: null
trivial: null
caused_by: null
created_at: 2026-12-06T06:47:21.698663956Z
---

## Goal

Restore the Wikipedia Talk-page "backstage" mental model: give every Scene and Wiki Article a prominent **`Talk`** header action (showing open topic count) that opens or splits its Talk page right beside the page, offer **`Talk about selection`** when prose is selected, remove the ambient `"Nothing in the world inbox"` line from the sidebar footer (showing an attention indicator only when count > 0), and keep World Talk (*Village Pump*) and the cross-story open-topics index quietly accessible.

Owed to the Outcome: Talk feels like the backstage of any page rather than a peer folder, and zero-count inbox noise disappears. Detailed checklist to be refined by the mission lead once `worldcrafter-of0g` lands.

## Done when

- [x] Every Scene and Wiki Article header displays a clear `Talk` backstage action (with open topic count) that opens or split-opens its scoped Talk page beside the page; text selection offers `Talk about selection`.
- [x] World Talk, the open-topics index and the World inbox open as sheets in any pane, as `DESIGN.md` (Talk) specifies, and an empty one says so inside the sheet in one sentence.
- [x] `cd app && bun run check` passes.

## Lead notes

- The sidebar foot moved to `worldcrafter-vv7s` on 2026-12-06: the "World Talk" and "Open topics" rows, the attention count, and removing "Nothing in the world inbox". Do not change `app/src/app/rail.tsx` here; the two items run side by side.
- Do not push to origin and do not deploy. After `atelier merge`, leave `master` unpushed: skip the `git push origin master` that `AGENTS.md` describes. The mission's Authority withholds pushes until Sumeet gives a go-ahead.
- `worldcrafter-of0g` landed split panes with "Split right" but no "Open to the side". Build that as one command in `app/src/workspace/tabs.ts`, by the rule in `DESIGN.md` (Sheets, "Following references"): the pane to the right; from the rightmost pane, the pane to the left; with one pane, split first if two fit; otherwise the same pane. The `Talk` action uses it, and so do `⌘`/`Ctrl`-click and the "Open to the side" context-menu entry on a reference.
- The same document open in two panes is editable in one and read-only in the other (`worldcrafter-of0g`'s Report). A Talk page beside its scene is a different sheet, so this does not limit it.

## Scope

In: `app/src/app/anchored-talk.tsx`, `app/src/app/topics.tsx`, `app/src/app/pages.tsx`, `app/src/workspace/tabs.ts`, `app/src/app/styles.css`, and tests. Out: agent tool to raise a topic (`worldcrafter-8jrq`) and "Record as fact" proposals (`worldcrafter-gobh`).

## Report

Scenes and Wiki articles now have "Talk" or "Talk (N)" in their head row, which opens the subject's Talk page beside the page. Selected words in a scene offer "Talk about selection" where the inline Generate actions sit.

- **Open to the side** is one rule, `openToSide` in `app/src/workspace/tabs.ts` (with `paneBeside`), as `DESIGN.md` (Sheets, "Following references") says: the pane to the right; from the rightmost pane, the pane to the left; with one pane, a split when two fit; otherwise the same pane. A pane already holding the tab brings it forward. The shell provides it to sheets through `app/src/app/beside.tsx`, and fits pane widths after a split as "Split right" does. When the panes show merged (860px and below, or when they don't fit), it opens in the one strip.
- **Talk** (`TalkAction` in `app/src/app/anchored-talk.tsx`) shows in the pane's head row before Layers, for a document the bible has as a scene and for a World tab on an article (actor, object or entity). It counts open topics and never shows "(0)". A subject with no topics yet opens straight onto a new topic in its scope, as `DESIGN.md` says; a read-only tab still opens the Talk page. `⌘`/`Ctrl`-click opens it in the same pane. The old "Talk about this scene / this passage" line under the scene title is gone.
- **Talk about selection** (`TalkAboutSelection`) hangs below the selection's last block, in the inline actions' form, out of flow. It opens or brings forward the passage topic beside the scene, and shows nothing in a read-only tab.
- **Sheets.** World Talk (`/talk`), a subject's Talk page (`/talk?about=<ref>`) and the open-topics index (`/topics`) are new ledger sheets in `app/src/app/topics.tsx`, with tabs `WORLD_TALK_TAB`, `talkTab(subject)` and `OPEN_TOPICS_TAB` in `app/src/app/tab-routes.ts`. The Talk page heads with its subject as a reference ("Talk · Scene 2 The night the light failed"), lists open topics under a Label whose action is "New topic", then resolved and archived ones. The index groups open topics as World, Scenes, Passages, Articles, Records, links the World inbox from its head while anything waits there, and ends with "Resolved and archived". Each empty sheet, the inbox and the resolved-and-archived list included, now says so in one sentence. Talk sheets' crumb is "Talk", not "Topics".
- **Scope helpers** in `app/src/talk/scope.ts`: `TopicTarget` gains `world`, and `topicsOn`, `refTarget`, `targetText`, `parseTarget` and `targetScope` name a Talk page's subject. `openTopicsOn` is now `topicsOn` filtered to open topics.
- **`⌘`/`Ctrl`-click** on any link in a pane that names a tab opens it beside (`tabOfHref` in `app/src/app/shell.tsx`, one capture handler on the panes). Tab-strip links are left alone.

For `worldcrafter-vv7s`: the sidebar foot's "World Talk" row can link to `/talk` (`WORLD_TALK_TAB`) and "Open topics" to `/topics` (`OPEN_TOPICS_TAB`). `TopicsPanel` and `InboxFoot` stay in `topics.tsx` because `rail.tsx` still uses them; that item removes them when it replaces the rail.

Not built:
- The "Open to the side" **context menu** on a reference, from the lead notes. The app has no context menu anywhere yet, so it needs a menu component (keyboard, Escape, placement) that `DESIGN.md` doesn't specify; the tab context menu ("Move to the right pane") is missing for the same reason. `⌘`/`Ctrl`-click covers the action meanwhile. Worth one item for context menus.
- "Talk about selection" shows while a passage is selected, without waiting for the editor to have focus, so it can linger after focus leaves the prose while the selection stays.

Tests: `app/src/workspace/panes.test.ts` (the open-to-side rule), `app/src/app/tab-routes.test.ts` (routes), `app/src/talk/talk.test.ts` (`topicsOn`, targets), and `app/src/app/anchored-talk.app.test.tsx`: Talk (1) splitting beside a scene and bringing the page forward from the right pane, `⌘`-click in the same pane, Talk about selection beside, an article's first topic, `Ctrl`-click on a reference, the empty World Talk, index and resolved list, and the index's groups. `cd app && bun run check` passes (1931 tests). In one earlier full run, `generate.app.test.tsx`'s "the inline actions show once the caret rests…" timed out under load; it passed alone and in the next full run. It waits on a 600 ms timer, so it is timing-sensitive, not affected by this change.

### Responses

- 1-vjt6.1: fixed in b5ae93e08c0d2aa2aac46e501ba877f9ff76eec0

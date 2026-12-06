# Lead notes: `worldcrafter-ejbb`

## 2026-12-06: reshaped `worldcrafter-vv7s`, and split Settings out as `worldcrafter-ah3e`

`worldcrafter-vv7s` asked for the stacked sidebar, the Wiki tree's actions, a Settings page and the cold-start Home in one change, and waited on `worldcrafter-v21q`. Three things changed it:

- The Wiki tree and its actions landed in `worldcrafter-okua` (mission `worldcrafter-ux8o`), so `worldcrafter-vv7s` keeps that tree and no longer waits on `worldcrafter-v21q`.
- Settings depends on neither the sidebar nor the Wiki, so it is `worldcrafter-ah3e` and started at once. It carries Sumeet's Test connection note. `worldcrafter-vv7s` waits on it only for the `/settings` route its foot links to.
- The sidebar foot (World Talk, Open topics, the attention count, no "Nothing in the world inbox") moved from `worldcrafter-rmce` to `worldcrafter-vv7s`, so one item owns `rail.tsx` and the two can run side by side.

Import JSON in `worldcrafter-ah3e` fills only a world that holds nothing the writer made. Replacing a world with content cannot be undone, so that is `worldcrafter-58ir`, which waits on Sumeet.

## 2026-12-06: what `worldcrafter-fhxl` left out

The Layers popover has no "none in this scene" hint, because the button cannot yet see story-bible and Talk layers; that is `worldcrafter-z2a8`, outside the mission. Moving a tab between panes is `worldcrafter-5eu0`, also outside it.

## 2026-12-06: `worldcrafter-ah3e` reached the review cap; ruled to fix it by importing outside the live app

Round 3 asked for changes: a write retried after a storage reconnect slipped past the import's lock and saved over imported records. The finding is real and the third on one seam. The implementer's fix (`46b6d24`, the lock checked on every attempt) was already committed, but the lead read the seal and found it does not wait for a command that started before it, so a fourth finding was in plain sight.

Ruling: fix it, and not with another patch to the lock. `architecture.md` §4 now says an import runs alone, in an `?import` page that starts no services. `worldcrafter-ah3e` removes the seal from `app/src/workspace/connection.ts` and the import from the live Settings sheet, keeps the one-transaction emptiness rule in the storage adapters, and submits round 4. This also takes a lock out of the path every write goes through.

## 2026-12-06: `worldcrafter-rmce` landed without a context menu

The lead's note asked for an "Open to the side" entry in a reference's context menu. The app has no context menu anywhere and `DESIGN.md` describes none in detail, so the implementer left it out; `⌘`/`Ctrl`-click opens a reference beside. Accepted: the entry is now part of `worldcrafter-5eu0`, with the tab menu, outside the mission.

## 2026-12-06: `worldcrafter-vv7s` merged; its leftovers filed, and `worldcrafter-c3b8` told what to look at

`worldcrafter-vv7s` merged after two rounds. Round 2 left one finding it recommended deferring: two books with the same title share a fold. It is `worldcrafter-4uym`, outside the mission. Arrow-key movement through the trees, which `DESIGN.md` describes and no Done when line asked for, is `worldcrafter-xoxn`, also outside.

The implementer could not screenshot a fresh world, because headless Chrome has no IndexedDB on a `file://` page. `worldcrafter-c3b8` now says to serve the build over HTTP, to check Home's three states and the stacked sidebar in a real world, and to keep its screenshots in the item's folder so they last until Sumeet reads the Report.

## 2026-12-06: close verification found prose lost in a new article; `worldcrafter-tgoi` added, and the mission waits for it

A fresh GPT-6.1 Sol thread verified `master` at `6c0f69e` against every success criterion. Five lines verified. Two were qualified by one defect: typing continuously into a new article's empty prose loses characters while the first document is made (70 of 128 kept at 1280px, 135 of 199 at 1440px, the loss in the exported JSON too). The lead read the code and agrees with the verifier's candidate: `ArticleProse` drops the draft's editor when the bible shows a `documentId`, and nothing has the caret until the session loads and an effect focuses it.

The Article sheet was built in `worldcrafter-v21q`, in the closed mission `worldcrafter-ux8o`, whose close verification typed a short sentence and did not hit it. It is fixed here because this mission's third criterion says articles can be made in a real world, and its walkthrough claimed every surface works. `worldcrafter-tgoi` is in the mission at high priority, and the mission does not close until it merges. Its lead notes ask for no editor replacement at all, not a shorter gap.

The walkthrough's 21 screenshots predated its own layout fixes, so the verifier retook them at `6c0f69e` and the lead replaced them in `worldcrafter-c3b8`'s folder.

Two items were filed outside the mission from the walkthrough's Report: `worldcrafter-r5p9` (a writer cannot link a scene to an article by hand, so a hand-made world has no backlinks) and `worldcrafter-dy7w` (New scene leaves focus on the page). The walkthrough's remark that the AI segment's outline looks doubled is the double-ruled plate `DESIGN.md` specifies; nothing was filed.

## 2026-12-06: `worldcrafter-tgoi` merged; the lead checked it on `master` and closed the mission

`worldcrafter-tgoi` merged as `27d5355` after two rounds. The document's session now takes over the draft's own editor, so nothing is replaced while the writer types. On `master` the lead ran `bun run build`, `bun run check:first-prose` twice (288 of 288 characters kept at 1280px and 1440px, in the editor and in storage) and `bun run measure:layers` (0 px in three layouts). The reviewer filed `worldcrafter-m0mw` for an older stranded-draft case the change does not touch; it is outside the mission.


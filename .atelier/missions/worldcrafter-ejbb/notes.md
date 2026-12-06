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


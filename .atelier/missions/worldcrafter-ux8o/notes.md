# Lead notes: `worldcrafter-ux8o`

## 2026-12-06: `worldcrafter-xwae` reached the review cap; ruled to fix it at the cause

Round 3 asked for changes (`3-atqa.2`: an older scene-name write silently replaces a newer saved title). The finding is real, and it is the third of its kind: rounds 1 to 3 each found a different way for a scene's name in the bible and its document's title to disagree.

Ruling: fix it, and not by patching the synchronizer again. The cause is that the name is stored twice. `architecture.md` §5 now says a linked record owns its name and the document's stored title is not synced. `worldcrafter-xwae` removes `app/src/app/scene-names.ts`, renames a linked scene with `updateScene` from the title field, resolves displayed names from the record, and submits round 4. The implementer's proposed point fix (remember the synchronizer's own writes, compare before clearing a pending name) was not taken, because it leaves the two copies and the next race in place.

The same rule covers Wiki articles in `worldcrafter-v21q`, where an entity's `name` and its article's document would otherwise repeat the problem.

## 2026-12-06: `worldcrafter-xwae` round 4; ruled to fix, and withdrew the name copy on removal

Round 4 asked for changes with three new findings, all real.

- `4-ya3w.2` (unlinking a scene can overwrite saved prose): caused by the lead's own clause in `architecture.md` §5, which asked for the scene's name to be copied onto the document on removal. Ruling: take the copy out of `worldcrafter-xwae`. A story command writes no document. The draft left by a removed scene keeps its last stored title until `worldcrafter-mxoa`, which sets a title without writing content and waits on `worldcrafter-htym` so the two do not both change the storage contract at once. The mission's Outcome does not need the draft's name.
- `4-ya3w.3` (a finished rename erases typing in the title field) and `4-ya3w.4` (renaming back to the current name is dropped while a rename is queued): ruling: fix both in `worldcrafter-xwae`, as §5 now states.

The round-4 Report also said `bun run check` passed when Biome's import ordering failed. The implementer corrected that; round 5's Report quotes the check's last lines.

## 2026-12-06: `worldcrafter-htym` reached the review cap; ruled to merge past `3-wpul.1`

Round 3 confirmed findings 2 and 3 fixed and kept finding 1 (critical): a device that receives another device's migration before it migrates keeps a legacy entry's record and its own same-named actor as two records.

Ruling: merge without it. The finding is real, but it needs two devices to exchange records, and the app does not sync yet (`worldcrafter-zvj0`). See decision 7 in `decisions.md` for the reasoning. The implementer's proposed fix (a one-time per-device merge step with a local done mark) was not taken: it adds a second heuristic with its own ordering hole, for a path no user can reach.

What changed with the ruling: the item's Done when line on migration now says what is delivered (one record per entry on a device; cross-device ordering is `worldcrafter-zvj0`), `worldcrafter-zvj0` carries a Done when line for it, and the deferred finding `3-wpul.4` (a World link to a folded record opens "Removed record") is a lead note on `worldcrafter-v21q`.

## 2026-12-06: the `xwae`/`of0g` conflict resolution was reviewed on its own; two defects filed as `worldcrafter-6xqh`

`worldcrafter-xwae` merged master in after `worldcrafter-of0g` landed and resolved conflicts in `pages.tsx`, `shell.tsx` and `measure-layers.ts` that no reviewer had seen. The lead had GPT-6.1 Sol review that resolution alone. It found nothing in `shell.tsx` or the measurement script, and two defects in `pages.tsx`: a title draft lost when the editor moves between panes, and the read-only copy showing a stale title. Both are `worldcrafter-6xqh`, which blocks `worldcrafter-v21q` because the Wiki article's title field reuses the same state.

## 2026-12-06: split `worldcrafter-v21q`, and refined `worldcrafter-9tvf`

`worldcrafter-xwae` and `worldcrafter-htym` each took three to five review rounds on a large diff. `worldcrafter-v21q` asked for the World rail's folder tree with all its actions and for the Article sheet with prose, Infobox and backlinks in one change. The lead split it: `worldcrafter-okua` is the tree in the rail, `worldcrafter-v21q` keeps the Article sheet. Neither waits on the other. `worldcrafter-vv7s` and `worldcrafter-q2z9` now also wait on `worldcrafter-okua`.

`worldcrafter-9tvf` was refined against what `worldcrafter-htym` landed: the pure commands exist, so it wraps them as tools, adds the backlinks query and one default-folder rule that `worldcrafter-okua` reuses. Agent tools link a document but create none; that is `worldcrafter-h0zg`.

## 2026-12-06: checkpoint by a fresh GPT-6.1 Sol thread: on track

Run after eight merged items, with `worldcrafter-xwae` at five rounds and `worldcrafter-htym` merged past a finding. Assessed `master` at `41d64ff`. It reproduced `3-wpul.1` on both adapters, confirmed nothing in the app calls `syncWorld`, and judged merging past it sound: do not reopen `worldcrafter-htym`, keep the case binding on `worldcrafter-zvj0`. Its own fixtures loaded world files of versions 1 to 3 and IndexedDB databases of versions 1 to 5 without loss. It recommended no change to the plan.

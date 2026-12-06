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

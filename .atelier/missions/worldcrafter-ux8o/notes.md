# Lead notes: `worldcrafter-ux8o`

## 2026-12-06: `worldcrafter-xwae` reached the review cap; ruled to fix it at the cause

Round 3 asked for changes (`3-atqa.2`: an older scene-name write silently replaces a newer saved title). The finding is real, and it is the third of its kind: rounds 1 to 3 each found a different way for a scene's name in the bible and its document's title to disagree.

Ruling: fix it, and not by patching the synchronizer again. The cause is that the name is stored twice. `architecture.md` §5 now says a linked record owns its name and the document's stored title is not synced. `worldcrafter-xwae` removes `app/src/app/scene-names.ts`, renames a linked scene with `updateScene` from the title field, resolves displayed names from the record, and submits round 4. The implementer's proposed point fix (remember the synchronizer's own writes, compare before clearing a pending name) was not taken, because it leaves the two copies and the next race in place.

The same rule covers Wiki articles in `worldcrafter-v21q`, where an entity's `name` and its article's document would otherwise repeat the problem.

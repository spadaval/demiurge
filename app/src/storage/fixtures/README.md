# Pre-change Lighthouse inputs

These synthetic inputs were captured by the `worldcrafter-o2wm` baseline trial
before changing world startup or Story formats. The trial ran against the app
at `936ca4a`, whose check passed 2,175 tests in 113 files.

- `lighthouse-v3.json` is the original trial artifact, copied byte for byte. It
  contains the Lighthouse bible and its three prose documents, the planned scene
  `quiet` after `arrival`, a legacy outline with an empty chapter, and a legacy
  timeline.
- `lighthouse-v1.json` and `lighthouse-v2.json` are fixed compatibility variants
  of that captured JSON. Only the outer version and the collections added in
  later file versions differ. They were made by removing those empty arrays
  from the captured file, without calling the app serializer.
- `../../story/fixtures/lighthouse.story.json` and
  `lighthouse.documents.json` remain the original story-format fixture inputs.

`compatibility.test.ts` pins the artifacts' SHA-256 checksums and reads
rather than regenerates them. Keep these files unchanged when evolving the
serializer. Test new formats with additional fixtures.

# A world with versions, from the build before the change log

`world-v10.json` is every store of an IndexedDB world as the build at
`2d6935f1` (`DB_VERSION` 10) left it. It was made for `worldcrafter-psh6` by
running that commit's own storage, story commands and Versions code on the
Lighthouse world, not by the code that now upgrades it. Values that are bytes
are kept as `{ "base64": … }`.

It has three versions: Main (open, with one edit since its last checkpoint),
"She stays" (edited, and proposed) and "Untouched" (never opened). Main has a
request, an agent session, a talk topic, a tree node and a pending AI segment;
"She stays" has a request and a session that only its checkpoint in Git holds.
`history-upgrade.test.ts` loads it. Keep it unchanged.

# A world with a change log, from the build before sync

`world-v11.json` is every store of the world above after the build at
`3c653cbf` (`DB_VERSION` 11) opened it and wrote in it. It was made for
`worldcrafter-jy7w` by running that commit's own storage and Versions code on
`world-v10.json`, not by the code that now upgrades it. In Main it has typing, a
story record made and deleted, an annotation an agent run made and changed, and
that run's session; "She stays" was opened and edited in between.
`history-upgrade.test.ts` loads it. Keep it unchanged.

# A world with several recorded versions, from the build before Versions left Git

`world-v12.json` is every store of the world above after the build at
`56d32263` (`DB_VERSION` 12) opened it and wrote in it. It was made for
`worldcrafter-0e3x` by running that commit's own storage, story commands and
Versions code on `world-v11.json`, not by the code that now upgrades it. It is
open on "She stays", which is proposed and has an edit since its last
checkpoint. The log has also met Main and "The lamp goes out", which is
archived. It never met "Untouched", which only Git holds.
`versions-upgrade.test.ts` loads it. Keep it unchanged.

# A world whose AI text was regenerated, from the build before the change log

`world-v10-regenerated.json` is every store of `world-v10.json` after the build
at `2d6935f1` (`DB_VERSION` 10) opened it and generated, regenerated and accepted
in it. It was made for `worldcrafter-mnhn` by running that commit's own
generation and Versions code. It holds what that build stored of text a
regeneration replaced: `replaces.content`, and `ai_provenance_archived` records,
one of them for a segment no request was recorded for. The replaced texts say
FIRSTTEXT, SECONDTEXT and THIRDTEXT, so a test can look for them.
`old-git-data.test.ts` and `old-history.test.ts` load it. Keep it unchanged.

# The same world, from the build before the old data was removed

`world-v13.json` is every store of the world above after the build at `56d32263`
(`DB_VERSION` 12) and then the one at `500cb7da` (`DB_VERSION` 13) opened it and
wrote in it, each with its own code. The first switched versions and renamed a
document. The second regenerated a passage, which kept its earlier text as an
alternative that says KEPTONE, named a moment, started and opened the version
"Second try", and archived "She stays" with a note. Git's data, the document
snapshots and the replaced text are all still in it. The same two tests load it.
Keep it unchanged.

# A world that syncs, from the build before deleted records kept their contents

`world-v14.json` is every store of the world above after the build at `2822b83a`
(`DB_VERSION` 14) opened it, turned sync on and wrote one story record it hadn't
sent. It was made for `worldcrafter-zgie` by running that commit's own storage.
It has 81 agreed records and one row in `syncOutlived`, the store that version
15 drops. `sync-upgrade.test.ts` loads it. Keep it unchanged.

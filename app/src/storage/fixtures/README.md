# Pre-change Lighthouse inputs

These synthetic inputs were captured by the `worldcrafter-o2wm` baseline trial
before changing world startup or Story formats. The trial ran against the app
at `936ca4a`, whose check passed 2,175 tests in 113 files.

- `lighthouse-v3.json` and `lighthouse.bundle` are the original trial artifacts,
  copied byte for byte. They contain the Lighthouse bible and its three prose
  documents, the planned scene `quiet` after `arrival`, a legacy outline with
  an empty chapter, and a legacy timeline. The bundle contains the same world
  as a Git checkpoint.
- `lighthouse-v1.json` and `lighthouse-v2.json` are fixed compatibility variants
  of that captured JSON. Only the outer version and the collections added in
  later file versions differ. They were made by removing those empty arrays
  from the captured file, without calling the app serializer.
- `../../story/fixtures/lighthouse.story.json` and
  `lighthouse.documents.json` remain the original story-format fixture inputs.

`compatibility.test.ts` pins the four artifacts' SHA-256 checksums and reads
rather than regenerates them. Keep these files unchanged when evolving the
serializer. Test new formats with additional fixtures.

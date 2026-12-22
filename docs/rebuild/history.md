# World versions

To try a new ending that changes a character's motives, fork the whole World. To compare two ways of writing one paragraph, use **Outline & versions** in the editor. The readings of that paragraph travel with the World.

## Working and recovering

1. Open **Versions** in the sidebar’s workspace controls, beside Settings. The check mark identifies the version you are writing in. Selecting another version lets you inspect it while your current work stays open.
2. Choose **New version** for a copy of the current checkpoint, or **New version** beside an older one. Choose **Switch version** and confirm to reopen the workspace there. Finish generation and save pending edits first. A reload closes unsaved form fields.
3. Use **Propose to Main** and describe why the change works. The proposal follows later checkpoints on that version. Switch to Main, select the proposal and choose **Compare with current**. Expand a changed record to inspect both versions.
4. **Adopt proposal** takes the whole version. Demiurge checks that Main still matches the starting point, except for automatic recovery snapshots. It retains both histories as parents. If both sides changed, compare and carry ideas across by hand. No text merge runs.

**Restore** beside a checkpoint copies its contents into a new checkpoint. **Activity → Restore** returns the entire version list, current version and proposal states to an earlier point. This can hide versions created since that point. Later activity remains available, so another restore can bring them back. Archiving a version keeps its contents.

A writer tab checks for saved changes every minute while visible, outside Versions and idle from generation. Opening Versions also checkpoints saved changes. **Name checkpoint** records a milestone even if the text is unchanged. Ordinary editor autosave continues between checkpoints. The demo uses temporary storage and has no World versions. Opening Versions requires the browser's exclusive writer lock.

## Backups and external editing

Browser storage can be cleared or evicted. Download a copy to another location. **Settings → Export as JSON** saves the current World. **Versions → Export Git bundle** includes all current versions, including archived work, and all history reachable from them. An earlier version might contain material you have since removed. Bundles include prompts, discussions and recovery snapshots. They omit provider settings, API key configuration, open tabs and the local Activity log. Anything typed into a document or prompt is part of the work.

**Import versions** adds every incoming branch as a new version, including the incoming Main. The existing Main stays in place. Select an imported version and switch to it to resume work. Imports accept complete Git v2 bundles with SHA-1 objects. The browser limits input to 128 MiB, 250,000 packed objects and 1,000 branches. Pack processing and validation run locally in memory. Only use trusted bundles. A Git checksum detects corruption and cannot verify who sent you the file.

An external editor or coding agent can work from a bundle exported while on Main. With the download saved as `world.bundle`, run

```sh
git clone world.bundle manuscript
cd manuscript
git switch -c alternate-ending
git log --oneline --all
```

Edit a prose leaf in an existing file under `documents/`. Keep record IDs, block IDs, references and file paths intact. Inspect the changes and send back a complete branch.

```sh
git diff
git add documents
git commit -m "Let the witness return"
git bundle create --version=2 ../ending.bundle alternate-ending
```

Use **Import versions** on `ending.bundle`. Demiurge looks for the nearest shared commit in Main’s history when a native Git branch has no draft metadata. Recovery snapshots and checkpoints with unchanged content still allow adoption. If Main has changed since that commit, you can compare both versions and carry over ideas by hand. Every reachable commit must be a valid World. Keep notes, scripts and unrelated files outside this repository. There is no watched directory, remote push or automatic sync.

## Storage and concurrency

[Jujutsu's concurrency design](https://docs.jj-vcs.dev/latest/technical/concurrency/) records changes to the repository view separately from the commits themselves. Its [backend glossary](https://docs.jj-vcs.dev/latest/glossary/#backend) identifies Git as the production-ready built-in commit backend. A native content store could share records across versions too. Git objects let ordinary Git and external tools read the same history without reconstructing parentage and file identities on export.

Demiurge stores the working records, immutable Git objects and an independent operation journal in the same IndexedDB database. Schema version 6 adds two stores. The first checkpoint captures existing records on Main. Each Git tree contains a `world.json` format marker and one directory per populated collection. Each record has a stable filename derived from its key. Forking creates a version pointer. Checkpointing scans the current records and reuses unchanged blobs. There is no Git executable, working directory or Jujutsu process in the web app.

Each operation records the resulting draft catalog and the previous operation ID. The browser checks both the operation ID and a token changed by every ordinary write in the transaction that publishes the result. A checkout runs at startup under the writer lock, before editors or agents start. A stale request fails without replacing work. This is single-writer concurrency. It does not reconcile two independent operation logs.

The bundle exposes `refs/heads/main` and `refs/heads/drafts/<id>`. A separate `refs/demiurge/catalog` blob carries draft labels and proposal notes. Ordinary clones only need the branches. Activity can retain objects no longer reachable from the current drafts. There is no automatic pruning yet. Large histories increase storage and export costs.

Story v1 checkpoints and bundles remain readable after the book/chapter migration. Validation and reads never persist migration. A restored working copy writes the v2 marker, membership and container records together on writer preparation or its first successful edit. Container migration alone keeps JSON and checkpoint manifests at v3. See [Durable books and chapters](manuscript-containers.md).

JSON backups and new Git checkpoints use v4 when a Scratchpad owner or its marked document is present. Any Trash marker requires v5, including in a world with a Scratchpad. Earlier apps could otherwise open removed prose through an ordinary document link. The marker, its owner and the full prose travel together. After the last restore the next backup can use v3 or v4 again. A bundle may mix v3, v4 and v5 checkpoints. Each checkout validates records against its own manifest. Existing objects stay unchanged.

A world with story trees needs v7, whatever else it holds. Without them, backups and checkpoints leave the collection out and keep the bytes they had before. See [Story trees](story-trees.md).

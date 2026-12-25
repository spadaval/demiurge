---
schema: atelier.review
schema_version: 3
round: 1
commit: a2565cf9ec2c489b070b237c203fb7569925b557
reviewers:
- thread:delegated-task:command%3Amcp%3Aad4e53d0-27a6-4836-85eb-989c5a905f43%3Adelegate-task%3A884d48e6-7d90-4474-b1c3-2d422f69c6b1
model: null
verdict: changes
created_at: 2026-12-24T18:36:39.768Z
---

## Summary

One thing blocks: a synced device silently undoes an agent default that the writer saves from a talk page (finding 1). The rest of the design holds up.

Checked by reading `shared-settings.ts`, `providers.ts`, `defaults.ts`, `model-settings.ts`, `app/sync.ts`, `sync-switch.ts`, `sync/client.ts`, and how combining, undo, history, versions, export and the scripts treat the record. Also ran, one after another at a2565cf9:

- `bun run check`: 5,696 tests pass, 0 fail.
- `bun run build`: passes.
- `bun run check:sync`: passes, including the laptop's key and models arriving on the phone.
- Three throwaway tests in the harness of `app/sync.test.ts`. A record of `{}`, `null`, `[]`, no roles, or a wrong type left the working setup on both devices. A change made while a sync ran was kept and reached the other device. The third is finding 1, and it failed.

- **Loops:** none found. Taking a record over doesn't mark the settings as changed, so it is never written back.
- **A writer who doesn't sync:** nothing is written to the world's records or sent.
- **Undo, restoring and versions:** none of them touch the settings, and a change made on another version waits for Main.
- **Keys:** the record is left out of files, the History list, conflicts and script output. The Worker is unchanged.

Not checked: the live site, real devices, or `trial-sweep.ts`, since `combine/` didn't change.

## Finding 1: A default saved from a talk page is undone by the next sync

Recommendation: fix now

**Blocks (writing overwritten without being shown).** In a talk page's "Next turn" slip, a writer can edit the system prompt, model or sampler and choose "Profile default". Sending saves it through `defaults.save` at `app/src/agent/next-turn.ts:91`. Unlike Settings (`app/src/app/model-settings.tsx:599`), that path never calls `providers.save`, so nothing marks the settings as changed.

`put` then returns early (`app/src/generate/shared-settings.ts:68`), and `take` sees that the device differs from the record and writes the record's older defaults over the new ones (`shared-settings.ts:105`). The new default never reaches another device and is gone from this one, with no message. Only the session it was sent in keeps it.

Reproduced in a synced world: saved "WRITTEN IN SLIP" with the call `next-turn.ts` makes, then ran `sync.now()` on the same device. The default was the built-in prompt again.

The cause is that marking is left to each caller of the defaults store. Marking inside the save that the app's defaults store does would cover both callers, and it should also start a sync as a change in Settings does. One test through this path is enough.

## Finding 2: The API key field still says the key stays in this browser

Recommendation: defer

Doesn't block. `app/src/app/provider-fields.tsx:260` says "Kept in this browser and sent only to this server. Never in backups." In a synced world the key is now also stored in the account, as the sentence shown before turning sync on says. It is a one-line change of words, worth making along with finding 1.

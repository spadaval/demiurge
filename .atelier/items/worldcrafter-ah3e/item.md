---
schema: atelier.item
schema_version: 3
id: worldcrafter-ah3e
title: 'Build the Settings sheet at /settings: Models with Test connection, prompt defaults, and World file export and import'
status: in_review
mission: worldcrafter-ejbb
labels:
- ui
- settings
priority: high
blocked_by: []
implementers:
- thread:delegated-task:command%3Amcp%3A0db7f277-e584-4f4a-9094-53394c35a721%3Adelegate-task%3A9d99bcb4-07f5-45fe-a072-67b058b09534
ready: null
trivial: null
caused_by: null
created_at: 2026-12-06T18:50:04.811940566Z
---

## Goal

Split from `worldcrafter-vv7s` by the lead on 2026-12-06: Settings does not depend on the sidebar or the Wiki, so it can be built and reviewed on its own. Give the app one named home for what configures it, at `/settings`, as `DESIGN.md` (Settings) specifies: the model setup that sits behind the rail footer's link today, a way to test the connection, the prompt defaults, and the world file's export and import, which have no UI at all yet.

Owed to the Outcome: a dedicated Settings page housing Models, Prompt defaults, and World JSON export/import.

## Done when

- [x] `/settings` opens a Settings sheet (one tab, any pane) with the head and sections `DESIGN.md` specifies, in order: **Models & Samplers**, **Agent & Prompt Defaults**, **World File**. `/model` redirects to `/settings` at Models, and existing links and tests that use `/model` still work.
- [x] **Models & Samplers** holds the profile's endpoint, key, model and sampler fields that `app/src/app/model-settings.tsx` has today, with nothing lost: two open Settings sheets still do not undo each other's saves.
- [x] **Test connection** (Sumeet's planner note, 2026-12-06) checks the profile as the form shows it. It sends through the same path generation uses (direct or the Worker proxy), so it fails where generation would, and it says in plain words which of these it hit: a mistyped or unreachable URL or a CORS or network error; an auth failure; a missing or unloaded model; or success. Tests cover each outcome against a fake server.
- [x] **Agent & Prompt Defaults** edits the profile's default system prompt and agent limits (`app/src/agent/defaults.ts`), with the line that says every new session starts from them. The request slip's "This session" or "Profile default" choice is unchanged: Settings never replaces the slip's per-session edit.
- [x] **World File → Export as JSON** downloads the whole world with `exportWorld` and `serializeWorldFile`, in a file named for the world and the date. A test imports that file into an empty store and finds the same records.
- [x] **World File → Import JSON…** opens the import page (`?import`, mission architecture §4), which reads a world file into a world that holds nothing the writer made (nothing but the starter folders and their marker), in one atomic step, with no other service running, then loads the app on the imported world. In a world that has content it changes nothing and says why in one line, pointing at Export. A file that fails `parseWorldFile` shows its error and changes nothing. Import is unavailable in a read-only tab. Tests cover each case on both storage adapters.
- [x] `cd app && bun run check` passes.

## Lead notes

- Do not push to origin and do not deploy. After `atelier merge`, leave `master` unpushed: skip the `git push origin master` that `AGENTS.md` describes. The mission's Authority withholds pushes until Sumeet gives a go-ahead.
- Import does not replace a world that has content. `DESIGN.md` speaks of what an import replaces, but replacing the writer's only world cannot be undone, so that is Sumeet's decision: `worldcrafter-58ir`. `importWorld` today refuses any non-empty store, and since `worldcrafter-htym` every opened world holds its seeded starter folders, so the "holds nothing the writer made" rule is new work here: write it as one pure, tested predicate.
- No **Sync & Storage** section (plan review `1-ldep.4`): the app has no sync or storage UI, and the storage panel is `worldcrafter-ey04`, which waits on Sumeet. The head's index lists the three sections that exist.
- Sumeet ruled out two additions on 2026-12-06: no editor-width setting (pane splits handle width), and no token-probabilities UI (deferred until logprobs in views are designed).
- `DESIGN.md` describes several model profiles as ledger rows. The app has one profile; build for that one and do not add profile management.
- Do not change `app/src/app/rail.tsx`. Its footer link to `/model` keeps working through the redirect, and `worldcrafter-vv7s` rebuilds the sidebar foot with a "Settings" row.

## Scope

In: `app/src/app/model-settings.tsx` or a new `settings.tsx`, `app/src/app/router.tsx`, `app/src/app/tab-routes.ts`, `app/src/llm/` for the connection test, `app/src/storage/world-file.ts` for the import rule, `app/src/app/styles.css`, and tests. Out: the sidebar (`worldcrafter-vv7s`), sync and storage (`worldcrafter-ey04`, `worldcrafter-zvj0`), replacing a world on import (`worldcrafter-58ir`).

## Report

The app now has a Settings sheet at `/settings` (`app/src/app/settings.tsx`), titled "Settings", with an index of its three sections and the sections in order: Models & Samplers, Agent & Prompt Defaults, World File. `/model` redirects to `/settings?section=models`, and Generate next with no model now opens that address directly. `cd app && bun run check` passes: 1954 tests, 0 failures, no type or lint errors.

What each section does, and where it is tested:

- **Models & Samplers** is the existing model form (`model-settings.tsx`, now `ModelSettings`), unchanged in fields and still saving only the fields edited here. The two-pane test in `panes.app.test.tsx` still covers "two sheets don't undo each other". I changed one line there: it now counts `.settings-sheet` instead of `form.settings`, because each sheet now has two forms.
- **Test connection** (`app/src/llm/connection.ts`) builds one short chat request from the form as shown, unsaved edits included, and sends it with `send`, the same function and `fetch` generation uses, so a proxied profile goes through the Worker. It sorts the result into unreachable (network, CORS, a 404/405 path, a non-OpenAI body, or the Worker refusing or failing to reach the upstream), auth (401/403), model (a 4xx naming the model, or a 503 "Loading model"), other, or success, and says each in plain words. `connection.test.ts` covers every case against a real `Bun.serve` fake server, and the proxied cases through the in-process Worker. `settings.app.test.tsx` covers success, a typed wrong key and a mistyped URL in the UI.
- **Agent & Prompt Defaults** edits the story agent's ("plan" role) default system prompt and a new step limit, with the line "Every new session with <model> starts from this." The step limit (`maxSteps`, 1–100) is new in `agent/defaults.ts`. New talk sessions pick it up through the existing defaults spread in `talk/talk.ts`, and `talk.test.ts` checks that. The prose role has no UI that starts sessions, so it isn't shown. The slip's "This session" / "Profile default" choice is untouched.
- **World File**: Export downloads `exportWorld` output as `<world-name>-YYYY-MM-DD.json`, or `demiurge-world-…` for the unnamed real world. Import JSON… leaves the live app for the import page, `?import` (`app/src/app/import-mode.tsx`). `main.tsx` handles it before it creates any service, as it does `?demo`. The page takes the writer lock, opens storage, and shows only a file picker and the result. It reads the file into a world that holds only its starter records, then loads the app normally on the imported world. In a world with content it changes nothing and says so, pointing at Export. An invalid file shows the parse error and changes nothing. A tab that isn't the writer opens no storage and says another tab has the world open. Each refusal offers "Back to Demiurge". In a read-only tab, and in the in-memory demo, Settings' Import button is disabled and says why. `import-mode.test.tsx` covers success, a world with content, a bad file and a non-writer tab on memory and IndexedDB. It also wraps the adapter to record every call, and the only call a successful import makes is the one `restore`, so no workspace, bible, story queue or agent ran. `world-file.test.ts` covers the import rule and export on both adapters, and `settings.app.test.tsx` the UI.

Decisions a reviewer should check:

1. **The storage contract grew.** A new world isn't empty, since it holds 7 starter folders plus the `story`, `sceneOrder`, `timeline` and `wikiSeeded` records. `StorageAdapter.restore` now fills only an empty store, and checks that in the same transaction as it writes. With `replaceableStory`, story records the predicate accepts don't count, and the ones the file lacks are deleted in that transaction with tombstones, so sync doesn't bring them back. A store with anything else refuses with `store_not_empty` and is left as it was. So two imports at once, or a write that lands first, make the later import refuse (round 1 finding 1). This touches `storage/types.ts`, `memory.ts`, `indexeddb.ts`, `workspace/connection.ts`, `connected-storage.ts` and `app/bible.ts`, which are outside the Scope list. Contract tests cover it on both adapters.

   `connection.ts` differs from master only in `run`'s error type, which is now generic (`E | StorageError`), as is the connected storage's `write`. That is still needed: the connected storage implements `StorageAdapter`, and its `restore` must pass `restore`'s `store_not_empty` refusal through `run`. With master's type, that refusal can't be returned. `run` still retries only on a `failure`, as before.
2. **The rule is a predicate passed in.** `importWorld` takes `replaceableStory`, so `storage/` still imports nothing from `story/`. The predicate is `holdsOnlyStarterRecords` in `story/wiki.ts`: every stored story record must equal one a freshly seeded empty story would write. A subset passes (deleted starter folders); a renamed folder, a premise or any other record fails. It is unit-tested in `wiki.test.ts`. `canonical` in `story/store.ts` is now exported for it.
3. **Import runs alone, on its own page** (lead's ruling after round 3, architecture §4). Rounds 1 to 3 each found another live-app writer that could save over an import: a check apart from its write, a story command that had read the empty world, and a retry after a reconnect. The seal on the storage connection I had added is gone. The import now runs on the `?import` page, where no other writer exists, and its emptiness check and write stay one transaction in the adapters. Export stays in the live Settings sheet. It saves every open document first and refuses with `unsaved_documents` if one still has unsaved changes (round 1 finding 2, confirmed fixed in round 2). `main.tsx`'s `?import` branch itself has no test: `main.tsx` runs on load and isn't importable in tests. The page it calls is tested.
4. **Saving uses a Save button.** `DESIGN.md` says Settings saves per field on blur. I kept the Models form's Save button, because the profile is checked as a whole (the URL and route rules span fields) and the existing tests drive Save. The defaults form matches it.
5. **Not checked in a browser.** The layout has only been seen in tests. The CSS is new: `.settings-head`, `.settings-index*`, `.settings-section*`.

Not built, as the lead notes say: Sync & Storage, profile management, replacing a world with content (`worldcrafter-58ir`), and any `rail.tsx` change. `DESIGN.md` still describes four sections and ledger rows of profiles, which is the target, so I left it alone.

### Responses

- 1-ui9u.1: fixed in 267f3d341533be63a2e34061963a7b89052fc3f5
- 1-ui9u.2: fixed in 267f3d341533be63a2e34061963a7b89052fc3f5
- 2-1uyf.1: fixed in 153dda7bf9c6e1018c48c776ba075843c1d07c3c
- 3-1bpy.1: fixed in 7c3310dc02d84a05961856072ab7f23a83ad4110
- 4-6wn8.1: fixed in 91d34fc54d16281b655667ea72e1eba0c53f2dd4

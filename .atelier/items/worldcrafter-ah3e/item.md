---
schema: atelier.item
schema_version: 3
id: worldcrafter-ah3e
title: 'Build the Settings sheet at /settings: Models with Test connection, prompt defaults, and World file export and import'
status: building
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

- [ ] `/settings` opens a Settings sheet (one tab, any pane) with the head and sections `DESIGN.md` specifies, in order: **Models & Samplers**, **Agent & Prompt Defaults**, **World File**. `/model` redirects to `/settings` at Models, and existing links and tests that use `/model` still work.
- [ ] **Models & Samplers** holds the profile's endpoint, key, model and sampler fields that `app/src/app/model-settings.tsx` has today, with nothing lost: two open Settings sheets still do not undo each other's saves.
- [ ] **Test connection** (Sumeet's planner note, 2026-12-06) checks the profile as the form shows it. It sends through the same path generation uses (direct or the Worker proxy), so it fails where generation would, and it says in plain words which of these it hit: a mistyped or unreachable URL or a CORS or network error; an auth failure; a missing or unloaded model; or success. Tests cover each outcome against a fake server.
- [ ] **Agent & Prompt Defaults** edits the profile's default system prompt and agent limits (`app/src/agent/defaults.ts`), with the line that says every new session starts from them. The request slip's "This session" or "Profile default" choice is unchanged: Settings never replaces the slip's per-session edit.
- [ ] **World File → Export as JSON** downloads the whole world with `exportWorld` and `serializeWorldFile`, in a file named for the world and the date. A test imports that file into an empty store and finds the same records.
- [ ] **World File → Import JSON…** reads a world file into a world that holds nothing the writer made (nothing but the starter folders and their marker), in one atomic step, then reloads the app on the imported world. In a world that has content it changes nothing and says why in one line, pointing at Export. A file that fails `parseWorldFile` shows its error and changes nothing. Import is unavailable in a read-only tab. Tests cover each case on both storage adapters.
- [ ] `cd app && bun run check` passes.

## Lead notes

- Do not push to origin and do not deploy. After `atelier merge`, leave `master` unpushed: skip the `git push origin master` that `AGENTS.md` describes. The mission's Authority withholds pushes until Sumeet gives a go-ahead.
- Import does not replace a world that has content. `DESIGN.md` speaks of what an import replaces, but replacing the writer's only world cannot be undone, so that is Sumeet's decision: `worldcrafter-58ir`. `importWorld` today refuses any non-empty store, and since `worldcrafter-htym` every opened world holds its seeded starter folders, so the "holds nothing the writer made" rule is new work here: write it as one pure, tested predicate.
- No **Sync & Storage** section (plan review `1-ldep.4`): the app has no sync or storage UI, and the storage panel is `worldcrafter-ey04`, which waits on Sumeet. The head's index lists the three sections that exist.
- Sumeet ruled out two additions on 2026-12-06: no editor-width setting (pane splits handle width), and no token-probabilities UI (deferred until logprobs in views are designed).
- `DESIGN.md` describes several model profiles as ledger rows. The app has one profile; build for that one and do not add profile management.
- Do not change `app/src/app/rail.tsx`. Its footer link to `/model` keeps working through the redirect, and `worldcrafter-vv7s` rebuilds the sidebar foot with a "Settings" row.

## Scope

In: `app/src/app/model-settings.tsx` or a new `settings.tsx`, `app/src/app/router.tsx`, `app/src/app/tab-routes.ts`, `app/src/llm/` for the connection test, `app/src/storage/world-file.ts` for the import rule, `app/src/app/styles.css`, and tests. Out: the sidebar (`worldcrafter-vv7s`), sync and storage (`worldcrafter-ey04`, `worldcrafter-zvj0`), replacing a world on import (`worldcrafter-58ir`).

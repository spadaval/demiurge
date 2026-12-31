# Agent Guidelines for Demiurge

## ⚠️ CRITICAL WARNING
**Don't start a dev server or any other watch command** (`vite`, `bun --watch`). It never exits, so you would wait on it indefinitely. The app has no dev script on purpose.

## Work Tracking

Work is tracked with Atelier, in `.atelier/`: missions in
`missions/<id>/mission.md`, items in `items/<id>/item.md` with their
reviews beside them. The project's policy is `atelier.ts` at the root.

- Run `atelier status` first; Claude Code and Codex run it at session start
  through `.claude/settings.json` and `.codex/hooks.json`. It says what you
  hold and the next command, and `atelier <command> --help` says what each
  does. `atelier guide` lists the guidance on how to decide, and `atelier
  guide role/<name>` prints your role's; read it before you start.
- Start a fresh agent for each handoff Atelier assigns to another thread.
- An item, in order: `atelier start <id>`, implement, tick every Done when
  line and write the `## Report`, `atelier submit`. A reviewer, in a thread
  that did not write the change, runs `atelier review <id>` and `atelier
  verdict`. Once approved, the implementer runs `atelier merge`, which
  marks the item done on `master`.
- Planning happens on `master` with `atelier new`, `set` and `ready`;
  `ready`, `drop`, `close` and `lead` make their own commit. A mission is
  read with `atelier show <mission>`.
- This repository's config names no forge, so nothing pushes for you.
  After `atelier merge`, or after planning on `master`, push it with
  `git push origin master`. The pre-push hook checks every commit the push
  brings to `master`: code arrives only through an Atelier merge. A rule
  can be passed on purpose with `ATELIER_SKIP="<reason>"` on the command;
  use it only when you mean to.
- `atelier setup` installs the Git hooks in a new clone.

## Naming
The product is Demiurge (decision `worldcrafter-cogw`), and `worldcrafter` stays in some places on purpose. Don't rename these as cleanup:
- Browser storage: the `worldcrafter-*` IndexedDB names and the `worldcrafter:*` localStorage and lock keys. Renaming them would strand existing data, and a lock under a new name wouldn't exclude tabs still running the old build.
- Atelier: the `worldcrafter-` issue IDs and past records.
- The Cloudflare Worker in `app/wrangler.jsonc`, until the domain is settled (`worldcrafter-v61k`).

## Commands
The application is `app/`, and its commands run from there with bun, after a `bun install` in `app/`. The repository root has no `package.json`.
- `bun run check` runs the type check (`tsc`), lint (Biome) and tests. Run it before you submit.
- `bun run check:fast` runs the same three side by side and prints only what failed. Name parts of test paths (`bun run check:fast rail wiki`) to run only those tests. `bun run types` is the type check alone, and quick after the first run.
- `bun test` runs the tests alone. `bun run format` formats, and `bun run lint` lints.
- `bun run build` type-checks and writes the static web app to `app/dist/` for any static server.
- `bun scripts/story.ts --help` runs the story CLI.
- `bun run check:story-trees`, `bun run check:first-prose`, `bun run check:settings`, `bun run check:arrows` (typing after Home or End and an arrow key), `bun run check:regenerate` (AI text in a scene and its versions), `bun run check:beats` (a scene's beats: writing around their headers, folding, moving, linking; `--measure` times a long scene), `bun run check:undo` (the line under an agent's turn, the marks on prose it wrote, and writing and undoing under an open editor), `bun run check:history` (a document's History, and how fast one with 5,000 changes opens) and `bun run check:versions` (Worldlines: seeing, naming and restoring moments, switching, and how fast a year of changes opens) try the built app in headless Chrome. Run `bun run build` first, and run the matching one after changing that page's layout or input handling.
- `bun run check:script` tries the co-author's scripts in the built app: that one can't reach the network, the app's storage or its page, that an endless one is stopped, and that what one did is one change with one Undo. It tries the same for the world's rules, tries the starter rules, and times ten rules on a book of 200 scenes. Run `bun run build` first, and run it after changing `app/src/agent/script*.ts`, `app/src/agent/rule*.ts` or `app/src/story/rule*.ts`.
- `bun run check:rules` tries World rules and Continuity in the built app, at 4K and on the Fold: adding a starter, its finding and where that leads, breaking and mending its code, removing it with Undo, and a reload. It also times typing in a rule while the rules run on a book of 200 scenes. Run `bun run build` first, and run it after changing `app/src/app/rule*` or `app/src/app/planning-continuity.tsx`. Give it a folder for screenshots.
- `bun run check:simulation` tries Simulate in the built app, at 4K and on the Fold, with a stub model: setting up, Stop, a run from What happens next, what each call was sent, Undo, Regenerate Director, a change upstream, a reload, and a scene that has to be placed first. Run `bun run build` first, and run it after changing `app/src/app/simulation*` or `app/src/agent/simulate.ts`. Give it a folder for screenshots.
- `bun run check:sync` tries sync between two browser profiles, over the built app and the Worker's code. It starts and stops the server itself. Run `bun run build` first, and give it a folder for screenshots.
- `bun scripts/sync-builds-trial.ts --base <commit> <folder>` tries this build and an older one (`405ec020` or `d2b622d0`) on one synced world, both ways, also while a turn is unfinished and with messages about several pages. It ends by writing what the other build can't read, and checks that it asks for a reload and loses nothing (`--boundary` runs only that, in half a minute). Run it after changing what discussions or sessions store or send, or adding a story record or field. The script says how to build the other commit.
- `bun scripts/sync-server.ts` checks and restores synced worlds from an export of the server's database, and `bun scripts/sync-live.ts` tries the live server's API. A new file in `app/migrations/` has to be applied to the database before `master` is pushed (`docs/rebuild/sync.md`, "Deploying").
- `bun run shots <folder>` takes a screenshot of every main page of the built app on the two screens it is made for, each in its own folder: a 4K window (3840 by 2160) and the Fold's inner display, with touch. The co-author's states are also taken with the Fold on its side and with its keyboard open. It fails if a page scrolls sideways or below the window, if something covers a control, if the co-author's message box is out of sight, or if opening the co-author loses the line being read. Run `bun run build` first. `--only home,scene` picks pages, `--size 390x844` takes one other window and `--touch` a finger there. Look at the pictures after changing how a page looks.
- `bun run check:co-author <folder>` tries the co-author beside a page in the built app: how fast a conversation of 500 messages opens, how fast the page takes keys while it works, all of it from the keyboard, and what a screen reader is told. Run `bun run build` first, and run it after changing `app/src/app/co-author*`. `--whole` runs all 250 turns instead of the last 30, in two minutes.
- `bun run measure:history` measures the change log's size and what it adds to a save, for the figures in `docs/rebuild/history.md`. Run it after changing the log's format or how it is written.
- `bun run measure:requests` measures what stored model requests and agent records would take on the sync server, for the figures in `docs/rebuild/sync.md`.
- `bun scripts/merge-trial.ts <rule|IndexedDB>` runs the test of merging two versions at length. Run it after changing `app/src/undo/merge.ts`, the bases in `app/src/storage/versions.ts` or `app/src/sync/combine/`.
- `bun scripts/combine-trial.ts` and `bun scripts/sync-trial.ts` run the three-device sync test at length: the rule for combining alone, and on real storage with failures. `bun scripts/trial-sweep.ts` runs either over a range of seeds and lists all that fail. Run it after changing `app/src/sync/combine/`, with `deletions`, `beats` and `rules` too, and with seeds and steps that `docs/rebuild/sync.md` ("Combining") explains.

The app is hosted on Cloudflare (`app/wrangler.jsonc`). The root `vercel.json` turns off Git deployments for a leftover Vercel project that is still connected to the GitHub repo: it built the old root app, and since that app was removed every push failed a Production deployment there.

## Architecture
- **Stack**: React 19 and TypeScript, built with Vite, routed with TanStack Router (`app/src/app/router.tsx`). Styling is plain CSS in `app/src/app/`: the tokens and the frame in `styles.css`, the controls every page shares in `controls.css`, and one file for each area. `DESIGN.md` has the design rules; read it before adding a page or a control.
- **Editor**: Plate (`platejs`, on Slate), configured in `app/src/editor/`. The content schema and its Markdown projection are in `app/src/content/`.
- **Storage**: everything persistent goes through the `StorageAdapter` in `app/src/storage/` (IndexedDB in the browser, in-memory in tests). Biome refuses `indexedDB` anywhere else. Small per-world UI state uses a key-value store passed in (localStorage in the browser), as `app/src/workspace/tabs.ts` does.
- **Change log**: storage records every write in the write's own transaction (`docs/rebuild/history.md`, "The change log"). Pass `recordedAs(storage, origin)` (`app/src/storage/origin.ts`) to say who writes and why. A write without it is recorded as the app's.
- **Errors**: `neverthrow` `Result`s for expected failures; a thrown error means a bug.
- **Tests**: `bun test`, with happy-dom and fake-indexeddb for browser APIs (`app/src/test/`). Tests sit next to the code as `*.test.ts(x)`.

## File Structure
- `app/`: the application. `app/src/` is organised by area: `app/` (shell, routes, pages), `editor/`, `content/`, `storage/`, `world/` (entries, kinds, names, facts), `story/` (with the world's rules, `docs/rebuild/world-rules.md`, and simulation, `docs/rebuild/simulation.md`), `time/`, `outline/`, `trees/` (story trees, `docs/rebuild/story-trees.md`), `layers/`, `context/` and `generate/` (model context and generation), `agent/` (the story agent runner, `docs/rebuild/story-agent.md`), `talk/` (talk pages and the World inbox, `docs/rebuild/talk-pages.md`), `undo/` (taking back one recorded change, and taking the whole world to a moment, `docs/rebuild/history.md`), `llm/`, `workspace/`, `sync/` (the sync client), `account/` (who is signed in) and `worker/` (the Cloudflare Worker: sync API and static assets, `docs/rebuild/sync.md`). `app/scripts/` holds the story CLI and the check, screenshot and measurement scripts.
- `docs/`: `glossary.md` defines the words for history, worldlines and sync, `rebuild/` holds the design of the current app, `shaping/` the analyses written before a design decision (what was found, what was recommended, and why), `rounds/`, `strategies/` and `verdicts/` hold the story-model trial rounds and their results, and `philosophy.md` the product's principles.
- `PRODUCT.md`, `DESIGN.md` and `README.md` describe the product and its design. `.atelier/` holds work tracking and `.impeccable/` design-system metadata.

## Rules
Avoid using `any` type. Use `unknown` type instead. 
Using comments to suppress type errors is a last resort. Always try to fix the type error instead. If necessary, use `unknown` type and add a comment explaining why the type is unknown.
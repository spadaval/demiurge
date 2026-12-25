# Demiurge

[Open Demiurge](https://demiurge.spadaval.com/) to build a world and write the story you tell about it. The same workspace works for a novel and a researched essay. [Try the sample manuscript](https://demiurge.spadaval.com/?demo) to explore without changing your own world. The demo lives in memory and uses canned responses.

## Start writing

Start a scene from **Home** without setting up a model. The switch at the top of the sidebar shows the **Manuscript**, with its scenes, drafts and story trees, or the **World**, with its articles and folders. The last row of each list adds to it.

**Planning** lets you compare scene order with the timeline, record what motivates each character, and track open questions and contradictions. These pages and World records stay open in separate tabs.

Drag scenes and chapters around the manuscript, drag articles into folders, or drag tabs into order. On a focused scene, Alt + Up or Down changes its position. On a tab, Alt + Left or Right changes its position. Ctrl-click, ⌘-click or middle-click a link to open it in a tab behind the page. Right-click a row, or press its **⋯**, for everything else you can do with it.

A scene or an article has a bar along the bottom: whether it is saved, how long it is, what the page shows (**Beats**, **Both** or **Text**) and what can be opened beside it.

- **Beats** stand in the left margin of a scene, each beside the text written for it. Say what happens in one sentence, then type the text yourself or press **Draft**. After that, **Regenerate** under the AI text, or a line saying what to do differently, writes another, and the arrows go between drafts. Moving a beat moves its text. **Suggest beats** reads a scene you wrote without any.
- **Write** opens from the caret or a selection. It can rewrite a passage, suggest names or develop a piece of lore. Compare attempts, then replace the passage or insert the result after it; what was replaced stays under **Earlier versions**. Uninserted previews last for the current visit. Regenerating a marked AI passage keeps every version, and the arrows in its caption go between them. Use **Prompt** beside the caret to inspect or edit a continuation before sending.
- **Links** connects scenes and articles. A scene has them in Links at the bottom of its page, and an article has them on the page itself. Follow one, add one, or confirm a mention. Select the passage a source bears on, then cite a URL, a World record or a note. Record the page, timecode or quotation and mark the source as support, dispute or inspiration.
- **Check scene** asks Pi to check active prose against the story bible. It can inspect story records and propose a summary, an inferred fact or a discrepancy. Inspect its calls and apply or dismiss each proposal. Automatic checks after a pause are opt-in. Discussions remain available for directed work with the story tools.

The browser saves each world locally. Install the web app from your browser after the first online load. Once the service worker finishes caching the shell, you can reload and edit offline. Model calls still need a reachable endpoint. Use **Settings → Worlds → Export as JSON** for backups. A new hostname, browser profile or local edition has its own storage. Use **Import JSON…** there before starting another world. Reconfigure model credentials separately.

Demiurge checks for updates when you open it, return to it or reconnect. Once an update finishes downloading, new tabs use it. In an older tab, choose **Reload this tab** to save and update in place, or **Later** to keep working. If a save fails or a draft needs your attention, the tab stays open. [How offline updates work](docs/rebuild/offline-updates.md)

## Try a different ending

Open **Versions**, the branch icon at the foot of the sidebar, to see every change to your world, by day and by who made it. Open one to see the world as it was then, name that moment, start another version from it, or restore it. Restoring is one change, so **Undo** takes it back. Demiurge records each save as you work, so there is nothing to remember to do.

To try a different direction, choose **New version** and switch to it. You can change the manuscript, Wiki, citations and passage alternatives together, and compare the version with the one you left. **Use this version as Main** makes Main say what it says, and can be undone too.

**Settings → Worlds → Export as JSON** saves the world with the history of every version. That history can hold text you have deleted, so turn it off for a file you mean to share. Importing the file makes a separate world with everything in it. [How versions and history work](docs/rebuild/history.md).

## Choose models

Open **Settings → Models** (`Ctrl+,` or `⌘,`) and choose **Add provider**. Enter the connection details and default model. Use **Add model** for each additional model ID, then **Save**. You can share one API key across all of them. Your first provider starts active for all three roles. Adding another leaves your current choices in place. Select a saved provider to edit its connection.

For **NanoGPT**, choose the preset, paste your API key and choose **Save**. The preset uses OpenAI-compatible Chat Completions at `https://api.nano-gpt.com/api/v1` with Sable’s Flash 1214 (`deepseek/deepseek-v4.1-flash-1214-uncensored`). Routing stays on Auto. You can add other model IDs alongside the preset. Keep a tool-capable model for Agent & Discussion.

Under **Roles**, click the model beside a role. Select a provider or **All providers**, search for a model and choose it. It applies at once. Writing, Agent & Discussion and Brainstorm can each use a different model from the same provider. Choose **Off** to disconnect a role.

Roles marked **Default** follow changes to the provider’s default model. To change that default, edit the provider and choose **Make default** beside any added model. Switch a role away from a specific model before removing that model. Existing role overrides appear in the provider’s list automatically.

Expand a role to change its sampling settings or instructions. Temperature, Top P, Top K, Min P and Repetition penalty have their own fields, and llama.cpp providers add XTC and DRY. **Additional parameters** takes anything else the server reads, as JSON. Changes save as you make them. Each role remembers its settings for each provider. Instructions stay with the role when you switch.

- **Writing** controls drafting, revision and continuations. Choose chat or raw completion.
- **Agent & Discussion** controls discussion and bookkeeping. Choose a chat model that supports tools. Set the system prompt and step limit for new discussions here, even before connecting a provider. Existing sessions keep their instructions. Model and sampler defaults saved from a discussion’s request take precedence until you clear them.
- **Brainstorm** controls suggestions such as names and lore.

Existing worlds keep their connections. If a role used the Writing model, it starts with the same provider assigned explicitly. You can now change Writing without redirecting the other roles.

For a small context window, enter its size in tokens and reserve room for output. The estimate uses two UTF-8 bytes per token, with extra space for chat framing. The server's tokenizer decides the actual count.

Direct connections need a server that allows requests from the app's origin. API keys live in browser storage, outside world files. A world you turn sync on for also stores its connections and keys in your account on the server, so your other devices need no setup. Presets cover llama.cpp, Featherless, NanoGPT, OpenRouter, OpenAI and xAI. The OpenAI and xAI presets use API billing. The public Cloudflare deployment has no upstream credentials. Sync and inference proxy requests are refused until a private installation configures Access and its upstreams.

### Local subscription edition

From `app/`, run the following on the machine where you write.

```sh
bun install --frozen-lockfile
bun run build
bun run subscriptions openai xai
```

Omit either provider to sign in to just one. Follow Pi's prompts and open `http://127.0.0.1:4732`. Choose **ChatGPT subscription** or **Grok subscription** for the desired role. Leave the key empty. Select a model available on your plan from the catalog printed in the terminal. The catalog can include models your plan cannot use.

The local process serves the same build and handles chat, streamed text and tool calls. It passes on temperature where supported. Provider-specific samplers require a direct endpoint. OAuth credentials stay in process memory. Closing the process signs this instance out and stops inference. The process binds to loopback, checks the host and browser origin and has no API key fallback. The hosted page cannot use this session.

### Cloudflare

To try a branch before it merges, run `bun run build` and then `bunx wrangler preview` in `app/`. It puts the build at `https://<branch>-worldcrafter.<account>.workers.dev` and leaves production alone. Sync is off there.

`bun run build` stamps `index.html` with the release digest and generates `sw.js` from the asset filenames and their contents. From `app/`, `wrangler deploy --env ink` deploys that build to the separate `demiurge` Worker and binds `demiurge.spadaval.com`. The default deployment remains the legacy `worldcrafter` Worker. Only `demiurge` syncs. Apply new database migrations before you push `master` ([sync](docs/rebuild/sync.md), "Deploying").

## Tech Stack

The application is in [`app/`](app/). The repository root has no `package.json`.

- **Frontend**: React 19 with TypeScript, built with Vite
- **Routing**: TanStack Router, on hash history
- **Editor**: Plate (`platejs`, on Slate), with block IDs and AI segments
- **Styling**: plain CSS in `app/src/app/`, with the tokens in `styles.css` and the shared controls in `controls.css`, following [DESIGN.md](DESIGN.md)
- **Storage**: IndexedDB behind a `StorageAdapter`, with an in-memory adapter for tests
- **LLM Integration**: streaming over Server-Sent Events from OpenAI-compatible backends (llama.cpp, OpenRouter and others), with sampler settings passed through
- **Error Handling**: neverthrow `Result`s for expected failures
- **Tests**: `bun test`, with happy-dom and fake-indexeddb
- **Code Quality**: Biome for formatting and linting
- **Hosting**: static assets on a Cloudflare Worker (`app/wrangler.jsonc`)

## Development

### Prerequisites

- [Bun](https://bun.sh/) (v1.1 or later)

### Setup

```sh
git clone <repository-url> demiurge
cd demiurge/app
bun install
```

### Commands

Run these from `app/`.

- `bun run check` runs the type check (`tsc`), lint (Biome) and tests.
- `bun run check:fast` runs the same three side by side, and `bun run types` runs the type check alone.
- `bun test` runs the tests alone.
- `bun run build` type-checks and writes the static web app to `app/dist/`, for any static server.
- `bun run shots <folder>` takes screenshots of the built app's pages. Run `bun run build` first.
- `bun run format` formats with Biome, and `bun run lint` lints.
- `bun scripts/story.ts --help` runs the story CLI, which edits a story bible held in one JSON file.

There is no dev server script. To try the app, build it and serve `app/dist/`.

## Project Structure

```
app/
├── scripts/       # Story CLI, comparison, round and judging tools, measurement scripts
├── src/
│   ├── app/       # Shell, routes, pages, sidebar and styles
│   ├── editor/    # Plate configuration, block IDs, AI segments
│   ├── content/   # Content schema and its Markdown projection
│   ├── storage/   # StorageAdapter: IndexedDB and in-memory
│   ├── story/     # The story bible: schema, commands, checks and queries
│   ├── world/     # World entries, kinds, names and facts
│   ├── time/      # Timelines, frames and chronology
│   ├── outline/   # Manuscript outline: books, chapters, scenes
│   ├── layers/    # Apparatus layers painted over prose
│   ├── context/   # Model context assembly
│   ├── generate/  # Generation, profiles and the context viewer
│   ├── llm/       # Streaming LLM client
│   ├── workspace/ # Workspace, tabs, document sessions, writer lock
│   └── test/      # Test setup for browser APIs
└── wrangler.jsonc # Cloudflare Worker for the hosted static app
docs/
├── rebuild/       # Design of the current app
├── strategies/    # Past strategies and their results
├── rounds/        # The World first rounds and their results
├── verdicts/      # Comparison and judging rubrics
└── philosophy.md  # The product's principles
```

[PRODUCT.md](PRODUCT.md) and [DESIGN.md](DESIGN.md) describe the product and its design. [AGENTS.md](AGENTS.md) is the guide for agents working in this repository, and `.atelier/` holds work tracking.

# Story trees: lead's notes

## 2026-12-22: worldcrafter-zni2 landed

- **Deploy the Worker before the app.** An older Worker refuses any sync push that holds a tree record. `wrangler deploy` ships both together, so this only matters if they are ever deployed apart.
- **Kept copies need a dismiss command.** worldcrafter-zni2 keeps both texts when two devices edit one node, but nothing clears the copy afterwards. worldcrafter-6ntl now asks for the command and the place the writer sees it.
- **The type check was running out of memory.** `tsc` used 1,585 MB on master against Node's default heap of about 1.5 to 1.7 GB on this machine, and worldcrafter-zni2's merged tree went over. worldcrafter-jqup gives it 3,072 MB. If it nears that, find what makes the types so large instead of raising the number again.
- **worldcrafter-a8v5 is closed.** worldcrafter-zni2 drove dump and restore from `COLLECTION_NAMES` on both adapters, which is what that item asked for.
- **Layout.** worldcrafter-6ntl and worldcrafter-l8bu are told to keep the page's arrangement apart from tree state and generation, because Sumeet hasn't seen the layout and may change it at the trial.

## 2026-12-22: worldcrafter-6ntl landed

- **A real model was called without asking.** The implementer tried the default prompt five times through the `claude` CLI with `claude-haiku-4-5`, once per kind of piece. Authority says to ask Sumeet before spending on models. All five answers were the piece itself with no chat around it. worldcrafter-l8bu's Scope now forbids real model calls outright, and Sumeet has been told.
- **Edited instructions stay in the browser.** They apply to every tree of a world and don't travel with backups or sync. The reviewer accepted it. It is a question for the trial.
- **Review findings.** Findings 1 to 3 of `1-j8ao` go into worldcrafter-l8bu as small fixes. Finding 4, a copy of a node deleted on another device that can only be restored, stays deferred: no command deletes a node.

## Trying story trees (for Sumeet)

This is the trial that worldcrafter-9tuz waits for. The question is whether this beats Vibe Tavern and LM Studio for starting an idea. Use ideas you actually have, and a model you would actually use.

**Open the app.** On the machine you write on, from `app/`:

```sh
bun install --frozen-lockfile
bun run build
python3 -m http.server 4173 --directory dist
```

Open `http://localhost:4173`. Your worlds belong to that exact address, so keep using it. Stop the server with Control+C when you're done.

**Set up a model.**

1. Open Settings, then Models, and add a provider. For LM Studio, start its server with CORS turned on, choose the Local preset, and change the Base URL to `http://localhost:1234/v1`. For a hosted model, choose its preset and paste a key.
2. Under Model roles, give Writing and Brainstorm a provider and model. Brainstorm only suggests ideas, so a cheap model will do. Set its context window if the model's is small.
3. To use a ChatGPT or Grok subscription instead, run `bun run subscriptions openai` (or `xai`) in place of the `python3` line and open the address it prints. README.md has the details.

**Try this.**

1. Press New story tree in the sidebar. Type a few ideas for how it starts, with Enter after each, and press Write on one.
2. At the end of the page, add what could happen next, or press Suggest and Keep the ones you like. Write one.
3. Open an earlier page in the outline and write another of its ideas. Move with the mouse and the arrow keys. On a phone or in a narrow pane, use the Pages button.
4. Press Regenerate, and move between the versions. Then press the idea above the text, change it and press Enter.
5. Open an idea and type its page yourself.
6. Delete a page, press Undo, delete it again, reload, and restore it from Deleted at the foot of the outline.

**Compare with Vibe Tavern and LM Studio.**

- Does it write the thing you asked for, or talk about it?
- After ten minutes, can you find an earlier idea faster than in their branch lists?
- Is going back and trying another way easy enough that you do it more often?
- Do you ever want to go back to one of them, and for what?

**Decide.**

- **The arrangement.** Rebuilt on 2026-12-22 after your first look (`worldcrafter-75dy`): an outline like a file tree, and one page open at a time. Then the box under the page became one list of what happens next (`worldcrafter-68vn`). The drawn map and the page that ran a whole path together are gone. Do you miss reading a branch from start to end in one go?
- **Your own instructions.** Trees now send the Writing guidance from Settings, and the page's own Instructions are gone (`worldcrafter-68vn`). Do trees need guidance of their own?
- **What the tree is missing.** World access, starting without naming a world, and bringing ideas into the world are all still to come, and wait for your answer.

Nothing you do in a tree touches the manuscript or the World.

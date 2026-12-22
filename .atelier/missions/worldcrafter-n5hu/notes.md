# Story trees: lead's notes

## 2026-12-22: worldcrafter-zni2 landed

- **Deploy the Worker before the app.** An older Worker refuses any sync push that holds a tree record. `wrangler deploy` ships both together, so this only matters if they are ever deployed apart.
- **Kept copies need a dismiss command.** worldcrafter-zni2 keeps both texts when two devices edit one node, but nothing clears the copy afterwards. worldcrafter-6ntl now asks for the command and the place the writer sees it.
- **The type check was running out of memory.** `tsc` used 1,585 MB on master against Node's default heap of about 1.5 to 1.7 GB on this machine, and worldcrafter-zni2's merged tree went over. worldcrafter-jqup gives it 3,072 MB. If it nears that, find what makes the types so large instead of raising the number again.
- **worldcrafter-a8v5 is closed.** worldcrafter-zni2 drove dump and restore from `COLLECTION_NAMES` on both adapters, which is what that item asked for.
- **Layout.** worldcrafter-6ntl and worldcrafter-l8bu are told to keep the page's arrangement apart from tree state and generation, because Sumeet hasn't seen the layout and may change it at the trial.

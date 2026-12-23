/**
 * Tries a story tree's page in headless Chrome, against the built app and a
 * stub model on this machine, at 320, 860 and 1,400 pixels. happy-dom has no
 * layout, so this is what guards what the tests can't see: nothing scrolls
 * sideways or is cut off, targets are large enough to touch, the toolbar
 * stays in view on a long page, and the list of what happens next and the
 * outline work under a mouse, a finger and the keyboard. Then it times a
 * 300-page tree at 1,400 pixels
 * and fails when opening takes over a second or any other step over 100 ms,
 * the point where a delay starts to be felt.
 *
 * Run `bun run build` first, then `bun run check:story-trees`. With a folder
 * as its argument it saves a screenshot of each view there.
 */
import { join } from "node:path";
import { type Chrome, openChrome, serveApp, sleep } from "./chrome";

const shots = process.argv[2];
type Page = Chrome["page"];

const stub = async (request: Request) => {
  if (!new URL(request.url).pathname.startsWith("/v1/")) return null;
  const say = (delta: object, finish: string | null) =>
    `data: ${JSON.stringify({ choices: [{ index: 0, delta, finish_reason: finish }] })}\n\n`;
  const { messages } = (await request.json()) as {
    messages: { content: string }[];
  };
  const reply = /^Suggest \d/.test(messages.at(-1)?.content ?? "")
    ? "The harbour master cuts every bell rope before dawn and will not say who told him to.\nA second boat follows her out.\nThe tide drops an hour early."
    : "Another telling, from the stub model.";
  return new Response(
    `${say({ content: reply }, null)}${say({}, "stop")}data: [DONE]\n\n`,
    { headers: { "Content-Type": "text/event-stream" } },
  );
};

// ------------------------------------------------------------- the trees

interface Seed {
  readonly id: string;
  readonly parent: string | null;
  /** Nobody has written it yet. */
  readonly idea?: boolean;
}

/** The same `count` nodes each run: long paths, with forks along them. */
function grown(count: number): Seed[] {
  let state = 7;
  const next = (below: number) => {
    state = (state * 1103515245 + 12345) % 2147483648;
    // The low bits of such a sequence repeat after a few steps.
    return Math.floor(state / 65536) % below;
  };
  const made: Seed[] = [{ id: "n0", parent: null }];
  while (made.length < count) {
    const back = next(4) === 0 ? next(made.length) : 0;
    const parent = made[made.length - 1 - back] as Seed;
    made.push({ id: `n${made.length}`, parent: parent.id });
  }
  return made;
}

const TEXT =
  "The bells ring under the water, and nobody living pulls the ropes. ".repeat(
    18,
  );

/** Puts a tree in the world's own database, as sync would. */
const seeding = (tree: string, nodes: readonly Seed[]) => `(async () => {
  const world = new URLSearchParams(location.search).get("world");
  const name = (await indexedDB.databases()).map((d) => d.name).find((n) => n === "worldcrafter-" + world);
  const db = await new Promise((resolve, reject) => {
    const open = indexedDB.open(name);
    open.onsuccess = () => resolve(open.result);
    open.onerror = () => reject(open.error);
  });
  const tx = db.transaction("treeRecords", "readwrite");
  const save = (id, kind, data) => tx.objectStore("treeRecords").put({ id: ${JSON.stringify(tree)} + "/" + id, treeId: ${JSON.stringify(tree)}, kind, data: { version: 1, ...data }, updatedAt: 1 });
  save("tree", "tree", { id: ${JSON.stringify(tree)}, title: "Tree " + ${JSON.stringify(tree)}, createdAt: 1 });
  ${JSON.stringify(nodes)}.forEach(({ id, parent, idea }, i) =>
    save("node/" + id, "node", { id, parent, direction: "What happens at bell " + i + ", and who hears it?", text: idea ? "" : "Bell " + i + ". " + ${JSON.stringify(TEXT)}, createdAt: 2 + i }));
  await new Promise((resolve, reject) => { tx.oncomplete = resolve; tx.onerror = () => reject(tx.error); });
  db.close();
  localStorage.setItem("worldcrafter:" + world + ":backend-profile", JSON.stringify({ name: "Stub", kind: "generic", baseUrl: location.origin + "/v1", model: "stub", sampler: {} }));
  return true;
})()`;

// ----------------------------------------------------------- the browser

const quoted = JSON.stringify;
const row = (id: string) => `[role="treeitem"][data-id="${id}"]`;
/** A visible button by its label or words. */
const button = (name: string) =>
  `[...document.querySelectorAll(".story-tree-sheet button")].find((b) => b.offsetWidth > 0 && (b.getAttribute("aria-label") ?? b.textContent).trim().startsWith(${quoted(name)}))`;
const FIELD = `document.querySelector(".tree-add textarea")`;
const middle = (element: string) => `(() => {
  const at = (${element})?.getBoundingClientRect();
  return at ? { x: at.left + at.width / 2, y: at.top + at.height / 2 } : null;
})()`;
const NOW = `(() => ({
  current: document.querySelector('[role="treeitem"][aria-selected="true"]')?.dataset.id ?? null,
  piece: document.querySelector(".tree-piece")?.dataset.node ?? null,
  rows: document.querySelectorAll('[role="treeitem"]').length,
}))()`;
interface Now {
  current: string | null;
  piece: string | null;
  rows: number;
}

async function start(
  origin: string,
  width: number,
  tree: string,
  nodes: readonly Seed[],
) {
  const chrome = await openChrome(`${origin}/#/`, "1400,900");
  const { page } = chrome;
  const touch = width <= 860;
  await page.send("Emulation.setDeviceMetricsOverride", {
    width,
    height: width === 320 ? 640 : 900,
    deviceScaleFactor: 1,
    mobile: false,
  });
  if (touch)
    await page.send("Emulation.setTouchEmulationEnabled", {
      enabled: true,
      maxTouchPoints: 2,
    });
  await page.until(
    `!!document.querySelector("#sidebar-trees") && new URLSearchParams(location.search).has("world")`,
    "the app",
  );
  await page.evaluate(seeding(tree, nodes));
  await page.evaluate(`location.hash = "#/tree/${tree}"; location.reload()`);
  await page.until(
    `document.querySelectorAll(".tree-piece").length > 0 && document.fonts.status === "loaded"`,
    "the tree's page",
  );
  return chrome;
}

const shot = async (page: Page, name: string) => {
  if (!shots) return;
  const { result } = (await page.send("Page.captureScreenshot", {})) as {
    result: { data: string };
  };
  await Bun.write(
    join(shots, `${name}.png`),
    Buffer.from(result.data, "base64"),
  );
};

const fingers = (
  page: Page,
  type: string,
  points: { x: number; y: number }[],
) =>
  page.send("Input.dispatchTouchEvent", {
    type,
    touchPoints: points.map((point, id) => ({ ...point, id })),
  });
const mouse = (page: Page, type: string, x: number, y: number, more = {}) =>
  page.send("Input.dispatchMouseEvent", {
    type,
    x,
    y,
    button: "left",
    clickCount: 1,
    ...more,
  });

async function press(page: Page, element: string, touch: boolean) {
  const at = (await page.evaluate(middle(element))) as {
    x: number;
    y: number;
  } | null;
  if (!at) throw new Error(`nothing to press: ${element}`);
  if (touch) {
    await fingers(page, "touchStart", [at]);
    await fingers(page, "touchEnd", []);
  } else {
    await mouse(page, "mousePressed", at.x, at.y);
    await mouse(page, "mouseReleased", at.x, at.y);
  }
  await sleep(80);
}
const KEYS: { readonly [key: string]: number } = {
  ArrowUp: 38,
  ArrowDown: 40,
  ArrowLeft: 37,
  ArrowRight: 39,
  Enter: 13,
  Delete: 46,
  F2: 113,
  Escape: 27,
  " ": 32,
};
async function key(page: Page, name: string) {
  const parts = {
    key: name,
    code: name === " " ? "Space" : name,
    windowsVirtualKeyCode: KEYS[name],
  };
  await page.send("Input.dispatchKeyEvent", { type: "rawKeyDown", ...parts });
  await page.send("Input.dispatchKeyEvent", { type: "keyUp", ...parts });
  await sleep(80);
}

// ------------------------------------------------------------- the trial

/** a (b (d (f), e, and the ideas x and y), c (g)) and z. */
const SMALL: readonly Seed[] = [
  ["a", null],
  ["b", "a"],
  ["c", "a"],
  ["d", "b"],
  ["e", "b"],
  ["f", "d"],
  ["g", "c"],
  ["x", "b"],
  ["y", "b"],
  ["z", null],
].map(([id, parent]) => ({
  id: id as string,
  parent: parent ?? null,
  idea: id === "x" || id === "y",
}));

/** What is wrong with the page as it is laid out now. */
const LAID_OUT = (touch: boolean) => `(() => {
  const wrong = [];
  if (document.documentElement.scrollWidth > innerWidth) wrong.push("the window scrolls sideways");
  for (const part of document.querySelectorAll(".story-tree, .tree-toolbar, .tree-page, .tree-outline, .tree-outline-rows, .tree-foot, .tree-toast, .tree-dialog"))
    if (part.scrollWidth > part.clientWidth + 1) wrong.push(part.className + " scrolls sideways");
  const seen = (b) => b.checkVisibility({ visibilityProperty: true });
  for (const b of document.querySelectorAll(".story-tree-sheet :is(button, summary, [role=treeitem], .tree-add textarea)")) {
    if (!seen(b)) continue;
    const at = b.getBoundingClientRect();
    const name = (b.getAttribute("aria-label") ?? b.title ?? b.textContent).trim() || b.textContent.trim() || b.className;
    if (at.left < -1 || at.right > innerWidth + 1) wrong.push(name + " is cut off");
    if (${touch} && at.height < 43.5) wrong.push(name + " is " + at.height + "px high");
  }
  const bar = document.querySelector(".tree-toolbar")?.getBoundingClientRect();
  if (bar && (bar.top < 0 || bar.bottom > innerHeight)) wrong.push("the toolbar is out of view");
  return wrong;
})()`;

async function tryAt(origin: string, width: number): Promise<string[]> {
  const chrome = await start(origin, width, "small", SMALL);
  const { page } = chrome;
  const touch = width <= 860;
  const problems: string[] = [];
  const now = async () => (await page.evaluate(NOW)) as Now;
  const expect = (what: string, passed: boolean, found?: unknown) => {
    if (!passed)
      problems.push(
        `${width}px: ${what}${found === undefined ? "" : `, found ${quoted(found)}`}`,
      );
  };
  const laidOut = async (where: string) => {
    for (const wrong of (await page.evaluate(LAID_OUT(touch))) as string[])
      problems.push(`${width}px, ${where}: ${wrong}`);
    await shot(page, `${width}-${where.replaceAll(" ", "-")}`);
  };
  /** Presses it, scrolled to if it is further down the page. */
  const tap = async (element: string) => {
    await page.evaluate(
      `(${element})?.scrollIntoView({ block: "nearest", behavior: "instant" })`,
    );
    await press(page, element, touch);
  };
  const toEnd = () =>
    page.evaluate(`document.querySelector(".tree-page").scrollTop = 1e6`);
  const count = async (what: string) =>
    (await page.evaluate(
      `document.querySelectorAll(${quoted(what)}).length`,
    )) as number;
  const seen = async (element: string) =>
    (await page.evaluate(
      `(${element})?.checkVisibility({ visibilityProperty: true }) ?? false`,
    )) === true;
  /** Where the outline and the page take turns, shows the outline. */
  const toOutline = async () => {
    if (!(await seen(`document.querySelector(".tree-outline")`)))
      await tap(button("Pages"));
  };
  const agree = async (id: string, how: string) => {
    const { current, piece } = await now();
    expect(`${how} should open ${id} in both`, current === id && piece === id, {
      current,
      piece,
    });
  };
  const until = (what: string, told: string) => page.until(what, told);
  const wrote = (count: number) =>
    until(
      `document.querySelectorAll('[role="treeitem"]').length === ${count} && !document.querySelector("[aria-busy]") && document.querySelector(".tree-text")?.textContent.includes("Another telling") === true`,
      `${count} rows, the last one written`,
    );
  try {
    await agree("z", "opening the tree");
    await laidOut("page");
    await toOutline();
    await laidOut("outline");
    await tap(`document.querySelector(${quoted(row("b"))})`);
    await agree("b", "pressing a row");
    expect(
      "pressing a row should show the page",
      await seen(`document.querySelector(".tree-piece")`),
    );

    // One press writes another version, and the old one stays.
    await tap(button("Regenerate"));
    await wrote(11);
    await laidOut("regenerated");
    await tap(button("Previous version"));
    await agree("b", "going back a version");

    // The idea, changed where it stands.
    await tap(button("Change the idea and write it"));
    await laidOut("changing the idea");
    await key(page, "Escape");

    // What happens next: ideas saved, changed, suggested and kept.
    await toEnd();
    await laidOut("what happens next");
    await tap(FIELD);
    await page.send("Input.insertText", {
      text: "The bell itself is hollow, and somebody has been living in it since the flood",
    });
    await laidOut("typing an idea");
    await key(page, "Enter");
    await until(
      `document.querySelectorAll(".tree-next [data-idea]").length === 3`,
      "the saved idea",
    );
    expect(
      "saving an idea should keep the field",
      (await page.evaluate(
        `document.activeElement === ${FIELD} && ${FIELD}.value === ""`,
      )) === true,
    );
    await tap(button("Change the idea: The bell itself"));
    await laidOut("changing a listed idea");
    await key(page, "Escape");
    await tap(button("Suggest"));
    await until(
      `document.querySelectorAll("[data-offered]").length === 3`,
      "the suggestions",
    );
    await sleep(100);
    expect(
      "the suggestions should be in view",
      (await page.evaluate(
        `[...document.querySelectorAll("[data-offered]")].every((idea) => idea.getBoundingClientRect().bottom <= document.querySelector(".tree-page").getBoundingClientRect().bottom)`,
      )) === true,
    );
    await laidOut("suggestions");
    await tap(button("Keep: A second boat"));
    await until(
      `document.querySelectorAll(".tree-next [data-idea]").length === 4`,
      "the kept idea",
    );
    expect(
      "keeping one should leave the others",
      (await count("[data-offered]")) === 2,
    );

    // An idea has a page of its own, to write or to type.
    await tap(`document.querySelector(".tree-way-open")`);
    await agree("x", "opening an idea");
    await laidOut("an idea");
    await tap(button("Follows"));
    await agree("b", "going back to the page before");
    expect(
      "suggestions should go with the page",
      (await count("[data-offered]")) === 0,
    );

    // Editing, and leaving it, which saves.
    await tap(button("Edit"));
    await page.send("Input.insertText", { text: "Mine. " });
    await laidOut("editing");
    await tap(button("Done"));
    await until(
      `document.querySelector(".tree-text")?.textContent.startsWith("Mine. ") === true`,
      "the edit",
    );

    // Deleting, and the way back.
    if (width === 320) await tap(button("More"));
    await tap(
      `[...document.querySelectorAll(".tree-toolbar button")].find((b) => b.offsetWidth > 0 && b.textContent.trim() === "Delete")`,
    );
    await until(`!!document.querySelector(".tree-toast")`, "the toast");
    await laidOut("deleted");
    expect(
      "the toast should say what went",
      (await page.evaluate(
        `document.querySelector(".tree-toast").textContent.includes("and 7 pages after it")`,
      )) === true,
    );
    await tap(button("Undo"));
    await until(`!document.querySelector(".tree-toast")`, "the undo");
    await agree("b", "undoing");

    // An idea typed and written at once.
    await toEnd();
    await tap(FIELD);
    await page.send("Input.insertText", { text: "And then?" });
    await tap(`document.querySelector(".tree-add .button-primary")`);
    await wrote(14);

    // The menu and its dialog.
    await tap(button("More"));
    await laidOut("the menu");
    await tap(button("What was sent"));
    await until(`!!document.querySelector(".context-viewer")`, "the request");
    await laidOut("what was sent");
    await key(page, "Escape");
    await sleep(100);
    expect(
      "Escape should close the dialog",
      (await page.evaluate(`!document.querySelector(".tree-dialog")`)) === true,
    );

    // The outline by keyboard, its folds, and renaming in place.
    await toOutline();
    await page.evaluate(`document.querySelector(${quoted(row("a"))}).click()`);
    await toOutline();
    await page.evaluate(`document.querySelector(${quoted(row("a"))}).focus()`);
    await key(page, "ArrowDown");
    await agree("b", "Down");
    const open = (await now()).rows;
    await key(page, "ArrowLeft");
    expect("Left should fold", (await now()).rows < open, await now());
    await laidOut("folded");
    await key(page, "ArrowRight");
    expect("Right should unfold", (await now()).rows === open, await now());
    await key(page, "F2");
    await page.send("Input.insertText", { text: "Bells" });
    await laidOut("renaming");
    await key(page, "Enter");
    await until(
      `document.querySelector(${quoted(`${row("b")} .tree-row-name`)})?.textContent === "Bells"`,
      "the new name",
    );
    await key(page, "Delete");
    await until(`!!document.querySelector(".tree-toast")`, "the toast");
    // The old page still answers for a moment, so it is marked.
    await page.evaluate("window.left = true; location.reload()");
    await until(
      `!window.left && !!document.querySelector(".tree-piece")`,
      "the page again",
    );
    await toOutline();
    await tap(`document.querySelector(".tree-deleted summary")`);
    await laidOut("deleted ones");
    await tap(button("Restore"));
    await agree("b", "restoring after a reload");

    // And from nothing.
    await toOutline();
    await tap(button("New start"));
    await sleep(100);
    await laidOut("new start");
    expect(
      "a new start should focus the field",
      (await page.evaluate(`document.activeElement === ${FIELD}`)) === true,
    );
    return problems;
  } finally {
    await chrome.close();
  }
}

// ------------------------------------------------------------ the timing

/** Runs `act` and times it until the frame that shows it has been drawn. */
const TIMED = `const timed = (act) => new Promise((resolve) => requestAnimationFrame(() => {
  const from = performance.now();
  act();
  requestAnimationFrame(() => { const c = new MessageChannel(); c.port1.onmessage = () => resolve(performance.now() - from); c.port2.postMessage(0); });
}));
const median = (all) => [...all].sort((a, b) => a - b)[Math.floor(all.length / 2)];
const both = (all) => ({ median: Math.round(median(all)), worst: Math.round(Math.max(...all)) });`;

async function time(origin: string): Promise<string[]> {
  const nodes = grown(300);
  const chrome = await start(origin, 1400, "large", nodes);
  const { page } = chrome;
  try {
    await sleep(500);
    await shot(page, "300-nodes");
    // From another page to the drawn tree, by its link in the sidebar.
    const times = (await page.evaluate(`(async () => {
      ${TIMED}
      const wait = (ms) => new Promise((r) => setTimeout(r, ms));
      const shown = () => document.querySelectorAll('[role="treeitem"]').length === 300;
      const open = [];
      for (let i = 0; i < 7; i++) {
        location.hash = "#/trash";
        while (document.querySelector(".story-tree")) await wait(10);
        await wait(200);
        const link = document.querySelector('#sidebar-trees a[href*="/tree/large"]');
        const from = performance.now();
        link.click();
        while (!shown()) await new Promise((r) => requestAnimationFrame(r));
        await timed(() => {});
        open.push(performance.now() - from);
      }
      await wait(300);
      const fold = [], unfold = [];
      const first = () => document.querySelector('[role="treeitem"][data-id="n0"] .tree-row-fold');
      for (let i = 0; i < 9; i++) {
        fold.push(await timed(() => first().click())); await wait(50);
        unfold.push(await timed(() => first().click())); await wait(50);
      }
      const rows = [...document.querySelectorAll('[role="treeitem"]')];
      rows[0].click(); rows[0].focus();
      await wait(200);
      const walk = [];
      for (let i = 0; i < 60; i++) {
        walk.push(await timed(() => document.activeElement.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true, cancelable: true }))));
      }
      return { open: both(open), fold: both(fold), unfold: both(unfold), "go to the next row": both(walk) };
    })()`)) as { [step: string]: { median: number; worst: number } };
    await shot(page, "300-nodes-walked");
    console.log("\n300 pages (ms, from the action to the drawn frame):");
    console.table(times);
    return Object.entries(times).flatMap(([step, { worst }]) =>
      worst > (step === "open" ? 1000 : 100)
        ? [`300 pages: ${step} took ${worst} ms`]
        : [],
    );
  } finally {
    await chrome.close();
  }
}

const server = serveApp(stub);
const origin = `http://127.0.0.1:${server.port}`;
let problems: string[];
try {
  // One Chrome at a time. Alongside others, the timing would not be the page's
  // own, and on a busy machine Chrome's storage can fail as they start.
  problems = await time(origin);
  for (const width of [320, 860, 1400]) {
    try {
      problems.push(...(await tryAt(origin, width)));
    } catch (cause) {
      // The other widths still report.
      problems.push(`${width}px: ${String(cause)}`);
    }
  }
} finally {
  server.stop(true);
}
for (const problem of problems) console.log(`FAIL: ${problem}`);
console.log(problems.length === 0 ? "\nPASS" : "\nFAIL");
process.exit(problems.length === 0 ? 0 : 1);

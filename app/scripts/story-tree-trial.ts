/**
 * Tries a story tree's page in headless Chrome, against the built app and a
 * stub model on this machine, at 320, 860 and 1,400 pixels (worldcrafter-l8bu).
 * happy-dom has no layout, so this is what guards what the tests can't see:
 * the page never scrolls sideways, targets are large enough to touch, the
 * tree pans, zooms and folds under a mouse, a finger and the keyboard, and
 * both views stay on one node. Then it times a 300-node tree at 1,400 pixels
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
  return new Response(
    `${say({ content: "Another telling, from the stub model." }, null)}${say({}, "stop")}data: [DONE]\n\n`,
    { headers: { "Content-Type": "text/event-stream" } },
  );
};

// ------------------------------------------------------------- the trees

interface Seed {
  readonly id: string;
  readonly parent: string | null;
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
  ${JSON.stringify(nodes)}.forEach(({ id, parent }, i) =>
    save("node/" + id, "node", { id, parent, direction: "What happens at bell " + i + ", and who hears it?", text: "Bell " + i + ". " + ${JSON.stringify(TEXT)}, createdAt: 2 + i }));
  await new Promise((resolve, reject) => { tx.oncomplete = resolve; tx.onerror = () => reject(tx.error); });
  db.close();
  localStorage.setItem("worldcrafter:" + world + ":backend-profile", JSON.stringify({ name: "Stub", kind: "generic", baseUrl: location.origin + "/v1", model: "stub", sampler: {} }));
  return true;
})()`;

// ----------------------------------------------------------- the browser

const quoted = JSON.stringify;
const box = (id: string) => `.story-tree [role="treeitem"][data-id="${id}"]`;
/** A visible button by its label or words. */
const button = (name: string) =>
  `[...document.querySelectorAll(".story-tree button")].find((b) => b.offsetWidth > 0 && (b.getAttribute("aria-label") ?? b.textContent).trim().startsWith(${quoted(name)}))`;
const middle = (element: string) => `(() => {
  const at = (${element})?.getBoundingClientRect();
  return at ? { x: at.left + at.width / 2, y: at.top + at.height / 2 } : null;
})()`;
const NOW = `(() => {
  const nodes = [...document.querySelectorAll(".tree-node")];
  const view = document.querySelector(".tree-map-view");
  return {
    current: document.querySelector('.story-tree [role="treeitem"][aria-selected="true"]')?.dataset.id ?? null,
    path: nodes.at(-1)?.dataset.node ?? null,
    boxes: document.querySelectorAll('.story-tree [role="treeitem"]').length,
    zoom: document.querySelector(".tree-map-scale")?.textContent,
    left: view?.scrollLeft, top: view?.scrollTop,
  };
})()`;
interface Now {
  current: string | null;
  path: string | null;
  boxes: number;
  zoom: string;
  left: number;
  top: number;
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
    `document.querySelectorAll(".tree-node").length > 0 && document.fonts.status === "loaded"`,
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

/** a (b (d (f), e), c (g)) and z. */
const SMALL: readonly Seed[] = [
  ["a", null],
  ["b", "a"],
  ["c", "a"],
  ["d", "b"],
  ["e", "b"],
  ["f", "d"],
  ["g", "c"],
  ["z", null],
].map(([id, parent]) => ({ id: id as string, parent: parent ?? null }));

/** What is wrong with the page as it is laid out now. */
const LAID_OUT = (touch: boolean) => `(() => {
  const wrong = [];
  if (document.documentElement.scrollWidth > innerWidth) wrong.push("the window scrolls sideways");
  for (const part of document.querySelectorAll(".story-tree, .story-tree-text, .tree-overview-foot, .story-tree-notice"))
    if (part.scrollWidth > part.clientWidth + 1) wrong.push(part.className + " scrolls sideways");
  for (const b of document.querySelectorAll(".story-tree button, .story-tree summary")) {
    const at = b.getBoundingClientRect();
    if (at.width === 0) continue;
    const name = (b.getAttribute("aria-label") ?? b.textContent).trim();
    if (at.left < -1 || at.right > innerWidth + 1) wrong.push(name + " is cut off");
    if (${touch} && at.height < 43.5) wrong.push(name + " is " + at.height + "px high");
  }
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
  const tap = (element: string) => press(page, element, touch);
  /** Presses a node, panning to it first where the pane doesn't show it. */
  const choose = async (id: string) => {
    const element = `document.querySelector(${quoted(box(id))})`;
    await page.evaluate(
      `${element}.scrollIntoView({ block: "nearest", inline: "nearest" })`,
    );
    await tap(element);
  };
  const toMap = async () => {
    if (touch) await tap(button("Tree"));
  };
  const agree = async (id: string, how: string) => {
    const { current, path } = await now();
    expect(
      `${how} should put both views on ${id}`,
      current === id && path === id,
      { current, path },
    );
  };
  try {
    await laidOut("text");
    await toMap();
    await agree("z", "opening the tree");
    await laidOut("tree");

    await tap(button("Show the whole tree"));
    const inside = await page.evaluate(`(() => {
      const view = document.querySelector(".tree-map-view").getBoundingClientRect();
      return [...document.querySelectorAll('.story-tree [role="treeitem"]')].every((b) => {
        const at = b.getBoundingClientRect();
        return at.left >= view.left - 1 && at.right <= view.right + 1 && at.top >= view.top - 1 && at.bottom <= view.bottom + 1;
      });
    })()`);
    expect("the whole tree should fit", inside === true);
    await laidOut("whole tree");
    await choose("b");
    await agree("b", "pressing a node");
    await tap(`document.querySelector(".tree-map-scale")`);

    // Panning, by finger or by mouse, chooses nothing.
    await tap(button("Zoom in"));
    await tap(button("Zoom in"));
    await tap(button("Zoom in"));
    await tap(button("Where I am"));
    const before = await now();
    const centre = (await page.evaluate(
      middle(`document.querySelector(".tree-map-view")`),
    )) as { x: number; y: number };
    const steps = [10, 20, 30, 40, 50, 60];
    if (touch) {
      await fingers(page, "touchStart", [centre]);
      for (const by of steps)
        await fingers(page, "touchMove", [
          { x: centre.x - by, y: centre.y - by },
        ]);
      await fingers(page, "touchEnd", []);
    } else {
      await mouse(page, "mousePressed", centre.x, centre.y);
      for (const by of steps)
        await mouse(page, "mouseMoved", centre.x - by, centre.y - by);
      await mouse(page, "mouseReleased", centre.x - 60, centre.y - 60);
    }
    await sleep(400);
    const panned = await now();
    // The small tree may fit in the pane one way, but never both.
    expect(
      "dragging should pan",
      panned.top > before.top + 20 || panned.left > before.left + 20,
      { before, panned },
    );
    await agree("b", "panning");

    // Two fingers, or the wheel with Control, zoom.
    if (touch) {
      const pair = (apart: number) => [
        { x: centre.x - apart, y: centre.y },
        { x: centre.x + apart, y: centre.y },
      ];
      await fingers(page, "touchStart", pair(80));
      for (const apart of [70, 60, 50, 40])
        await fingers(page, "touchMove", pair(apart));
      await fingers(page, "touchEnd", []);
    } else
      await mouse(page, "mouseWheel", centre.x, centre.y, {
        button: "none",
        deltaX: 0,
        deltaY: 100,
        modifiers: 2,
      });
    await sleep(100);
    const zoomed = await now();
    expect(
      "pinching should zoom out",
      Number.parseFloat(zoomed.zoom) < Number.parseFloat(panned.zoom),
      [panned.zoom, zoomed.zoom],
    );
    await tap(`document.querySelector(".tree-map-scale")`);
    await tap(button("Where I am"));

    // Folding, by its own mark and by the action.
    await tap(`document.querySelector(${quoted(`${box("b")} [data-fold]`)})`);
    expect(
      "folding should hide 3 nodes",
      (await now()).boxes === 5,
      await now(),
    );
    await tap(button("Unfold 3 below"));
    expect(
      "unfolding should show them",
      (await now()).boxes === 8,
      await now(),
    );

    // The keyboard walks, prunes and undoes.
    await page.evaluate(`document.querySelector(${quoted(box("b"))}).focus()`);
    await key(page, "ArrowDown");
    await agree("d", "Down");
    await key(page, "ArrowRight");
    await agree("e", "Right");
    await key(page, "ArrowLeft");
    await key(page, "ArrowUp");
    await agree("b", "Up");
    await key(page, "Delete");
    await agree("a", "pruning");
    expect(
      "pruning should say how many nodes it hid",
      (await page.evaluate(
        `document.querySelector(".tree-notice")?.textContent.includes("Pruned 4 nodes")`,
      )) === true,
    );
    await laidOut("pruned");
    await tap(button("Undo"));
    await agree("b", "undoing");
    await tap(button("Prune 4 nodes"));
    await sleep(100);
    await page.evaluate("location.reload()");
    await page.until(
      `document.querySelectorAll(".tree-node").length > 0`,
      "the page again",
    );
    await toMap();
    await tap(`document.querySelector(".tree-pruned summary")`);
    await laidOut("pruned branches");
    await tap(button("Restore"));
    await agree("b", "restoring after a reload");

    // Renaming, and writing another beside the old one.
    await tap(button("Rename"));
    await page.send("Input.insertText", { text: "Bells" });
    await laidOut("rename");
    await key(page, "Enter").catch(() => {});
    if (
      (await page.evaluate(
        `!!document.querySelector(".tree-overview-node input")`,
      )) === true
    )
      await tap(button("Save name"));
    await page.until(
      `document.querySelector(${quoted(`${box("b")} .tree-map-name`)})?.textContent === "Bells"`,
      "the new name",
    );
    await tap(
      `document.querySelector(".tree-overview-node .tree-buttons button:nth-child(2)")`,
    );
    await page.until(
      `document.activeElement?.dataset.again === "b"`,
      "the direction to change",
    );
    await laidOut("regenerate");
    await tap(button("Write another"));
    await page.until(
      `document.querySelectorAll(".tree-node").length === 2 && document.querySelector(".tree-node:last-of-type .tree-text")?.textContent.includes("Another telling")`,
      "the new branch",
    );
    await laidOut("regenerated");
    expect(
      "regenerating should keep the old branch",
      (await now()).boxes === 9,
      await now(),
    );
    if (touch) {
      await toMap();
      await choose("a");
      await tap(button("Read and write"));
      expect(
        "Read and write should show the path",
        (await page.evaluate(
          `document.querySelector(".story-tree-text").offsetWidth > 0`,
        )) === true,
      );
      await agree("a", "reading a node");
    }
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
      const shown = () => document.querySelectorAll('.story-tree [role="treeitem"]').length === 300;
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
      const view = document.querySelector(".tree-map-view");
      const button = (name) => [...document.querySelectorAll(".story-tree button")].find((b) => (b.getAttribute("aria-label") ?? b.textContent).trim().startsWith(name));
      const pan = async () => {
        view.scrollLeft = view.scrollTop = 0;
        const gaps = [];
        let last = await new Promise(requestAnimationFrame);
        for (let i = 0; i < 90; i++) {
          view.scrollLeft += 40; view.scrollTop += 25;
          const at = await new Promise(requestAnimationFrame);
          gaps.push(at - last); last = at;
        }
        return both(gaps);
      };
      const near = await pan();
      button("Show the whole tree").click();
      await wait(200);
      const whole = document.querySelector(".tree-map-scale").textContent;
      const zoom = [];
      for (let i = 0; i < 12; i++) { zoom.push(await timed(() => button("Zoom in").click())); await wait(30); }
      document.querySelector(".tree-map-scale").click();
      await wait(100);
      const far = [];
      for (let i = 0; i < 4; i++) button("Zoom out").click();
      const farPan = await pan();
      document.querySelector(".tree-map-scale").click();
      const fold = [], unfold = [];
      const first = document.querySelector('.story-tree [role="treeitem"][data-id="n0"]');
      for (let i = 0; i < 9; i++) {
        fold.push(await timed(() => first.querySelector("[data-fold]").click())); await wait(50);
        unfold.push(await timed(() => first.querySelector("[data-fold]").click())); await wait(50);
      }
      const level = (b) => Number(b.getAttribute("aria-level"));
      [...document.querySelectorAll('.story-tree [role="treeitem"]')].reduce((a, b) => level(b) > level(a) ? b : a).click();
      await wait(200);
      const depth = document.querySelectorAll(".tree-node").length;
      const walk = [];
      for (let i = 1; i < depth; i++) {
        walk.push(await timed(() => document.activeElement.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowUp", bubbles: true, cancelable: true }))));
      }
      return { whole, depth, steps: { open: both(open), "pan, per frame": near, "pan further out, per frame": farPan, zoom: both(zoom), fold: both(fold), unfold: both(unfold), "go to the node above": both(walk) } };
    })()`)) as {
      whole: string;
      depth: number;
      steps: { [step: string]: { median: number; worst: number } };
    };
    await shot(page, "300-nodes-walked");
    await press(page, button("Show the whole tree"), false);
    await shot(page, "300-nodes-whole");
    console.log(
      `\n300 nodes, ${times.depth} deep, whole at ${times.whole} (ms, from the action to the drawn frame):`,
    );
    console.table(times.steps);
    return Object.entries(times.steps).flatMap(([step, { worst }]) =>
      worst > (step === "open" ? 1000 : 100)
        ? [`300 nodes: ${step} took ${worst} ms`]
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

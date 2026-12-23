/**
 * Screenshots of the built app's demo world, for judging the design: every
 * main page, plus the menus, dialogs and dark corners a page opens. It serves
 * `app/dist/` itself, so run `bun run build` first.
 *
 *   bun scripts/shots.ts <folder> [--size 1440x900] [--only home,scene] [--theme light|dark]
 *
 * Each page is loaded fresh, so a shot never depends on the one before it.
 * It exits non-zero when a page scrolls sideways or throws, or when opening
 * something beside the prose moves the prose (`still`).
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { type Chrome, openChrome, serveApp, sleep } from "./chrome";

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    size: { type: "string", default: "1440x900" },
    only: { type: "string" },
    theme: { type: "string" },
  },
});
const folder = positionals[0];
if (!folder) {
  console.error("Name a folder: bun scripts/shots.ts <folder>");
  process.exit(2);
}
const [width = 1440, height = 900] = values.size.split("x").map(Number);

interface Shot {
  readonly name: string;
  /** The hash route, and any extra query beside `?demo`. */
  readonly at: string;
  readonly query?: string;
  /** Opens a new, empty world of this browser's own instead of the demo. */
  readonly empty?: true;
  /** JavaScript run in the page before the shot; may be async. */
  readonly act?: string;
  /** The prose mustn't move by a pixel while `act` runs. */
  readonly still?: true;
}

/** Clicks the first visible control whose text or label matches. */
const press = (label: string, event = "click") =>
  `await press(${JSON.stringify(label)}, ${JSON.stringify(event)});`;

/** Opens a document tool from its bar. */
const tool = (name: string) => press(name);

/** Presses a pane control, through the head's "⋯" where that holds it. */
const open = (label: string) =>
  `if ([...document.querySelectorAll(".masthead-controls button")].some((b) => visible(b) && b.textContent.trim().startsWith(${JSON.stringify(label)}))) await press(${JSON.stringify(label)}); else { await press("Page actions"); await press(${JSON.stringify(label)}); }`;

const SHOTS: readonly Shot[] = [
  { name: "home", at: "/overview" },
  { name: "scene", at: "/" },
  { name: "scene-layers", at: "/", query: "&layers=all" },
  {
    name: "scene-layers-menu",
    at: "/",
    act: `${open("Layers")} for (const b of document.querySelectorAll(".layers-row > button[aria-pressed=false]")) b.click(); await wait(400);`,
    still: true,
  },
  {
    name: "scene-request",
    at: "/",
    query: "&generate=send",
    act: `await press("Request");`,
    still: true,
  },
  {
    name: "scene-generate",
    at: "/",
    act: `await caret(0); await wait(900); await press("Prompt"); await wait(500);`,
    still: true,
  },
  { name: "scene-ai", at: "/", query: "&generate=send" },
  {
    name: "scene-caret",
    at: "/",
    act: `await caret(1); for (let i = 0; i < 60 && !document.querySelector(".inline-generate[data-visible=true]"); i++) await wait(50); await wait(300);`,
    still: true,
  },
  {
    name: "scene-selection",
    at: "/",
    act: "await select(1, 4, 60);",
    still: true,
  },
  {
    name: "scene-menu",
    at: "/",
    act: `await press("Scene actions");`,
    still: true,
  },
  {
    name: "scene-count",
    at: "/",
    act: `document.querySelector(".writing-count summary").click();`,
    still: true,
  },
  { name: "split", at: "/", query: "&split" },
  { name: "outline-tool", at: "/", act: tool("Outline"), still: true },
  {
    name: "outline-beat",
    at: "/",
    act: `${tool("Outline")} await press("Add beat");`,
    still: true,
  },
  {
    name: "outline-branch",
    at: "/",
    act: `await select(1, 4, 60); await press("Branch"); await wait(300);`,
  },
  { name: "write-tool", at: "/", act: tool("Write"), still: true },
  {
    name: "write-selection",
    at: "/",
    act: `await select(1, 4, 60); await press("Rewrite"); await wait(300);`,
    still: true,
  },
  {
    name: "write-draft",
    at: "/",
    act: `await select(1, 4, 60); await press("Rewrite"); await wait(300); document.querySelector(".writing-actions .button-primary").click(); await wait(2500);`,
    still: true,
  },
  { name: "links-tool", at: "/", act: tool("Links"), still: true },
  {
    name: "links-cite",
    at: "/",
    act: `await select(1, 4, 60); await press("Cite"); await wait(300);`,
    still: true,
  },
  { name: "bookkeeping-tool", at: "/", act: tool("Bookkeeping"), still: true },
  {
    name: "article-tool",
    at: "/world?at=actor:ardelia",
    act: tool("Outline"),
    still: true,
  },
  { name: "talk", at: "/talk" },
  { name: "topics", at: "/topics" },
  { name: "scratchpad", at: "/scratchpad" },
  { name: "trash", at: "/trash" },
  { name: "settings", at: "/settings" },
  { name: "settings-models", at: "/settings?section=models" },
  { name: "cast", at: "/world?at=cast" },
  { name: "timeline", at: "/world?at=timeline" },
  { name: "questions", at: "/world?at=questions" },
  { name: "contradictions", at: "/world?at=contradictions" },
  { name: "scene-order", at: "/world?at=reader-order" },
  { name: "article", at: "/world?at=actor:ardelia" },
  { name: "scene-record", at: "/world?at=scene:scene-4-2" },
  { name: "book", at: "/book?id=ninefold%3Abook-one" },
  { name: "chapter", at: "/chapter?id=ninefold%3Achapter-IV" },
  { name: "empty-home", at: "/overview", empty: true },
  { name: "versions", at: "/overview", empty: true, act: press("Versions") },
  {
    name: "worlds",
    at: "/overview",
    empty: true,
    act: `const b = document.querySelector(".rail-brand button:not(.sidebar-collapse)"); b?.click();`,
  },
  {
    name: "tree",
    at: "/overview",
    empty: true,
    act: `const b = document.querySelector("#sidebar-trees button"); b?.click();`,
  },
  { name: "find", at: "/overview", act: press("Find") },
  {
    name: "row-menu",
    at: "/overview",
    act: `const r = document.querySelector(".rail .scene-row, .rail [role=treeitem]"); r?.dispatchEvent(new MouseEvent("contextmenu", {bubbles: true, cancelable: true, clientX: 140, clientY: r.getBoundingClientRect().bottom}));`,
  },
];

const HELPERS = `
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const select = async (block, from, to) => {
  const prose = document.querySelector(".prose");
  prose.focus({ preventScroll: true });
  const at = (offset) => {
    const walk = document.createTreeWalker(prose.children[block], NodeFilter.SHOW_TEXT);
    let node = walk.nextNode();
    while (node && (offset > node.length || node.parentElement.closest("[contenteditable=false]"))) {
      if (!node.parentElement.closest("[contenteditable=false]")) offset -= node.length;
      node = walk.nextNode();
    }
    return [node, offset];
  };
  const range = document.createRange();
  range.setStart(...at(from));
  range.setEnd(...at(to));
  const selection = getSelection();
  selection.removeAllRanges();
  selection.addRange(range);
  await wait(300);
};
const caret = (block) => select(block, 4, 4);
const visible = (el) => { const b = el.getBoundingClientRect(); return b.width > 0 && b.height > 0; };
const press = async (label, kind) => {
  for (let i = 0; i < 40; i++) {
    const found = [...document.querySelectorAll("button,a,summary,[role=button],[role=treeitem]")].filter(visible).find((el) => {
      const name = (el.getAttribute("aria-label") ?? "").trim();
      const text = (el.textContent ?? "").trim();
      return (name === label || text === label || text.startsWith(label)) && !el.disabled;
    });
    if (found) {
      found.scrollIntoView({ block: "nearest" });
      if (kind === "contextmenu") { const b = found.getBoundingClientRect(); found.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: b.left + 40, clientY: b.bottom })); }
      else found.click();
      await new Promise((r) => setTimeout(r, 350));
      return;
    }
    await new Promise((r) => setTimeout(r, 50));
  }
  throw new Error("No control: " + label);
};`;

mkdirSync(folder, { recursive: true });
const only = values.only?.split(",");
const wanted = SHOTS.filter((s) => !only || only.includes(s.name));
const server = serveApp();
let failed = false;

/** Where every block of the prose is, and how it breaks. */
const PROSE = `JSON.stringify([...document.querySelectorAll(".prose > *")].map((e) => { const b = e.getBoundingClientRect(); return [b.x, b.y, b.width, b.height]; }))`;

async function take({ page }: Chrome, shot: Shot) {
  const url = `http://127.0.0.1:${server.port}/${shot.empty ? "" : `?demo${shot.query ?? ""}`}#${shot.at}`;
  await page.send("Page.navigate", { url: "about:blank" });
  await page.send("Page.navigate", { url });
  await page.until(
    `document.querySelector(".workspace .pane") !== null`,
    `${shot.name} to open`,
  );
  await page.evaluate("document.fonts.ready.then(() => true)");
  await sleep(shot.query?.includes("generate") ? 2500 : 500);
  // Text still streaming in moves what is under it, and that is right.
  if (shot.query?.includes("generate"))
    await page.until(
      `document.querySelector(".ai-segment[data-status=generating]") === null`,
      "the text to be written",
    );
  const before = shot.still ? await page.evaluate(PROSE) : null;
  if (shot.act)
    await page.evaluate(`(async () => { ${HELPERS} ${shot.act} })()`);
  await sleep(250);
  const wide = await page.evaluate(
    "document.documentElement.scrollWidth - document.documentElement.clientWidth",
  );
  if (typeof wide === "number" && wide > 0)
    throw new Error(`the page scrolls ${wide}px sideways`);
  const { result } = (await page.send("Page.captureScreenshot", {
    format: "png",
  })) as { result: { data: string } };
  writeFileSync(
    join(folder as string, `${shot.name}.png`),
    Buffer.from(result.data, "base64"),
  );
  if (shot.still) {
    if (before === "[]") throw new Error("there is no prose to watch");
    const after = await page.evaluate(PROSE);
    if (after !== before)
      throw new Error(`the prose moved: ${before} to ${after}`);
  }
}

/** One Chrome working through its share of the shots. */
async function worker(queue: Shot[]) {
  const chrome = await openChrome("about:blank", `${width},${height}`);
  try {
    await chrome.page.send("Emulation.setDeviceMetricsOverride", {
      width,
      height,
      deviceScaleFactor: 1,
      mobile: false,
    });
    // Three Chromes can't all have the window focus, and without it no focus
    // event fires: what shows at the caret never would.
    await chrome.page.send("Emulation.setFocusEmulationEnabled", {
      enabled: true,
    });
    if (values.theme)
      await chrome.page.send("Emulation.setEmulatedMedia", {
        features: [{ name: "prefers-color-scheme", value: values.theme }],
      });
    for (let shot = queue.shift(); shot; shot = queue.shift()) {
      try {
        await take(chrome, shot);
      } catch (cause) {
        failed = true;
        console.error(`${shot.name}: ${String(cause).slice(0, 600)}`);
      }
    }
  } finally {
    await chrome.close();
  }
}

const queue = [...wanted];
await Promise.all([worker(queue), worker(queue), worker(queue)]);
server.stop(true);
console.log(`${wanted.length} shots in ${folder}`);
process.exit(failed ? 1 : 0);

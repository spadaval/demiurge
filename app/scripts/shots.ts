/**
 * Screenshots of the built app's demo world, for judging the design: every
 * main page, plus the menus, dialogs and dark corners a page opens. It serves
 * `app/dist/` itself, so run `bun run build` first.
 *
 *   bun scripts/shots.ts <folder> [--size 1440x900] [--only home,scene] [--theme light|dark] [--touch]
 *
 * Each page is loaded fresh, so a shot never depends on the one before it.
 * It exits non-zero when a page scrolls sideways or throws.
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
    touch: { type: "boolean", default: false },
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
}

/** Clicks the first visible control whose text or label matches. */
const press = (label: string, event = "click") =>
  `await press(${JSON.stringify(label)}, ${JSON.stringify(event)});`;

/** Opens the drawer where the sidebar is one. */
const SIDEBAR = `if (!visible(document.querySelector(".rail")) || getComputedStyle(document.querySelector(".rail")).visibility === "hidden") { document.querySelector(".rail-toggle").click(); await new Promise((r) => setTimeout(r, 300)); }`;

/** Opens the menu of the first sidebar row whose key starts this way. */
const menuOn = (key: string) => `await menuOn(${JSON.stringify(key)});`;

const SHOTS: readonly Shot[] = [
  { name: "home", at: "/overview" },
  { name: "scene", at: "/" },
  { name: "scene-layers", at: "/", query: "&layers=all" },
  { name: "scene-layers-menu", at: "/", act: press("Layers") },
  { name: "scene-generate", at: "/", query: "&generate=request" },
  { name: "scene-ai", at: "/", query: "&generate=send" },
  { name: "split", at: "/", query: "&split" },
  { name: "outline-tool", at: "/", act: press("Outline & versions") },
  { name: "write-tool", at: "/", act: press("Write & revise") },
  { name: "links-tool", at: "/", act: press("Links & citations") },
  { name: "bookkeeping-tool", at: "/", act: press("Bookkeeping") },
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
    name: "world-menu",
    at: "/overview",
    empty: true,
    act: SIDEBAR + press("Switch worlds"),
  },
  {
    name: "worlds",
    at: "/overview",
    empty: true,
    act: SIDEBAR + press("Switch worlds") + press("Manage worlds…"),
  },
  {
    name: "world-actions",
    at: "/overview",
    empty: true,
    act:
      SIDEBAR +
      press("Switch worlds") +
      press("Manage worlds…") +
      press("Actions for"),
  },
  {
    name: "tree",
    at: "/overview",
    empty: true,
    act: SIDEBAR + press("New story tree"),
  },
  { name: "find", at: "/overview", act: press("Find") },
  // The sidebar: its menus, a name being edited, and its far end.
  { name: "sidebar", at: "/overview", act: SIDEBAR },
  { name: "scene-row-menu", at: "/", act: SIDEBAR + menuOn("scene:") },
  { name: "chapter-row-menu", at: "/", act: SIDEBAR + menuOn("chapter:") },
  { name: "book-row-menu", at: "/", act: SIDEBAR + menuOn("book:") },
  { name: "folder-row-menu", at: "/", act: SIDEBAR + menuOn("folder:") },
  {
    name: "move-to-chapter",
    at: "/",
    act: SIDEBAR + menuOn("scene:") + press("Move to chapter"),
  },
  {
    name: "manuscript-add",
    at: "/",
    act: SIDEBAR + press("New in Manuscript"),
  },
  { name: "world-add", at: "/", act: SIDEBAR + press("New in World") },
  {
    name: "rename",
    at: "/",
    act: SIDEBAR + menuOn("chapter:") + press("Rename"),
  },
  {
    name: "delete-chapter",
    at: "/",
    act: SIDEBAR + menuOn("chapter:") + press("Delete chapter…"),
  },
  {
    name: "deleted-chapter",
    at: "/",
    act:
      SIDEBAR +
      menuOn("chapter:") +
      press("Delete chapter…") +
      press("Delete chapter"),
  },
  {
    name: "sidebar-world",
    at: "/world?at=actor:ardelia",
    act: `${SIDEBAR} const s = document.querySelector(".rail-sections"); s.scrollTop = document.querySelector("#sidebar-world").offsetTop + 160;`,
  },
  {
    name: "sidebar-end",
    at: "/world?at=questions",
    act: `${SIDEBAR} const s = document.querySelector(".rail-sections"); s.scrollTop = s.scrollHeight;`,
  },
  {
    name: "sidebar-folded",
    at: "/overview",
    act: `${SIDEBAR} ${press("Manuscript")} ${press("World")}`,
  },
];

const HELPERS = `
const visible = (el) => { const b = el.getBoundingClientRect(); return b.width > 0 && b.height > 0; };
const press = async (label, kind) => {
  for (let i = 0; i < 40; i++) {
    const found = [...document.querySelectorAll("button,a,summary,[role=button],[role=menuitem]")].filter(visible).find((el) => {
      const name = (el.getAttribute("aria-label") ?? "").trim();
      const text = (el.textContent ?? "").trim();
      return (name === label || name.startsWith(label + " ") || name.startsWith(label + ",") || text === label || text.startsWith(label)) && !el.disabled;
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
};
const menuOn = async (key) => {
  const row = [...document.querySelectorAll("[data-row]")].find((r) => r.dataset.row.startsWith(key));
  row.scrollIntoView({ block: "center" });
  await new Promise((r) => setTimeout(r, 100));
  const b = row.getBoundingClientRect();
  row.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: b.left + 96, clientY: b.bottom }));
  await new Promise((r) => setTimeout(r, 200));
};`;

mkdirSync(folder, { recursive: true });
const only = values.only?.split(",");
const wanted = SHOTS.filter((s) => !only || only.includes(s.name));
const server = serveApp();
let failed = false;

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
    // A finger for a pointer, so the 44px targets show.
    if (values.touch)
      await chrome.page.send("Emulation.setTouchEmulationEnabled", {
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
        console.error(`${shot.name}: ${String(cause).slice(0, 300)}`);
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

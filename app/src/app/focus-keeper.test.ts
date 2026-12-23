import { afterEach, beforeEach, expect, test } from "bun:test";
import { focusOnOpen, keepFocus } from "./focus-keeper";

let stop: () => void;
beforeEach(() => {
  document.body.innerHTML = `
    <div class="page">
      <div id="sheet">
        <button id="before">Before</button>
        <form><input id="field"><button id="save">Save</button></form>
        <button id="after">After</button>
      </div>
    </div>
    <aside><button id="outside">Outside</button></aside>`;
  stop = keepFocus();
});
afterEach(() => {
  stop();
  document.body.innerHTML = "";
});

const get = (id: string) => {
  const found = document.getElementById(id);
  if (!found) throw new Error(`no #${id}`);
  return found;
};
const focused = () => document.activeElement?.id;
const settle = () => new Promise((resolve) => setTimeout(resolve, 120));

test("focus goes to the control after what was removed, or the last one before it", async () => {
  get("save").focus();
  document.querySelector("form")?.remove();
  await settle();
  expect(focused()).toBe("after");
  get("after").remove();
  await settle();
  expect(focused()).toBe("before");
});

test("it leaves alone a focus someone else chose, and a page that is gone", async () => {
  get("save").focus();
  document.querySelector("form")?.remove();
  get("outside").focus();
  await settle();
  expect(focused()).toBe("outside");

  get("after").focus();
  document.querySelector(".page")?.remove();
  await settle();
  expect(focused()).not.toBe("outside");
});

test("focus the writer let go of is not taken back", async () => {
  get("save").focus();
  get("save").blur();
  await settle();
  document.querySelector("form")?.remove();
  await settle();
  expect(focused()).toBeFalsy();
});

test("a field opening in another pane leaves the caret where the writer is", () => {
  const field = get("field");
  get("outside").focus();
  const pane = field.closest(".page");
  pane?.classList.add("pane");
  pane?.setAttribute("data-focused", "false");
  focusOnOpen(field);
  expect(focused()).toBe("outside");
  pane?.setAttribute("data-focused", "true");
  focusOnOpen(field);
  expect(focused()).toBe("field");
});

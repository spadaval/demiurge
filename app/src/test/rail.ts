/** The sidebar's rows and menus, as a test reads and uses them. */
import { act } from "react";

export const railRows = (view: ParentNode): HTMLElement[] => [
  ...view.querySelectorAll<HTMLElement>(".rail-row"),
];

/** Rows as lines, two spaces a level; a folded one with contents ends in "+". */
export function railLines(view: ParentNode, tree?: string): string[] {
  const scope =
    tree === undefined
      ? view
      : (view.querySelector(`[role=tree][aria-label="${tree}"]`) ?? null);
  if (!scope) return [];
  return railRows(scope).map((row) => {
    const folded =
      row.getAttribute("aria-expanded") === "false" &&
      row.querySelector(".rail-count");
    return `${"  ".repeat(Number(row.getAttribute("aria-level")) - 1)}${row.getAttribute("aria-label")}${folded ? " +" : ""}`;
  });
}

/** Switches the sidebar to its Manuscript or its World, as a click does. */
export const showHalf = (view: ParentNode, half: "Manuscript" | "World") =>
  act(async () =>
    view
      .querySelector<HTMLInputElement>(
        `.rail-mode input[value="${half.toLowerCase()}"]`,
      )
      ?.click(),
  );

/** Opens the group the unused starter folders wait in. */
export async function showEmptyFolders(view: ParentNode) {
  await showHalf(view, "World");
  const group = view.querySelector('[data-row="container:empty-folders"]');
  if (group?.getAttribute("aria-expanded") === "false")
    await act(async () =>
      group.querySelector<HTMLElement>(".rail-fold")?.click(),
    );
}

/** The row with this accessible name: "2.1 Storm" for a numbered scene. */
export function railRow(view: ParentNode, name: string): HTMLElement {
  const found = railRows(view).find(
    (row) => row.getAttribute("aria-label") === name,
  );
  if (!found)
    throw new Error(`No row ${name} in: ${railLines(view).join(" | ")}`);
  return found;
}

export const clickRow = (view: ParentNode, name: string) =>
  act(async () =>
    railRow(view, name).querySelector<HTMLElement>("a.rail-link")?.click(),
  );

export const foldRow = (view: ParentNode, name: string) =>
  act(async () =>
    railRow(view, name).querySelector<HTMLElement>(".rail-fold")?.click(),
  );

export const menuLabels = (): string[] =>
  [...document.querySelectorAll(".menu .menu-label")].map(
    (label) => label.textContent ?? "",
  );

export async function chooseMenuItem(...path: string[]) {
  for (const label of path) {
    const item = [
      ...document.querySelectorAll<HTMLButtonElement>(".menu .menu-item"),
    ].find((i) => i.querySelector(".menu-label")?.textContent === label);
    if (!item)
      throw new Error(`No ${label} in the menu: ${menuLabels().join(" | ")}`);
    await act(async () => item.click());
  }
}

/** Opens a row's "⋯", or what `label` names, and chooses down `path`. */
export async function rowMenu(
  view: ParentNode,
  name: string,
  ...path: string[]
) {
  await openMenu(railRow(view, name), "Actions for");
  await chooseMenuItem(...path);
}

export async function openMenu(scope: ParentNode, label: string) {
  const control = [...scope.querySelectorAll<HTMLButtonElement>("button")].find(
    (b) =>
      (b.getAttribute("aria-label") ?? b.textContent ?? "").startsWith(label),
  );
  if (!control) throw new Error(`No control ${label}`);
  await act(async () => control.click());
}

export const press = (
  element: Element,
  key: string,
  init: KeyboardEventInit = {},
) =>
  act(async () => {
    element.dispatchEvent(
      new KeyboardEvent("keydown", {
        key,
        bubbles: true,
        cancelable: true,
        ...init,
      }),
    );
  });

/** Types a name into the row being renamed, and presses Enter. */
export async function nameRow(view: ParentNode, name: string) {
  const field = view.querySelector<HTMLInputElement>(".rail .inline-rename");
  if (!field) throw new Error("No row is being renamed");
  await act(async () => {
    Object.getOwnPropertyDescriptor(
      HTMLInputElement.prototype,
      "value",
    )?.set?.call(field, name);
    field.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await press(field, "Enter");
}

/** One drag event. `at` is how far down the element the pointer is. */
export async function dragEvent(node: Element, type: string, at = 0.5) {
  const event = new MouseEvent(type, {
    bubbles: true,
    cancelable: true,
    clientY: at * 100,
  });
  Object.defineProperty(event, "dataTransfer", { value: new DataTransfer() });
  // happy-dom lays nothing out: give what it lands on a height.
  const measure = node.getBoundingClientRect;
  node.getBoundingClientRect = () => new DOMRect(0, 0, 100, 100);
  await act(async () => {
    node.dispatchEvent(event);
  });
  node.getBoundingClientRect = measure;
  return event.defaultPrevented;
}

/** Drags one element onto another; false when it isn't accepted there. */
export async function dragOnto(source: Element, target: Element, at = 0.5) {
  await dragEvent(source, "dragstart");
  const accepted = await dragEvent(target, "dragover", at);
  if (accepted) await dragEvent(target, "drop", at);
  await dragEvent(source, "dragend");
  return accepted;
}

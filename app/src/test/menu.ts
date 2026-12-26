import { act } from "react";

/** Opens the menu of the control labelled `opener` and chooses `item`,
 * after what happens `meanwhile`, with the menu open. */
export async function pickMenu(
  view: ParentNode,
  opener: string,
  item: string,
  meanwhile?: () => Promise<void>,
): Promise<void> {
  const control = view.querySelector<HTMLElement>(
    `[aria-haspopup="menu"][aria-label=${JSON.stringify(opener)}]`,
  );
  if (!control) throw new Error(`No menu labelled ${opener}`);
  await act(async () => control.click());
  await meanwhile?.();
  const rows = [
    ...document.querySelectorAll<HTMLElement>('.menu [role^="menuitem"]'),
  ];
  const row = rows.find(
    (r) => r.querySelector(".menu-label")?.textContent === item,
  );
  if (!row)
    throw new Error(
      `No ${item} in ${opener}: ${rows.map((r) => r.textContent).join(", ")}`,
    );
  await act(async () => row.click());
}

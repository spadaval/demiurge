import { Link } from "@tanstack/react-router";
import type { ReactNode } from "react";
import { useServices } from "./hooks";
import { useRowRename } from "./inline-rename";
import {
  MenuButton,
  type MenuItem,
  menuItems,
  SEPARATOR,
  useMenu,
} from "./menu";
import { type ObjectTarget, useObjectMenu } from "./object-menus";
import { useRow } from "./row";
import { tabRoute } from "./tab-routes";

type Named = Exclude<ObjectTarget, { kind: "tree" | "topic" }>;

/**
 * One thing in a page's list. Its name opens it; right-click, the Menu key
 * and "⋯" open the menu it has everywhere, and it answers that menu's keys.
 */
export function ObjectRow({
  tab,
  target,
  name,
  lead,
  note,
  detail,
  items = [],
  action,
  strong = false,
  quiet = false,
  problem,
}: {
  tab: string;
  /** Without one the row only opens: a loose draft has no menu yet. */
  target?: Named | undefined;
  name: string;
  /** An icon or a number before the name. */
  lead?: ReactNode;
  /** One line under the name. */
  note?: ReactNode;
  /** Quiet words at the right. */
  detail?: ReactNode;
  /** What this list adds above the thing's own menu. */
  items?: readonly MenuItem[];
  /** A control that takes the detail's place while the row is in use. */
  action?: ReactNode;
  strong?: boolean;
  quiet?: boolean;
  problem?: string | null;
}) {
  const { workspace } = useServices();
  const rename = useRowRename(target);
  const menuOf = useObjectMenu();
  const menu = useMenu();
  const renames = target !== undefined && !workspace.readOnly;
  const list = () =>
    target
      ? menuItems(
          ...items,
          items.length > 0 && SEPARATOR,
          ...menuOf(target, {
            at: "row",
            ...(renames ? { rename: rename.start } : {}),
          }),
        )
      : items;
  const context = menu.context(name, list);
  const { onKeyDown, ...row } = useRow<HTMLDivElement>(
    target,
    renames && !rename.renaming ? rename.start : undefined,
  );
  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: a second way to the menu its own button opens
    <div
      {...row}
      className="object-row"
      data-strong={strong || undefined}
      data-quiet={quiet || undefined}
      data-open={menu.isOpen || undefined}
      onContextMenu={context.onContextMenu}
      onKeyDown={(event) => {
        onKeyDown(event);
        if (!event.defaultPrevented) context.onKeyDown(event);
      }}
    >
      {lead !== undefined && <span className="object-lead">{lead}</span>}
      <div className="object-name">
        {rename.renaming ? (
          rename.field(name)
        ) : (
          <Link {...tabRoute(tab)}>
            <span>{name}</span>
          </Link>
        )}
        {note && <p>{note}</p>}
        {problem && (
          <p className="object-problem" role="alert">
            {problem}
          </p>
        )}
      </div>
      {detail !== undefined && <span className="object-detail">{detail}</span>}
      {action && <span className="object-action">{action}</span>}
      {target && <MenuButton label={`Actions for ${name}`} items={list} />}
      {menu.node}
    </div>
  );
}

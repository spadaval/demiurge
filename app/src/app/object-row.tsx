import { Link } from "@tanstack/react-router";
import { type ReactNode, useState } from "react";
import type { StoryCommand } from "~/story/commands";
import { describeCommandError, describeStorageError } from "./environment";
import { useServices } from "./hooks";
import { InlineRename } from "./inline-rename";
import {
  MenuButton,
  type MenuItem,
  menuItems,
  SEPARATOR,
  useMenu,
} from "./menu";
import { type ObjectTarget, useObjectMenu } from "./object-menus";
import { tabRoute } from "./tab-routes";

type Named = Exclude<ObjectTarget, { kind: "tree" | "topic" }>;

/** Saves a name typed on a row; resolves to why it was refused, or null. */
function useRename() {
  const { bible, manuscript } = useServices();
  return async (target: Named, name: string): Promise<string | null> => {
    if (target.kind === "article") {
      const { ref } = target;
      if (
        ref.kind !== "actor" &&
        ref.kind !== "object" &&
        ref.kind !== "entity"
      )
        return "This can’t be renamed here.";
      const result = await manuscript.renameArticle(
        { kind: ref.kind, id: ref.id },
        name,
      );
      return result.isErr() ? describeCommandError(result.error) : null;
    }
    const { id } = target;
    const command: StoryCommand =
      target.kind === "book"
        ? { type: "updateBook", id, title: name }
        : target.kind === "chapter"
          ? { type: "updateChapter", id, title: name }
          : target.kind === "scene"
            ? { type: "updateScene", id, title: name }
            : { type: "renameFolder", id, name };
    const result = await bible.execute(command);
    if (result.isErr())
      return "message" in result.error
        ? result.error.message
        : describeStorageError(result.error);
    await bible.refresh();
    return null;
  };
}

/**
 * One thing in a page's list. Its name opens it; right-click, the Menu key
 * and "⋯" open the menu it has everywhere, and F2 renames it in place.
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
  const menuOf = useObjectMenu();
  const rename = useRename();
  const menu = useMenu();
  const [renaming, setRenaming] = useState(false);
  const renames = target !== undefined && !workspace.readOnly;
  const list = () =>
    target
      ? menuItems(
          ...items,
          items.length > 0 && SEPARATOR,
          ...menuOf(target, {
            at: "row",
            ...(renames ? { rename: () => setRenaming(true) } : {}),
          }),
        )
      : items;
  const context = menu.context(name, list);
  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: a second way to the menu its own button opens
    <div
      className="object-row"
      data-strong={strong || undefined}
      data-quiet={quiet || undefined}
      data-open={menu.isOpen || undefined}
      onContextMenu={context.onContextMenu}
      onKeyDown={(event) => {
        if (event.key === "F2" && renames && !renaming) {
          event.preventDefault();
          setRenaming(true);
          return;
        }
        context.onKeyDown(event);
      }}
    >
      {lead !== undefined && <span className="object-lead">{lead}</span>}
      <div className="object-name">
        {renaming && target ? (
          <InlineRename
            name={name}
            label={`Name of ${name}`}
            onSave={(next) => rename(target, next)}
            onClose={() => setRenaming(false)}
          />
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
      {detail !== undefined && (
        <span className="object-detail" data-swaps={!!action || undefined}>
          {detail}
        </span>
      )}
      {action && <span className="object-action">{action}</span>}
      {target && <MenuButton label={`Actions for ${name}`} items={list} />}
      {menu.node}
    </div>
  );
}

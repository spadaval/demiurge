/**
 * "Open to the side" (DESIGN.md, Sheets, "Following references"), as the
 * sheets inside a pane reach it. The shell knows whether there is room for
 * another pane and provides the command; each pane says which pane it is.
 */

import { createContext, use } from "react";
import { useWorkspace } from "./hooks";

export interface Beside {
  /** There is a pane to the side, or room for one. */
  readonly side: boolean;
  /**
   * Opens `tab` beside pane `paneId` (`openToSide`), or with `same`, in that
   * pane itself.
   */
  open(
    tab: string,
    options: { readonly paneId?: string; readonly same?: boolean },
  ): void;
}

export const BesideContext = createContext<Beside | null>(null);

/**
 * The pane a sheet is shown in. Undefined where the panes show merged into
 * one strip, or outside the shell.
 */
export const PaneIdContext = createContext<string | undefined>(undefined);

/**
 * Opens a tab beside the pane this sheet is in, or with `same`, in it.
 * Outside the shell (a sheet rendered alone), it opens in the focused pane.
 */
export function useOpenBeside(): (tab: string, same?: boolean) => void {
  const beside = use(BesideContext);
  const paneId = use(PaneIdContext);
  const workspace = useWorkspace();
  return (tab, same = false) => {
    if (beside === null) {
      workspace.commands.showTab(tab);
      return;
    }
    beside.open(tab, { ...(paneId !== undefined ? { paneId } : {}), same });
  };
}

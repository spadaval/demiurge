import {
  BookOpen,
  CircleHelp,
  FileText,
  Folder,
  House,
  ListOrdered,
  ListTree,
  MessagesSquare,
  Settings2,
  Split,
  Timer,
  Trash2,
  Users,
} from "lucide-react";
import { isSheetTab, SCRATCHPAD_TAB } from "~/workspace/tabs";
import { type InspectorView, parseAt } from "./inspector-model";
import {
  containerOfTab,
  folderOfTab,
  OVERVIEW_TAB,
  SETTINGS_TAB,
  TRASH_TAB,
  treeOfTab,
  worldTabAt,
} from "./tab-routes";
export const viewIcons = {
  cast: Users,
  "reader-order": ListOrdered,
  questions: CircleHelp,
  contradictions: Split,
  timeline: Timer,
} satisfies Record<InspectorView, typeof Users>;

export function TabIcon({ tab }: { tab: string }) {
  if (folderOfTab(tab) !== null) return <Folder size={16} aria-hidden="true" />;
  if (treeOfTab(tab) !== null) return <ListTree size={16} aria-hidden="true" />;
  const container = containerOfTab(tab);
  if (container) {
    const Icon = container.kind === "book" ? BookOpen : ListOrdered;
    return <Icon size={16} aria-hidden="true" />;
  }
  const at = worldTabAt(tab);
  const page = at === null ? null : parseAt(at);
  const Icon =
    tab === SETTINGS_TAB
      ? Settings2
      : tab === TRASH_TAB
        ? Trash2
        : tab === OVERVIEW_TAB
          ? House
          : page?.kind === "view"
            ? viewIcons[page.view]
            : page
              ? BookOpen
              : tab === SCRATCHPAD_TAB
                ? FileText
                : isSheetTab(tab)
                  ? MessagesSquare
                  : FileText;
  return <Icon size={16} aria-hidden="true" />;
}

/** The open book and its north star. */
export function Emblem({ size = 20 }: { size?: number }) {
  return (
    <svg
      className="emblem"
      width={size}
      height={size}
      viewBox="0 0 40 40"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.4"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path
        d="M20 3Q21 13 29 14Q21 15 20 26Q19 15 11 14Q19 13 20 3Z"
        fill="currentColor"
      />
      <path d="M4 21Q14 21 20 31Q26 21 36 21V31Q26 31 20 36Q14 31 4 31ZM20 31V36M8 21V17Q12 17 16 21M32 21V17Q28 17 24 21" />
      <path d="M9 6v6M6 9h6M31 7v4M29 9h4" />
    </svg>
  );
}

/** An astronomical dial with a different instrument for each empty report. */
export function ReportMark({ view }: { view: InspectorView }) {
  if (view === "cast") return <div className="nightscape" aria-hidden="true" />;
  const Icon = viewIcons[view];
  return (
    <svg
      className="report-mark"
      width="396"
      height="184"
      viewBox="0 0 396 184"
      fill="none"
      stroke="currentColor"
      aria-hidden="true"
    >
      <g opacity=".6">
        <path d="M17 92H379M198 3V181M141 35L255 149M255 35 141 149" />
        <ellipse
          cx="198"
          cy="92"
          rx="148"
          ry="36"
          transform="rotate(14 198 92)"
        />
        <ellipse
          cx="198"
          cy="92"
          rx="148"
          ry="36"
          transform="rotate(-14 198 92)"
        />
        <circle cx="198" cy="92" r="74" />
        <circle cx="198" cy="92" r="69" strokeDasharray="1 5" strokeWidth="5" />
        <circle cx="198" cy="92" r="60" fill="var(--ground)" />
      </g>
      <circle
        cx="198"
        cy="92"
        r="49"
        fill="var(--raised)"
        stroke="var(--accent)"
      />
      <Icon x="174" y="68" size={48} color="var(--accent)" strokeWidth="1.2" />
      <path
        fill="currentColor"
        d="m198 7 3 8 8 3-8 3-3 8-3-8-8-3 8-3Zm0 150 3 7 7 2-7 2-3 7-3-7-7-2 7-2Zm-107-46 4 9 8 2-8 3-4 9-3-9-8-3 8-2ZM306 46l3 8 7 2-7 3-3 8-3-8-7-3 7-2Z"
      />
      <circle cx="131" cy="42" r="3" fill="var(--brass)" />
      <circle cx="280" cy="138" r="4" fill="var(--ground)" />
    </svg>
  );
}

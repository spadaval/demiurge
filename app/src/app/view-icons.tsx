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

/** An astronomical dial with a different instrument for each empty page. */
export function ReportMark({ view }: { view: InspectorView }) {
  const Icon = viewIcons[view];
  return (
    <svg
      className="report-mark"
      width="128"
      height="128"
      viewBox="0 0 128 128"
      fill="none"
      stroke="currentColor"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <g opacity=".5">
        <ellipse
          cx="64"
          cy="64"
          rx="60"
          ry="17"
          transform="rotate(-24 64 64)"
        />
        <circle cx="64" cy="64" r="44" />
        <circle
          cx="64"
          cy="64"
          r="39"
          strokeDasharray="1 4.1"
          strokeWidth="4"
        />
      </g>
      <circle cx="64" cy="64" r="30" fill="var(--ground)" />
      <Icon x="52" y="52" size={24} strokeWidth="1.25" />
      <path
        fill="currentColor"
        stroke="none"
        d="M64 8l2 10 6 2-6 2-2 10-2-10-6-2 6-2Z"
      />
      <circle cx="118.8" cy="39.6" r="3" fill="currentColor" stroke="none" />
      <circle cx="9.2" cy="88.4" r="2" fill="var(--ground)" />
    </svg>
  );
}

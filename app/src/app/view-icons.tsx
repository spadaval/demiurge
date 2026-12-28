import {
  Atom,
  Bookmark,
  BookOpen,
  CircleHelp,
  Cog,
  FileText,
  Flag,
  Folder,
  Gem,
  History,
  House,
  Info,
  Landmark,
  ListOrdered,
  ListTree,
  type LucideIcon,
  MapPin,
  MessagesSquare,
  NotebookText,
  PawPrint,
  Scale,
  Sparkles,
  Spline,
  Split,
  StickyNote,
  Tag,
  Target,
  Timer,
  Trash2,
  UserRound,
} from "lucide-react";
import type { Ref, Story } from "~/story/story";
import type { ArticleKind } from "~/story/wiki";
import { isSheetTab, SCRATCHPAD_TAB } from "~/workspace/tabs";
import { useServices, useStore } from "./hooks";
import { type InspectorView, parseAt } from "./inspector-model";
import { kindHue } from "./kind-hue";
import {
  containerOfTab,
  folderOfTab,
  historyOfTab,
  OVERVIEW_TAB,
  TRASH_TAB,
  treeOfTab,
  worldTabAt,
} from "./tab-routes";
export const viewIcons = {
  "reader-order": ListOrdered,
  questions: CircleHelp,
  contradictions: Split,
  timeline: Timer,
  etudes: Spline,
  rules: Scale,
} satisfies Record<InspectorView, LucideIcon>;

/** The one icon each kind of thing has, wherever it shows. */
export const thingIcons = {
  book: BookOpen,
  chapter: Bookmark,
  scene: FileText,
  article: NotebookText,
  folder: Folder,
  tree: ListTree,
  discussion: MessagesSquare,
  scratchpad: StickyNote,
  motivation: Target,
  fact: Tag,
} as const;

/** An article's, by its kind, in the kind's colour where it is marked. */
export const kindIcons = {
  person: UserRound,
  organization: Landmark,
  place: MapPin,
  culture: Flag,
  species: PawPrint,
  magic_system: Sparkles,
  natural_law: Atom,
  object: Gem,
  technology: Cog,
  note: NotebookText,
} as const satisfies Record<ArticleKind, LucideIcon>;

/** An article's icon in its kind's colour, as the sidebar has it. */
export function KindIcon({ kind }: { kind: ArticleKind }) {
  const Icon = kindIcons[kind];
  return <Icon size={16} aria-hidden="true" color={kindHue(kind)} />;
}

/** A record takes the icon of the planning page that lists it. */
function recordIcon(kind: Ref["kind"]): LucideIcon {
  switch (kind) {
    case "scene":
      return thingIcons.scene;
    case "actor":
    case "object":
    case "entity":
      return thingIcons.article;
    case "drive":
      return thingIcons.motivation;
    case "event":
    case "count":
      return viewIcons.timeline;
    case "openQuestion":
    case "candidate":
    case "readerQuestion":
      return viewIcons.questions;
    case "rule":
      return viewIcons.rules;
    default:
      return Tag;
  }
}

function tabIcon(tab: string): LucideIcon {
  if (folderOfTab(tab) !== null) return thingIcons.folder;
  if (treeOfTab(tab) !== null) return thingIcons.tree;
  if (historyOfTab(tab) !== null) return History;
  const container = containerOfTab(tab);
  if (container) return thingIcons[container.kind];
  const at = worldTabAt(tab);
  if (at !== null) {
    const page = parseAt(at);
    return page.kind === "view"
      ? viewIcons[page.view]
      : page.kind === "record"
        ? // Its prose has the scene's own icon, and may be the next tab.
          page.ref.kind === "scene"
          ? Info
          : recordIcon(page.ref.kind)
        : page.kind === "people"
          ? thingIcons.folder
          : Tag;
  }
  if (tab === TRASH_TAB) return Trash2;
  if (tab === OVERVIEW_TAB) return House;
  if (tab === SCRATCHPAD_TAB) return thingIcons.scratchpad;
  return isSheetTab(tab) ? thingIcons.discussion : thingIcons.scene;
}

/** The article a tab is about, whether it shows its page or its text. */
function articleKind(story: Story, tab: string): ArticleKind | null {
  const at = worldTabAt(tab);
  const page = at === null ? null : parseAt(at);
  const ref = page?.kind === "record" ? page.ref : null;
  const is = (
    kind: Ref["kind"],
    record: { id: string; documentId?: string },
  ) =>
    ref ? ref.kind === kind && ref.id === record.id : record.documentId === tab;
  return (
    story.actors.find((each) => is("actor", each))?.kind ??
    story.entities.find((each) => is("entity", each))?.kind ??
    (story.objects.some((each) => is("object", each)) ? "object" : null)
  );
}

export function TabIcon({ tab }: { tab: string }) {
  const { bible } = useServices();
  const state = useStore(bible.state);
  const kind = state.kind === "ready" ? articleKind(state.story, tab) : null;
  const Icon = kind ? kindIcons[kind] : tabIcon(tab);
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

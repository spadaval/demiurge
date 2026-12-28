/**
 * What every page of the World tab is built from: the story it reads, the
 * ways it names and links a record, and the one kind of row its lists have.
 */

import { Link } from "@tanstack/react-router";
import { MessageSquare, PenLine } from "lucide-react";
import {
  createContext,
  type HTMLAttributes,
  type MouseEvent,
  type ReactNode,
  useContext,
} from "react";
import type { Contradiction } from "~/story/contradictions";
import { erasOf, eraYearName } from "~/story/eras";
import { formatRef } from "~/story/refs";
import { describePosition } from "~/story/render";
import { numberedScene } from "~/story/scene-numbers";
import {
  type Ref,
  refExists,
  resolveRef,
  type Story,
  WORLD_ENTITY_KIND_WORDS,
} from "~/story/story";
import { refLabel } from "~/story/touches";
import type { Position } from "~/time/timeline";
import { isArticleSubject } from "./article-drafts";
import { useServices, useStore } from "./hooks";
import {
  type InspectorView,
  positionYear,
  scenePosition,
  type TouchList,
} from "./inspector-model";
import type { SceneRow } from "./manuscript";
import {
  MenuButton,
  type MenuItem,
  menuItems,
  SEPARATOR,
  useMenu,
} from "./menu";
import { type ObjectMenuOptions, useObjectMenu } from "./object-menus";
import { linkWords } from "./story-words";

export type InspectorData = {
  readonly story: Story;
  readonly contradictions: readonly Contradiction[];
  readonly sceneNumbers: ReadonlyMap<string, SceneRow>;
};

export const InspectorContext = createContext<InspectorData | null>(null);

export function useInspector(): InspectorData {
  const data = useContext(InspectorContext);
  if (!data) throw new Error("useInspector outside Inspector");
  return data;
}

// ── Words ────────────────────────────────────────────────────────────────

export const plural = (n: number, one: string, many = `${one}s`) =>
  `${n} ${n === 1 ? one : many}`;

export const capital = (text: string) =>
  text.replace(/^./, (c) => c.toUpperCase());

export const event = (id: string): Ref => ({ kind: "event", id });
export const actor = (id: string): Ref => ({ kind: "actor", id });
export const drive = (id: string): Ref => ({ kind: "drive", id });
export { sameRef } from "~/story/story";

const KIND_LABELS: Record<Ref["kind"], string> = {
  actor: "Person",
  drive: "Motivation",
  fact: "Fact",
  readerQuestion: "Reader question",
  event: "Event",
  scene: "Scene",
  openQuestion: "Open question",
  candidate: "Possible answer",
  version: "Account",
  knowledge: "Knowledge",
  object: "Object",
  entity: "Article",
  count: "Quantity",
  beat: "Beat",
  rule: "World rule",
};

export const KIND_GROUPS: Record<Ref["kind"], string> = {
  actor: "People and groups",
  drive: "Motivations",
  fact: "Facts",
  readerQuestion: "Reader questions",
  event: "Events",
  scene: "Scenes",
  openQuestion: "Open questions",
  candidate: "Possible answers",
  version: "Accounts",
  knowledge: "Knowledge",
  object: "Objects",
  entity: "World",
  count: "Quantities",
  beat: "Beats",
  rule: "World rules",
};

/** What kind of record `ref` is, in a word: "Character", "Place", "Object". */
export function articleKindLabel(story: Story, ref: Ref): string {
  if (ref.kind === "entity") {
    const entity = story.entities.find((e) => e.id === ref.id);
    return entity ? WORLD_ENTITY_KIND_WORDS[entity.kind] : KIND_LABELS.entity;
  }
  if (ref.kind !== "actor") return KIND_LABELS[ref.kind];
  return story.actors.find((a) => a.id === ref.id)?.kind === "organization"
    ? "Organization"
    : "Person";
}

/** A record's name as its tab says it: a scene with its position. */
export function recordName(story: Story, ref: Ref): string {
  if (ref.kind === "scene") {
    const scene = story.scenes.find((s) => s.id === ref.id);
    return scene ? numberedScene(story, scene) : refLabel(story, ref);
  }
  return refLabel(story, ref);
}

/** Quoted for a report or a label: a record's name, cut short if long. */
export function quoted(story: Story, ref: Ref): string {
  const label = refLabel(story, ref);
  return `“${label.length > 60 ? `${label.slice(0, 59).trimEnd()}…` : label}”`;
}

// ── References ───────────────────────────────────────────────────────────

/** A link to an inspector view, in the World tab. */
export function ViewLink({
  view,
  children,
  className,
}: {
  view: InspectorView;
  children: ReactNode;
  className?: string;
}) {
  return (
    <Link to="/world" search={{ at: view }} className={className ?? "ref"}>
      {children}
    </Link>
  );
}

/**
 * Set by a page that shows an event beside itself: a plain click on one opens
 * it there, and any other way of following the link still goes to its page.
 */
export const EventBeside = createContext<{
  readonly at: string | null;
  readonly open: (id: string) => void;
} | null>(null);

const isPlainClick = (e: MouseEvent) =>
  e.button === 0 && !(e.metaKey || e.ctrlKey || e.shiftKey || e.altKey);

/**
 * A reference to a record: a scene with prose opens its document tab, and any
 * other record its page in the World tab. A record that no longer exists is
 * plain text marked "(removed)".
 */
export function RecordRef({
  subject,
  children,
  className = "ref",
}: {
  subject: Ref;
  children?: ReactNode;
  /** `row-link` where the whole row is about it. */
  className?: string;
}) {
  const { story } = useInspector();
  const { workspace } = useServices();
  const documents = useStore(workspace.documents);
  const eventBeside = useContext(EventBeside);
  const beside = subject.kind === "event" ? eventBeside : null;
  if (!refExists(story, subject)) {
    // A folded record's ref reads as the record it went to.
    const heir = resolveRef(story, subject);
    if (refExists(story, heir)) {
      return (
        <RecordRef subject={heir} className={className}>
          {children}
        </RecordRef>
      );
    }
    return (
      <span className="ref-removed">{children ?? subject.id} (removed)</span>
    );
  }
  const label = children ?? <RefLabel subject={subject} />;
  const documentId =
    subject.kind === "scene"
      ? story.scenes.find((s) => s.id === subject.id)?.documentId
      : undefined;
  if (documentId !== undefined && documents.some((d) => d.id === documentId)) {
    return (
      <Link to="/doc/$documentId" params={{ documentId }} className={className}>
        {label}
      </Link>
    );
  }
  return (
    <Link
      to="/world"
      search={{ at: formatRef(subject) }}
      className={className}
      {...(beside && {
        "aria-current": beside.at === subject.id ? "true" : undefined,
        onClick: (e: MouseEvent) => {
          if (!isPlainClick(e)) return;
          e.preventDefault();
          beside.open(subject.id);
        },
      })}
    >
      {label}
    </Link>
  );
}

/** A record's label; a scene's with its position in the book. */
export function RefLabel({ subject }: { subject: Ref }) {
  const { story, sceneNumbers } = useInspector();
  if (subject.kind !== "scene") return <>{refLabel(story, subject)}</>;
  return (
    <>
      <span className="num">{sceneNumbers.get(subject.id)?.position}</span>{" "}
      {refLabel(story, subject)}
    </>
  );
}

/** References in a run: "a, b and c". */
export function Refs({ refs }: { refs: readonly Ref[] }) {
  return (
    <>
      {refs.map((ref, i) => (
        <span key={formatRef(ref)}>
          {i === 0 ? "" : i === refs.length - 1 ? " and " : ", "}
          <RecordRef subject={ref} />
        </span>
      ))}
    </>
  );
}

/** A story-time value, in time blue. */
export function TimeValue({ position }: { position: Position }) {
  const { story } = useInspector();
  return <span className="time num">{describePosition(story, position)}</span>;
}

/** The year a scene falls in, if the timeline places it. */
export function SceneYear({ scene }: { scene: string }) {
  const { story } = useInspector();
  const found = story.scenes.find((s) => s.id === scene);
  const time = found && scenePosition(story, found);
  if (!time) return null;
  const year = positionYear(time);
  return (
    <span className="time num">{eraYearName(erasOf(story))(year) ?? year}</span>
  );
}

/** Items joined by middle dots. */
export function Dotted({ items }: { items: readonly ReactNode[] }) {
  const shown = items.filter(
    (item) => item !== null && item !== false && item !== undefined,
  );
  return (
    <>
      {shown.map((item, i) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: items are fixed per line
        <span key={i}>
          {i > 0 && " · "}
          {item}
        </span>
      ))}
    </>
  );
}

/** At which events something began and ended: "joined at The storm". */
export function TurnSpan({
  of: { since, until },
  words: [began, ended],
}: {
  of: { readonly since?: string; readonly until?: string };
  words: readonly [began: string, ended: string];
}) {
  if (since === undefined && until === undefined) return null;
  return (
    <span className="row-note">
      <Dotted
        items={[
          since !== undefined && (
            <>
              {began} at <RecordRef subject={event(since)} />
            </>
          ),
          until !== undefined && (
            <>
              {ended} at <RecordRef subject={event(until)} />
            </>
          ),
        ]}
      />
    </span>
  );
}

// ── Rows ─────────────────────────────────────────────────────────────────

/**
 * What can be done to a record: a scene's and an article's own menu
 * (`./object-menus.tsx`), and for the records only these pages show, the
 * same shape of menu.
 */
export function useRecordMenu(): (
  ref: Ref,
  options: ObjectMenuOptions,
) => readonly MenuItem[] {
  const objectMenu = useObjectMenu();
  const { coAuthor } = useServices();
  return (ref, options) => {
    if (ref.kind === "scene")
      return objectMenu({ kind: "scene", id: ref.id }, options);
    if (isArticleSubject(ref))
      return objectMenu({ kind: "article", ref }, options);
    return menuItems(
      {
        label: "Discuss",
        icon: MessageSquare,
        run: () => coAuthor.discuss({ kind: "record", ref: formatRef(ref) }),
      },
      SEPARATOR,
      options.rename && {
        label: "Edit",
        icon: PenLine,
        run: options.rename,
      },
    );
  };
}

/**
 * A row with its actions: `⋯` at its right on hover and focus, and the same
 * menu on right-click. `actions` are the row's own controls before the `⋯`.
 */
export function ActionRow({
  name,
  items,
  actions,
  children,
  className = "record-row",
  as: Row = "li",
  ...rest
}: {
  /** A `div` where the list's item holds more than the row. */
  as?: "li" | "div";
  /** What the row is about, for the menu's name. */
  name: string;
  items: () => readonly MenuItem[];
  actions?: ReactNode;
  children: ReactNode;
} & HTMLAttributes<HTMLElement>) {
  const menu = useMenu();
  const label = `More actions for ${name}`;
  const context = menu.context(label, items);
  return (
    <Row
      {...rest}
      className={className}
      onContextMenu={context.onContextMenu}
      onKeyDown={(event) => {
        rest.onKeyDown?.(event);
        if (!event.defaultPrevented) context.onKeyDown(event);
      }}
    >
      {children}
      <span className="row-actions">
        {actions}
        <MenuButton label={label} items={items} />
      </span>
      {menu.node}
    </Row>
  );
}

/** The records linked to one, in one direction, by kind: a name, and how. */
export function Touches({ title, list }: { title: string; list: TouchList }) {
  if (list.length === 0) return null;
  const id = `touches-${title.toLowerCase().replaceAll(" ", "-")}`;
  return (
    <section className="touch-section" aria-labelledby={id}>
      <h2 id={id} className="section-title">
        {title}
      </h2>
      <dl className="properties">
        {list.map(({ kind, touches }) => (
          <div key={kind} className="touch-group">
            <dt>{KIND_GROUPS[kind]}</dt>
            <dd>
              <ul className="touch-list">
                {touches.map((t) => (
                  <li key={formatRef(t.ref)}>
                    <RecordRef subject={t.ref} />
                    <span className="row-note">
                      {t.how.map(linkWords).join("; ")}
                    </span>
                  </li>
                ))}
              </ul>
            </dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

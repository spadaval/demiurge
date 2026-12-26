/**
 * The World Timeline: the world's events by era, down a spine that opens in
 * place to the events inside one, or on a wide page in a table. A date is set
 * on the event's own row, and rows are dragged, or moved with Alt and the
 * arrow keys, into the order they happened. Then the quantities that change.
 * It can be narrowed to the events of one Etude. On a wide page an event opens
 * in a panel beside the list
 * (`./event-editor.tsx`); on any other it opens as a page.
 */
import { ArrowDown, ArrowUp, CalendarClock, ChevronRight } from "lucide-react";
import { nanoid } from "platejs";
import {
  type CSSProperties,
  createContext,
  type KeyboardEvent,
  type ReactNode,
  use,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { countSeries, seriesTexts } from "~/story/counts";
import { eraAt, erasOf } from "~/story/eras";
import { etudeTitle } from "~/story/event-changes";
import type { Count, Story } from "~/story/story";
import { refLabel } from "~/story/touches";
import { useBibleEdits } from "./bible-edit";
import { useRowDrag } from "./drag";
import { eventsOfEtude } from "./etudes-model";
import { EventPanel } from "./event-editor";
import { type Forms, useForms } from "./form-drafts";
import { useServices, useStore } from "./hooks";
import type { EventRow } from "./inspector-model";
import {
  ActionRow,
  Dotted,
  EventBeside,
  event,
  plural,
  quoted,
  RecordRef,
  Refs,
  useInspector,
  useRecordMenu,
  ViewLink,
} from "./inspector-parts";
import {
  keys,
  MenuButton,
  type MenuItem,
  menuItems,
  SEPARATOR,
  useMenu,
} from "./menu";
import { usePageAtLeast } from "./page-frame";
import { PlanningPage } from "./planning-page";
import { Segmented } from "./segmented";
import { ErasDialog } from "./timeline-eras";
import {
  coordinate,
  eraSpan,
  eventRelations,
  isReference,
  moment,
  moveEvent,
  RELATION_WORDS,
  type SpineEntry,
  type TimelineGroup,
  type TimelineNode,
  type TimelineReference,
  worldTimeline,
} from "./timeline-model";
import type { TimelineView } from "./timeline-view";
import { WhenButton, WhenForm } from "./timeline-when";
import "./timeline.css";

/** The page width the table needs, and the editor beside the list (DESIGN.md,
 * "Layout"). */
const WIDE = 1080;

/** Deeper events still open, and stand no further in. */
const DEEPEST = 6;

const VIEWS: readonly { value: TimelineView; label: string }[] = [
  { value: "spine", label: "Spine" },
  { value: "table", label: "Table" },
];

/** What every row on the page works with. */
interface Rows {
  readonly forms: Forms;
  /** Opens the form for when an event happens, with the caret in it. */
  date(event: string): void;
  /** Whether this row's form was just asked for. Asking uses it up. */
  asked(event: string): boolean;
  /** The event last opened by hand, which is the one that moves. */
  readonly unfolded: string | null;
  fold(event: string): void;
  /** Opens what an event is inside of and goes to its row. */
  find(reference: TimelineReference): void;
  readonly open: ReadonlySet<string>;
  /** The one in the panel. */
  readonly beside: string | null;
  readonly dnd: ReturnType<typeof useRowDrag<string>>;
  move(event: string, beside: string, after: boolean): void;
  /** What each event is part of, while only an Etude's are listed: the list
   * doesn't show it then, and nothing in it can be moved. */
  readonly parents: ReadonlyMap<string, string> | null;
}
const RowsContext = createContext<Rows | null>(null);

function useRows(): Rows {
  const rows = use(RowsContext);
  if (!rows) throw new Error("useRows outside TimelinePage");
  return rows;
}

export function TimelinePage() {
  const { story, contradictions } = useInspector();
  const { timelineView } = useServices();
  const { writable, pending, arrange } = useBibleEdits();
  const { view, open, beside: kept, etude: chosen } = useStore(timelineView);
  const events = story.timeline.events.length;
  // With no events there is nothing to narrow, and the first one has to show
  // once it is added, so the choice is given up and not only passed over.
  const etude = events === 0 ? null : chosen;
  useEffect(() => {
    if (events === 0 && chosen !== null) timelineView.narrow(null);
  }, [events, chosen, timelineView]);
  const wide = usePageAtLeast(WIDE);
  const forms = useForms("timeline:when");
  const eras = useForms("timeline:eras");
  const editing = eras.open("eras");
  const dnd = useRowDrag<string>();
  const [unfolded, setUnfolded] = useState<string | null>(null);
  const asked = useRef<string | null>(null);
  const timeline = useMemo(
    () =>
      worldTimeline(
        story,
        contradictions,
        etude === null ? null : eventsOfEtude(story, etude),
      ),
    [story, contradictions, etude],
  );
  const narrowed = story.etudes.find(({ id }) => id === etude);
  const listed = narrowed
    ? timeline.spine.reduce((n, { items }) => n + items.length, 0)
    : events;

  // A row that moves is taken out of the page and put back, and the browser
  // drops its focus.
  const held = useRef<HTMLElement | null>(null);
  // biome-ignore lint/correctness/useExhaustiveDependencies: after each new order
  useLayoutEffect(() => {
    if (held.current?.isConnected) held.current.focus();
    held.current = null;
  }, [timeline]);

  // The row is in the page once what it is inside of is open.
  const [sought, setSought] = useState<{ readonly id: string } | null>(null);
  useLayoutEffect(() => {
    if (!sought) return;
    const row = document.querySelector<HTMLElement>(
      `.spine-item[data-event="${CSS.escape(sought.id)}"] .row-link`,
    );
    row?.focus({ preventScroll: true });
    row?.scrollIntoView?.({ block: "center" });
  }, [sought]);

  const beside =
    wide && story.timeline.events.some(({ id }) => id === kept) ? kept : null;
  /** A new one each time an event is opened, which takes focus to it. */
  const [opened, setOpened] = useState<object | null>(null);
  const eventBeside = wide
    ? {
        at: beside,
        open(id: string) {
          timelineView.showBeside(id);
          setOpened({});
        },
      }
    : null;

  const etudes = useMemo(
    () =>
      [...story.etudes].sort((a, b) =>
        etudeTitle(a).localeCompare(etudeTitle(b)),
      ),
    [story],
  );
  const rows: Rows = {
    forms,
    date(id) {
      asked.current = id;
      forms.show(id);
    },
    asked(id) {
      const was = asked.current === id;
      if (was) asked.current = null;
      return was;
    },
    unfolded,
    fold(id) {
      setUnfolded(open.has(id) ? null : id);
      timelineView.toggle(id);
    },
    find({ row, within }) {
      setUnfolded(null);
      timelineView.unfold(within);
      setSought({ id: row.event.id });
    },
    open,
    beside,
    dnd,
    parents: narrowed ? timeline.hierarchy.parents : null,
    move(id, beside, after) {
      if (pending) return;
      const to = { beside, after };
      const plan = moveEvent(story, id, to, () => nanoid(10));
      // Put down where it was.
      if (plan.isOk() && plan.value.length === 0) return;
      const focused = document.activeElement;
      held.current =
        focused instanceof HTMLElement && focused.closest(".spine-item")
          ? focused
          : null;
      void arrange(
        "constrain",
        (now) => moveEvent(now, id, to, () => nanoid(10)),
        `${quoted(story, event(id))} now comes ${after ? "after" : "before"} ${quoted(story, event(beside))}.`,
      ).then((moved) => {
        if (!moved) held.current = null;
      });
    },
  };
  const table = wide && view === "table" && story.timeline.events.length > 0;
  const page = (
    <PlanningPage
      view="timeline"
      empty={story.timeline.events.length === 0 && story.counts.length === 0}
      meta={[
        narrowed
          ? `${listed} of ${plural(events, "event")}`
          : plural(events, "event"),
        story.counts.length > 0 && !narrowed
          ? plural(story.counts.length, "quantity", "quantities")
          : null,
      ]
        .filter(Boolean)
        .join(" · ")}
      adds={!narrowed}
      tools={
        <div className="timeline-tools">
          {story.etudes.length > 0 && events > 0 && (
            <select
              className="property-select timeline-etude"
              aria-label="Etude"
              data-narrowed={narrowed !== undefined || undefined}
              value={narrowed?.id ?? ""}
              onChange={(e) =>
                timelineView.narrow(
                  e.target.value === "" ? null : e.target.value,
                )
              }
            >
              <option value="">All Etudes</option>
              {etudes.map((each) => (
                <option key={each.id} value={each.id}>
                  {etudeTitle(each)}
                </option>
              ))}
            </select>
          )}
          {writable && story.timeline.worldUnit === "year" && (
            <button
              type="button"
              className="button button-ghost"
              onClick={() => eras.show("eras")}
            >
              Eras…
            </button>
          )}
          {wide && (
            <Segmented
              label="Show events as"
              options={VIEWS}
              value={view}
              onChange={timelineView.show}
            />
          )}
        </div>
      }
      after={
        story.counts.length > 0 &&
        !narrowed && (
          <section aria-labelledby="timeline-quantities">
            <h2 id="timeline-quantities" className="section-title">
              Quantities
            </h2>
            <ul className="rows">
              {story.counts.map((c) => (
                <Quantity key={c.id} count={c} />
              ))}
            </ul>
          </section>
        )
      }
    >
      <RowsContext value={rows}>
        <Loops timeline={timeline} />
        {narrowed && listed === 0 && (
          <p className="empty">No events in this Etude yet.</p>
        )}
        {table && listed > 0 ? (
          <EventTable timeline={timeline} />
        ) : (
          timeline.spine.map((group) => (
            <SpineGroup key={group.key} group={group} />
          ))
        )}
      </RowsContext>
      {editing && <ErasDialog form={editing} />}
    </PlanningPage>
  );
  return (
    <EventBeside value={eventBeside}>
      {page}
      {beside !== null && (
        <EventPanel
          id={beside}
          opened={opened}
          close={() => {
            timelineView.showBeside(null);
            document
              .querySelector<HTMLElement>(
                `[data-event="${CSS.escape(beside)}"] .row-link`,
              )
              ?.focus();
          }}
        />
      )}
    </EventBeside>
  );
}

type Timeline = ReturnType<typeof worldTimeline>;

/** Events two devices made part of each other. The list is whole without an
 * answer, so this only says what it did and offers to keep it. */
function Loops({ timeline }: { timeline: Timeline }) {
  const { story } = useInspector();
  const { writable, pending, edit } = useBibleEdits();
  return timeline.hierarchy.problems.map((problem) => {
    if (problem.kind !== "event_cycle") return null;
    const { severed, events: loop } = problem;
    const name = quoted(story, event(severed));
    const others = loop.filter((id) => id !== severed);
    return (
      <div key={severed} className="notice notice-error timeline-loop">
        <p>
          <RecordRef subject={event(severed)} />
          {others.length === 0 ? (
            " is recorded as part of itself"
          ) : (
            <>
              {" and "}
              <Refs refs={others.map(event)} />
              {" are recorded as part of each other"}
            </>
          )}
          , so {name} stands on its own here.
        </p>
        {writable && (
          <button
            type="button"
            className="notice-action"
            disabled={pending}
            onClick={() =>
              void edit(
                { type: "setEventParent", event: severed, parentEventId: null },
                `${name} is part of no other event now.`,
              )
            }
          >
            Keep it on its own
          </button>
        )}
      </div>
    );
  });
}

const titleOf = (group: TimelineGroup<unknown>) =>
  group.kind === "era"
    ? group.era.name
    : group.kind === "unplaced"
      ? "Unplaced"
      : "Outside the eras";

/** With no eras there is only one line of dates, which needs no heading. */
function useHeaded(group: TimelineGroup<unknown>): boolean {
  const { story } = useInspector();
  return group.kind !== "outside" || (story.eraConfig?.eras.length ?? 0) > 0;
}

// ── The spine ────────────────────────────────────────────────────────────

const rowOf = ({ row }: SpineEntry) => row;

function SpineGroup({ group }: { group: TimelineGroup<SpineEntry> }) {
  const { story } = useInspector();
  const id = useId();
  const era = group.kind === "era" ? group.era.id : undefined;
  if (!useHeaded(group))
    return <SpineList entries={group.items} label="Events in order" />;
  const span =
    group.kind === "unplaced" ? null : eraSpan(story, group.items.map(rowOf));
  return (
    <section className="spine-era" aria-labelledby={id}>
      <h2 id={id} className="era-title">
        {titleOf(group)}
        {span && <span className="tabular time"> {span}</span>}
      </h2>
      <SpineList entries={group.items} era={era} />
    </section>
  );
}

function SpineList({
  entries,
  depth = 0,
  era,
  label,
  id,
}: {
  entries: readonly SpineEntry[];
  /** How many events these are inside of. */
  depth?: number;
  /** The era of what they are inside of, for a first date. */
  era?: string | undefined;
  label?: string;
  id?: string;
}) {
  const siblings = entries.flatMap((entry) =>
    isReference(entry) ? [] : entry.row.event.id,
  );
  return (
    <ol
      id={id}
      className="spine"
      aria-label={label}
      style={{ "--depth": Math.min(depth, DEEPEST) } as CSSProperties}
      data-nested={depth > 0 || undefined}
    >
      {entries.map((entry) =>
        isReference(entry) ? (
          <SpineReference key={entry.row.event.id} reference={entry} />
        ) : (
          <SpineItem
            key={entry.row.event.id}
            node={entry}
            siblings={siblings}
            depth={depth}
            era={era}
          />
        ),
      )}
    </ol>
  );
}

/** An event of this era that stands inside one of another. Its own row is
 * there, so this only has its date and the way to it. */
function SpineReference({ reference }: { reference: TimelineReference }) {
  const { story } = useInspector();
  const rows = useRows();
  const { row, within } = reference;
  const name = refLabel(story, event(row.event.id));
  const parent = within.at(-1);
  return (
    <li className="spine-reference">
      <div className="record-row spine-row">
        <span className="event-when">
          {row.position && (
            <span className="tabular time">
              {coordinate(story, row.position)}
            </span>
          )}
        </span>
        <div className="row-body">
          <button
            type="button"
            className="spine-find"
            title="Show it there"
            onClick={() => rows.find(reference)}
          >
            {name}
            {parent !== undefined && (
              <span> inside {refLabel(story, event(parent))}</span>
            )}
          </button>
        </div>
      </div>
    </li>
  );
}

function SpineItem({
  node: { row, nested },
  siblings,
  depth,
  era,
}: {
  node: TimelineNode;
  siblings: readonly string[];
  depth: number;
  era: string | undefined;
}) {
  const { story } = useInspector();
  const { writable } = useBibleEdits();
  const rows = useRows();
  const inside = useId();
  const { id } = row.event;
  const name = refLabel(story, event(id));
  const open = nested.length > 0 && rows.open.has(id);
  /** Among an Etude's events alone, a move would go past others unseen. */
  const movable = writable && rows.parents === null;
  const at = siblings.indexOf(id);
  const step = (by: -1 | 1) => {
    const beside = siblings[at + by];
    return beside === undefined
      ? undefined
      : () => rows.move(id, beside, by === 1);
  };
  const moves: MenuItem[] = [
    {
      label: "Move earlier",
      icon: ArrowUp,
      shortcut: keys("⌥↑", "Alt+↑"),
      disabled: !step(-1),
      run: () => step(-1)?.(),
    },
    {
      label: "Move later",
      icon: ArrowDown,
      shortcut: keys("⌥↓", "Alt+↓"),
      disabled: !step(1),
      run: () => step(1)?.(),
    },
  ];
  const items = useEventItems(row, movable ? moves : []);
  const moving = movable && {
    ...rows.dnd.drag(id),
    onKeyDown(e: KeyboardEvent) {
      const by = e.key === "ArrowUp" ? -1 : e.key === "ArrowDown" ? 1 : null;
      if (!e.altKey || by === null) return;
      e.preventDefault();
      step(by)?.();
    },
  };
  // An event moves among those it stands with. Over any other row nothing is
  // offered, and the row that holds it answers instead.
  const landing =
    movable &&
    rows.dnd.dropOn((source, part) =>
      source === id || !siblings.includes(source)
        ? null
        : {
            hint: part > 0.5 ? "after" : "before",
            run: () => rows.move(source, id, part > 0.5),
          },
    );
  return (
    <li className="spine-item" data-event={id} {...landing}>
      <ActionRow
        as="div"
        name={name}
        items={items}
        className="record-row spine-row"
        data-beside={rows.beside === id || undefined}
        {...moving}
      >
        <When row={row} />
        <div className="row-body">
          <RecordRef subject={event(id)} className="row-link" />
          {nested.length > 0 && (
            <button
              type="button"
              className="spine-fold"
              aria-expanded={open}
              aria-controls={open ? inside : undefined}
              aria-label={`${nested.length} nested in ${name}`}
              onClick={() => rows.fold(id)}
            >
              <ChevronRight size={16} aria-hidden="true" />
              {nested.length} nested
            </button>
          )}
          <EventLine row={row} among={siblings} />
        </div>
      </ActionRow>
      <OpenWhen row={row} era={era} />
      {open && (
        <div
          className="spine-nest"
          data-unfolding={rows.unfolded === id || undefined}
        >
          <SpineList
            id={inside}
            entries={nested}
            depth={depth + 1}
            era={eraOf(story, row) ?? era}
            label={`Inside ${name}`}
          />
        </div>
      )}
    </li>
  );
}

// ── What a row says ──────────────────────────────────────────────────────

/** When it happens, which opens the form that sets it. */
function When({ row: { event: e, position } }: { row: EventRow }) {
  const rows = useRows();
  const form = rows.forms.open(e.id);
  return (
    <span className="event-when">
      <WhenButton
        id={e.id}
        position={position}
        open={form !== null}
        toggle={() => (form ? form.close() : rows.date(e.id))}
      />
    </span>
  );
}

/** The form for when it happens, while it is open. */
function OpenWhen({ row, era }: { row: EventRow; era?: string | undefined }) {
  const { writable } = useBibleEdits();
  const rows = useRows();
  const { story } = useInspector();
  const { id } = row.event;
  const form = rows.forms.open(id);
  if (!writable || !form) return null;
  return (
    <WhenForm
      id={id}
      position={row.position}
      era={era ?? story.eraConfig?.eras[0]?.id}
      form={form}
      focus={() => rows.asked(id)}
    />
  );
}

const eraOf = (story: Story, { position }: EventRow) =>
  position && eraAt(position.start, erasOf(story))?.id;

/** What can be done to an event here, first, and then to any record. */
function useEventItems(row: EventRow, moves: readonly MenuItem[]) {
  const { writable } = useBibleEdits();
  const rows = useRows();
  const menu = useRecordMenu();
  const { id } = row.event;
  return () =>
    menuItems(
      writable && {
        label: row.position ? "Change date" : "Set date",
        icon: CalendarClock,
        run: () => rows.date(id),
      },
      ...(writable ? moves : []),
      SEPARATOR,
      ...menu(event(id), { at: "row" }),
    );
}

const Because = ({ row }: { row: EventRow }) => (
  <Refs refs={row.causes.map(event)} />
);
const InScenes = ({ row }: { row: EventRow }) => (
  <Refs refs={row.depictedBy.map(({ id }) => ({ kind: "scene", id }))} />
);

/** What disagrees about an event, with the way to it. */
const conflicts = ({ contradictions }: EventRow) =>
  contradictions > 0 && (
    <ViewLink view="contradictions" className="ref row-warning">
      {plural(contradictions, "contradiction")}
    </ViewLink>
  );

/** An undated event's place, by the events beyond its own list. */
const placedBy = (
  story: Story,
  { event: e, position }: EventRow,
  among: readonly string[] = [],
): ReactNode[] =>
  position
    ? []
    : eventRelations(story, e.id)
        .filter(({ other }) => !among.includes(other))
        .map(({ relation, other }) => (
          <>
            {RELATION_WORDS[relation]} <RecordRef subject={event(other)} />
          </>
        ));

function EventLine({
  row,
  among,
}: {
  row: EventRow;
  /** The events it stands with, whose order the list itself shows. */
  among: readonly string[];
}) {
  const { story } = useInspector();
  const { parents } = useRows();
  const parent = parents?.get(row.event.id);
  const at = row.position && moment(story, row.position);
  const facts = [
    at && <span className="time">{at}</span>,
    parent !== undefined && (
      <>
        part of <RecordRef subject={event(parent)} />
      </>
    ),
    ...placedBy(story, row, among),
    row.depictedBy.length > 0 && <InScenes row={row} />,
    row.causes.length > 0 && (
      <>
        because of <Because row={row} />
      </>
    ),
    conflicts(row),
  ].filter(Boolean);
  return (
    facts.length > 0 && (
      <p className="row-line">
        <Dotted items={facts} />
      </p>
    )
  );
}

// ── The table ────────────────────────────────────────────────────────────

/** A column, and whether an event has anything to say in it. */
interface Column {
  readonly title: string;
  readonly has: (row: EventRow) => boolean;
  readonly cell: (row: EventRow) => ReactNode;
}

function useColumns(
  { hierarchy }: Timeline,
  groups: readonly TimelineGroup<EventRow>[],
): Column[] {
  const { story } = useInspector();
  const { parents } = hierarchy;
  const who = ({ event: e }: EventRow) =>
    story.participants.filter((p) => p.event === e.id).map((p) => p.who);
  const all: Column[] = [
    {
      title: "Part of",
      has: ({ event: e }) => parents.has(e.id),
      cell({ event: e }) {
        const parent = parents.get(e.id);
        return parent !== undefined && <RecordRef subject={event(parent)} />;
      },
    },
    {
      title: "Who",
      has: (row) => who(row).length > 0,
      cell: (row) => <Refs refs={who(row)} />,
    },
    {
      title: "Scenes",
      has: ({ depictedBy }) => depictedBy.length > 0,
      cell: (row) => <InScenes row={row} />,
    },
    {
      title: "Because of",
      has: ({ causes }) => causes.length > 0,
      cell: (row) => <Because row={row} />,
    },
  ];
  // One nobody has filled in yet says nothing down a whole page.
  return all.filter(({ has }) => groups.some(({ items }) => items.some(has)));
}

/** Every event on a line of its own, nested or not, by its own date. */
function EventTable({ timeline }: { timeline: Timeline }) {
  const groups = useMemo(() => timeline.table(), [timeline]);
  const columns = useColumns(timeline, groups);
  return (
    <table className="timeline-table" aria-label="Events in order">
      <thead>
        <tr>
          <th scope="col">When</th>
          <th scope="col">Event</th>
          {columns.map(({ title }) => (
            <th key={title} scope="col" className="table-more">
              {title}
            </th>
          ))}
          <th>
            <span className="visually-hidden">Actions</span>
          </th>
        </tr>
      </thead>
      {groups.map((group) => (
        <TableGroup key={group.key} group={group} columns={columns} />
      ))}
    </table>
  );
}

function TableGroup({
  group,
  columns,
}: {
  group: TimelineGroup<EventRow>;
  columns: readonly Column[];
}) {
  const { story } = useInspector();
  const span = group.kind === "unplaced" ? null : eraSpan(story, group.items);
  return (
    <tbody>
      {useHeaded(group) && (
        <tr>
          <th
            scope="rowgroup"
            className="era-title"
            colSpan={columns.length + 3}
          >
            {titleOf(group)}
            {span && <span className="tabular time"> {span}</span>}
          </th>
        </tr>
      )}
      {group.items.map((row) => (
        <TableRow
          key={row.event.id}
          row={row}
          columns={columns}
          era={group.kind === "era" ? group.era.id : undefined}
        />
      ))}
    </tbody>
  );
}

function TableRow({
  row,
  columns,
  era,
}: {
  row: EventRow;
  columns: readonly Column[];
  era: string | undefined;
}) {
  const { story } = useInspector();
  const rows = useRows();
  const items = useEventItems(row, []);
  const menu = useMenu();
  const { id } = row.event;
  const label = `More actions for ${refLabel(story, event(id))}`;
  const at = row.position && moment(story, row.position);
  const notes = [
    at && <span className="time">{at}</span>,
    ...placedBy(story, row),
    conflicts(row),
  ].filter(Boolean);
  return (
    <>
      <tr
        className="table-event"
        data-event={id}
        data-beside={rows.beside === id || undefined}
        {...menu.context(label, items)}
      >
        <td>
          <When row={row} />
        </td>
        <td>
          <RecordRef subject={event(id)} className="row-link" />
          {notes.length > 0 && (
            <p className="row-line">
              <Dotted items={notes} />
            </p>
          )}
        </td>
        {columns.map(({ title, cell }) => (
          <td key={title} className="table-more">
            {cell(row)}
          </td>
        ))}
        <td className="table-actions">
          <MenuButton label={label} items={items} />
          {menu.node}
        </td>
      </tr>
      {rows.forms.open(id) && (
        <tr>
          <td colSpan={columns.length + 3}>
            <OpenWhen row={row} era={era} />
          </td>
        </tr>
      )}
    </>
  );
}

function Quantity({ count: c }: { count: Count }) {
  const { story } = useInspector();
  const menu = useRecordMenu();
  const series = countSeries(story, c);
  const texts = seriesTexts(c, series);
  const last = series.at(-1);
  return (
    <ActionRow
      name={refLabel(story, { kind: "count", id: c.id })}
      items={() => menu({ kind: "count", id: c.id }, { at: "row" })}
    >
      <div className="row-body">
        <RecordRef subject={{ kind: "count", id: c.id }} className="row-link" />
        {series.length > 0 && (
          <p className="row-line">
            <Dotted
              items={series.map((step, i) => (
                <>
                  {texts[i]} at <RecordRef subject={event(step.at)} />
                </>
              ))}
            />
          </p>
        )}
      </div>
      {last && (
        <span className="row-value row-end num">
          {last.value}
          {last.total === undefined ? "" : ` of ${last.total}`}
        </span>
      )}
    </ActionRow>
  );
}

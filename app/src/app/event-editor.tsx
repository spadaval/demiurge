/**
 * An event, and all there is to change about it. The same editor stands in a
 * panel beside the World Timeline on a wide page (`EventPanel`) and on the
 * event's own page (`EventPage`), over the same unsaved words.
 *
 * Its fields hold what the writer sets. "What changes here" is worked out
 * from the records that turn at the event (`~/story/event-changes.ts`), and
 * "Linked from" has whatever else names it.
 */
import { Link } from "@tanstack/react-router";
import {
  ArrowUpRight,
  CornerDownRight,
  CornerLeftUp,
  Trash2,
  UserMinus,
  UserPlus,
  Users,
  X,
} from "lucide-react";
import { err, ok } from "neverthrow";
import { nanoid } from "platejs";
import {
  Fragment,
  type ReactNode,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  type ChangePart,
  type EventChange,
  eventChanges,
} from "~/story/event-changes";
import { formatRef, parseRef } from "~/story/refs";
import type { Participant, Ref, Story, Version } from "~/story/story";
import { refLabel } from "~/story/touches";
import { worldTab } from "~/workspace/tabs";
import { RecordTalk } from "./anchored-talk";
import { type StoryEdit, useBibleEdits } from "./bible-edit";
import {
  type Choices,
  causeChoices,
  eventMentions,
  firstEra,
  insideOf,
  parentChoices,
  parentOf,
  participantChoices,
  sceneChoices,
  tellerChoices,
} from "./event-model";
import { focusOnOpen } from "./focus-keeper";
import {
  type Forms,
  type OpenForm,
  SheetTab,
  useFormDraft,
  useForms,
} from "./form-drafts";
import { RecordText, UnfinishedTexts } from "./inspector-edits";
import { type EventLinks, eventRow } from "./inspector-model";
import {
  ActionRow,
  actor,
  Dotted,
  event,
  quoted,
  RecordRef,
  Refs,
  Touches,
  useInspector,
  useRecordMenu,
} from "./inspector-parts";
import { MenuButton, type MenuItem, menuItems, SEPARATOR } from "./menu";
import { AddRow } from "./object-row";
import { OnPageFrame } from "./page-frame";
import { eventRelations, moment, RELATION_WORDS } from "./timeline-model";
import { WhenButton, WhenForm } from "./timeline-when";
import { AddButton, Part } from "./tool-panel";
import { thingIcons } from "./view-icons";
import "./event-editor.css";

const scene = (id: string): Ref => ({ kind: "scene", id });

// ── Where it stands ──────────────────────────────────────────────────────

/** The event's own page. */
export function EventPage({ id }: { id: string }) {
  const { story } = useInspector();
  return (
    <SheetTab value={worldTab(formatRef(event(id)))}>
      <div className="page-sheet record event-editor">
        <header className="page-head inspector-head">
          <EventTitle id={id} />
          <EventMenu id={id} />
          <p className="page-meta">
            <EventKind id={id} />
          </p>
        </header>
        <EventFields key={id} id={id} label={refLabel(story, event(id))} />
      </div>
    </SheetTab>
  );
}

/**
 * The event beside the page it was picked on. It is on the frame, so the page
 * under it keeps its scroll, and it is the page's own tab that stays.
 */
export function EventPanel({
  id,
  opened,
  close,
}: {
  id: string;
  /** A new one each time an event is opened, which takes focus there. Null
   * when it comes with the page. */
  opened: object | null;
  close: () => void;
}) {
  const { story } = useInspector();
  const panel = useRef<HTMLElement>(null);
  const name = refLabel(story, event(id));
  // biome-ignore lint/correctness/useExhaustiveDependencies: for each event
  useEffect(() => {
    if (panel.current) panel.current.scrollTop = 0;
  }, [id]);
  useEffect(() => {
    if (opened) panel.current?.focus({ preventScroll: true });
  }, [opened]);
  return (
    <OnPageFrame>
      <SheetTab value={worldTab(formatRef(event(id)))}>
        <section
          ref={panel}
          className="side-panel event-panel record event-editor"
          aria-label={`Event: ${name}`}
          tabIndex={-1}
          onKeyDown={(e) => {
            if (
              e.key !== "Escape" ||
              e.defaultPrevented ||
              e.nativeEvent.isComposing
            )
              return;
            e.preventDefault();
            close();
          }}
        >
          <header className="event-panel-head">
            <p className="page-meta">
              <EventKind id={id} />
            </p>
            <EventMenu id={id} />
            <Link
              to="/world"
              search={{ at: formatRef(event(id)) }}
              className="icon-button"
              aria-label="Open as page"
              title="Open as page"
            >
              <ArrowUpRight size={16} aria-hidden="true" />
            </Link>
            <button
              type="button"
              className="icon-button"
              aria-label="Close event"
              title="Close"
              onClick={close}
            >
              <X size={16} aria-hidden="true" />
            </button>
          </header>
          <Fragment key={id}>
            <EventTitle id={id} />
            <EventFields id={id} label={name} />
          </Fragment>
        </section>
      </SheetTab>
    </OnPageFrame>
  );
}

function EventTitle({ id }: { id: string }) {
  const { story } = useInspector();
  const label = story.timeline.events.find((e) => e.id === id)?.label ?? "";
  return (
    <RecordText
      key={id}
      subject={event(id)}
      field="label"
      label="Title"
      placeholder="Name the event"
      value={label}
      command={(label) => ({ type: "describeEvent", id, label })}
      title
    />
  );
}

function EventKind({ id }: { id: string }) {
  const { story } = useInspector();
  const inferred =
    eventRow(story, id)?.position?.authority.level === "inferred";
  return (
    <Dotted
      items={[
        <span key="kind" className="inspector-kind">
          Event
        </span>,
        inferred && "inferred",
      ]}
    />
  );
}

function EventMenu({ id }: { id: string }) {
  const { story } = useInspector();
  const { writable } = useBibleEdits();
  const menu = useRecordMenu();
  if (!writable) return null;
  return (
    <MenuButton
      label={`More actions for ${refLabel(story, event(id))}`}
      items={() => menu(event(id), { at: "page" })}
    />
  );
}

// ── The editor ───────────────────────────────────────────────────────────

function EventFields({ id, label }: { id: string; label: string }) {
  const { story } = useInspector();
  const { writable } = useBibleEdits();
  const forms = useForms("event");
  const row = eventRow(story, id);
  const changes = useMemo(() => eventChanges(story, id), [story, id]);
  const mentions = useMemo(
    () => eventMentions(story, id, changes),
    [story, id, changes],
  );
  if (!row) return null;
  const participants = story.participants.filter((p) => p.event === id);
  const accounts = story.versions.filter((v) => v.event === id);
  const effects = story.causes
    .filter((c) => c.cause === id && c.effect !== id)
    .map((c) => c.effect);
  /** What it has none of yet, which the page only offers. */
  const missing = menuItems(
    participants.length === 0 &&
      participantChoices(story, id).length > 0 && {
        label: "Participant",
        icon: UserPlus,
        run: () => forms.show("participant"),
      },
    row.causes.length === 0 &&
      causeChoices(story, id, "cause").length > 0 && {
        label: "Cause",
        icon: CornerLeftUp,
        run: () => forms.show("cause"),
      },
    effects.length === 0 &&
      causeChoices(story, id, "effect").length > 0 && {
        label: "Effect",
        icon: CornerDownRight,
        run: () => forms.show("effect"),
      },
    accounts.length === 0 && {
      label: "Account",
      icon: Users,
      run: () => forms.show("account"),
    },
    row.depictedBy.length === 0 &&
      story.scenes.length > 0 && {
        label: "Scene",
        icon: thingIcons.scene,
        run: () => forms.show("scene"),
      },
  );
  return (
    <>
      <RecordText
        subject={event(id)}
        field="summary"
        label="Summary"
        placeholder="What happens"
        value={row.event.summary}
        command={(summary) => ({ type: "describeEvent", id, summary })}
        className="record-lede"
      />
      <dl className="properties event-properties">
        <When row={row} forms={forms} />
        <PartOf id={id} />
        <Causes id={id} end="cause" events={row.causes} forms={forms} />
        <Causes id={id} end="effect" events={effects} forms={forms} />
        <Scenes id={id} scenes={row.depictedBy} forms={forms} />
      </dl>
      <Participants id={id} list={participants} forms={forms} />
      <Accounts id={id} list={accounts} forms={forms} />
      <WhatChanges changes={changes} />
      <Touches title="Linked from" list={mentions} />
      {writable && missing.length > 0 && (
        <AddRow place={label} text="Add to the event" items={() => missing} />
      )}
      <UnfinishedTexts
        subject={event(id)}
        shown={
          new Set([
            "label",
            "summary",
            ...participants.map(roleField),
            ...accounts.map(accountField),
          ])
        }
      />
      <RecordTalk subject={event(id)} />
    </>
  );
}

/** One field: its name, what it holds, and the form that adds to it. */
function Field({
  label,
  add,
  form,
  children,
}: {
  label: string;
  /** The `+` that adds to it. */
  add?: { readonly label: string; readonly run: () => void } | undefined;
  form?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="record-field">
      <dt>{label}</dt>
      <dd>
        <div className="event-field">
          <div>{children}</div>
          {add && <AddButton add={add} />}
        </div>
      </dd>
      {form && <dd className="event-form">{form}</dd>}
    </div>
  );
}

// ── When ─────────────────────────────────────────────────────────────────

function When({ row, forms }: { row: EventLinks; forms: Forms }) {
  const { story } = useInspector();
  const { writable } = useBibleEdits();
  const { position } = row;
  const { id } = row.event;
  const form = forms.open("when");
  /** Just asked for here, and so given the caret. */
  const asked = useRef(false);
  const relations = eventRelations(story, id);
  if (!writable && !position && relations.length === 0) return null;
  const at = position && moment(story, position);
  return (
    <Field
      label="When"
      form={
        writable &&
        form && (
          <WhenForm
            id={id}
            position={position}
            era={firstEra(story, id)}
            form={form}
            focus={() => {
              const was = asked.current;
              asked.current = false;
              return was;
            }}
          />
        )
      }
    >
      <span className="event-when">
        <WhenButton
          id={id}
          position={position}
          open={form !== null}
          toggle={() => {
            if (form) return form.close();
            asked.current = true;
            forms.show("when");
          }}
        />
      </span>
      {at && <span className="row-note event-moment time">{at}</span>}
      {relations.map(({ id: constraint, relation, other }) => (
        <p key={constraint} className="row-note">
          {RELATION_WORDS[relation]} <RecordRef subject={event(other)} />
        </p>
      ))}
    </Field>
  );
}

// ── What it is part of, and what is inside it ────────────────────────────

function PartOf({ id }: { id: string }) {
  const { story } = useInspector();
  const { writable, edit } = useBibleEdits();
  const parent = parentOf(story, id);
  const inside = insideOf(story, id);
  const during = story.timeline.constraints
    .filter((c) => c.relation === "during" && c.b === id && c.a !== id)
    .map((c) => c.a);
  const choices = parentChoices(story, id);
  const name = quoted(story, event(id));
  return (
    <>
      {writable && choices.length > 0 ? (
        <Field label="Part of">
          <span className="event-parent">
            <select
              className="property-select"
              aria-label="Part of"
              value={parent ?? ""}
              onChange={(e) => {
                const to = e.target.value;
                void edit(
                  {
                    type: "setEventParent",
                    event: id,
                    parentEventId: to === "" ? null : to,
                  },
                  to === ""
                    ? `${name} is part of no other event now.`
                    : `${name} is now part of ${quoted(story, event(to))}.`,
                );
              }}
            >
              <option value="">No other event</option>
              {choices.map(({ value, name }) => (
                <option key={value} value={value}>
                  {name}
                </option>
              ))}
            </select>
            {parent !== undefined && (
              <RecordRef subject={event(parent)} className="icon-button">
                <ArrowUpRight
                  size={16}
                  role="img"
                  aria-label={`Open ${refLabel(story, event(parent))}`}
                />
              </RecordRef>
            )}
          </span>
        </Field>
      ) : (
        parent !== undefined && (
          <Field label="Part of">
            <RecordRef subject={event(parent)} />
          </Field>
        )
      )}
      {inside.length > 0 && (
        <Field label="Inside it">
          <Refs refs={inside.map(event)} />
        </Field>
      )}
      {during.length > 0 && (
        <Field label="During it">
          <Refs refs={during.map(event)} />
        </Field>
      )}
    </>
  );
}

// ── Causes, effects and scenes ───────────────────────────────────────────

/** Links by name, each with the `×` that takes it out. */
function Links({
  refs,
  remove,
}: {
  refs: readonly Ref[];
  remove: (ref: Ref) => { readonly label: string; readonly run: () => void };
}) {
  const { writable } = useBibleEdits();
  return (
    <ul className="event-links">
      {refs.map((ref) => {
        const { label, run } = remove(ref);
        return (
          <li key={formatRef(ref)}>
            <span>
              <RecordRef subject={ref} />
            </span>
            {writable && (
              <button
                type="button"
                className="icon-button"
                aria-label={label}
                title="Remove"
                onClick={run}
              >
                <X size={16} aria-hidden="true" />
              </button>
            )}
          </li>
        );
      })}
    </ul>
  );
}

const CAUSAL = {
  cause: { label: "Because of", add: "Add a cause", pick: "Cause" },
  effect: { label: "Leads to", add: "Add an effect", pick: "Effect" },
} as const;

function Causes({
  id,
  end,
  events,
  forms,
}: {
  id: string;
  /** Which the listed events are to this one. */
  end: "cause" | "effect";
  events: readonly string[];
  forms: Forms;
}) {
  const { story } = useInspector();
  const { writable, edit } = useBibleEdits();
  const form = writable ? forms.open(end) : null;
  if (events.length === 0 && !form) return null;
  const words = CAUSAL[end];
  const link = (other: string) =>
    end === "cause"
      ? { cause: other, effect: id }
      : { cause: id, effect: other };
  const said = (other: string) => {
    const { cause, effect } = link(other);
    return [quoted(story, event(effect)), quoted(story, event(cause))] as const;
  };
  return (
    <Field
      label={words.label}
      add={
        writable && !form
          ? { label: words.add, run: () => forms.show(end) }
          : undefined
      }
      form={
        form && (
          <PickForm
            form={form}
            name={`${words.add} to ${quoted(story, event(id))}`}
            pick={{
              label: words.pick,
              groups: [
                { title: "Events", choices: causeChoices(story, id, end) },
              ],
            }}
            add={({ choice }) => {
              const [effect, cause] = said(choice);
              return edit(
                { type: "addCause", ...link(choice) },
                `${effect} now happens because of ${cause}.`,
              );
            }}
          />
        )
      }
    >
      <Links
        refs={events.map(event)}
        remove={(ref) => {
          const [effect, cause] = said(ref.id);
          return {
            label: `Remove ${words.pick.toLowerCase()} ${quoted(story, ref)}`,
            run: () =>
              void edit(
                { type: "removeCause", ...link(ref.id) },
                `${effect} no longer happens because of ${cause}.`,
              ),
          };
        }}
      />
    </Field>
  );
}

function Scenes({
  id,
  scenes,
  forms,
}: {
  id: string;
  scenes: EventLinks["depictedBy"];
  forms: Forms;
}) {
  const { story } = useInspector();
  const { writable, arrange } = useBibleEdits();
  const form = writable ? forms.open("scene") : null;
  if (scenes.length === 0 && !form) return null;
  const name = quoted(story, event(id));
  /** A scene keeps its own list of events, read again as it is changed. */
  const depict = (of: string, depicts: boolean, done: string) =>
    arrange(
      "setSceneEvents",
      (now) => {
        const found = now.scenes.find((s) => s.id === of);
        if (!found) return err("The scene is gone.");
        const others = found.depicts.filter((e) => e !== id);
        return ok([
          {
            type: "setSceneEvents",
            id: of,
            depicts: depicts ? [...others, id] : others,
          },
        ]);
      },
      done,
    );
  return (
    <Field
      label="Scenes"
      add={
        writable && !form
          ? { label: "Add a scene", run: () => forms.show("scene") }
          : undefined
      }
      form={
        form && (
          <PickForm
            form={form}
            name={`Add a scene to ${name}`}
            pick={{
              label: "Scene",
              groups: [{ title: "Scenes", choices: sceneChoices(story, id) }],
            }}
            add={({ choice }) =>
              depict(
                choice,
                true,
                `${name} now happens in ${quoted(story, scene(choice))}.`,
              )
            }
          />
        )
      }
    >
      <Links
        refs={scenes.map((s) => scene(s.id))}
        remove={(ref) => ({
          label: `Remove scene ${quoted(story, ref)}`,
          run: () =>
            void depict(
              ref.id,
              false,
              `${name} no longer happens in ${quoted(story, ref)}.`,
            ),
        })}
      />
    </Field>
  );
}

// ── Who is in it ─────────────────────────────────────────────────────────

const roleField = ({ who }: Participant) => `role:${formatRef(who)}`;

const takesPart = (story: Story, id: string, who: Ref) =>
  story.participants.some(
    (p) => p.event === id && formatRef(p.who) === formatRef(who),
  );

function Participants({
  id,
  list,
  forms,
}: {
  id: string;
  list: readonly Participant[];
  forms: Forms;
}) {
  const { story } = useInspector();
  const { writable, edit } = useBibleEdits();
  const menu = useRecordMenu();
  const form = writable ? forms.open("participant") : null;
  if (list.length === 0 && !form) return null;
  const name = quoted(story, event(id));
  /**
   * The same command adds someone and rewrites their role, so it is only made
   * for one who is there, or isn't, as it should be: a role left as they are
   * taken out doesn't bring them back, and adding them again keeps the role
   * they were given elsewhere.
   */
  const setRole = (who: Ref, role: string, there: boolean): StoryEdit => ({
    type: "setParticipant",
    plan: (now) =>
      takesPart(now, id, who) === there
        ? ok({ type: "setParticipant", event: id, who, role })
        : err(
            `${quoted(story, who)} is ${there ? "no longer" : "already"} in ${name}.`,
          ),
  });
  return (
    <Part
      title="Participants"
      add={
        writable && !form
          ? {
              label: "Add a participant",
              run: () => forms.show("participant"),
            }
          : undefined
      }
    >
      {form && (
        <PickForm
          form={form}
          name={`Add a participant to ${name}`}
          pick={{ label: "Who", groups: participantChoices(story, id) }}
          text={{ label: "Role", placeholder: "Optional" }}
          add={async ({ choice, text }) => {
            const who = parseRef(choice);
            if (who.isErr()) return false;
            return edit(
              setRole(who.value, text, false),
              `${quoted(story, who.value)} is now in ${name}.`,
            );
          }}
        />
      )}
      <ul className="rows record-rows">
        {list.map((p) => {
          const { who } = p;
          const label = refLabel(story, who);
          return (
            <ActionRow
              key={formatRef(who)}
              name={label}
              className="record-row participant"
              items={() =>
                menuItems(
                  writable && {
                    label: "Remove from the event",
                    icon: UserMinus,
                    run: () =>
                      void edit(
                        { type: "removeParticipant", event: id, who },
                        `${quoted(story, who)} is no longer in ${name}.`,
                      ),
                  },
                  SEPARATOR,
                  ...menu(who, { at: "row" }),
                )
              }
            >
              <RecordRef subject={who} className="row-link" />
              <RecordText
                subject={event(id)}
                field={roleField(p)}
                label={`Role of ${label}`}
                placeholder="Add a role"
                value={p.role}
                command={(role) => setRole(who, role, true)}
              />
            </ActionRow>
          );
        })}
      </ul>
    </Part>
  );
}

// ── What is told of it ───────────────────────────────────────────────────

const accountField = ({ id }: Version) => `account:${id}`;

function Accounts({
  id,
  list,
  forms,
}: {
  id: string;
  list: readonly Version[];
  forms: Forms;
}) {
  const { story } = useInspector();
  const { writable, edit } = useBibleEdits();
  const form = writable ? forms.open("account") : null;
  if (list.length === 0 && !form) return null;
  const name = quoted(story, event(id));
  return (
    <Part
      title="Accounts"
      add={
        writable && !form
          ? { label: "Add an account", run: () => forms.show("account") }
          : undefined
      }
    >
      {form && (
        <PickForm
          form={form}
          name={`Add an account of ${name}`}
          text={{
            label: "Account",
            placeholder: "What someone says happened",
            needed: true,
          }}
          pick={{
            label: "Told by",
            optional: "Nobody yet",
            groups: [
              { title: "People and groups", choices: tellerChoices(story, []) },
            ],
          }}
          add={({ choice, text }) =>
            edit(
              {
                type: "addVersion",
                id: nanoid(10),
                event: id,
                text,
                by: choice === "" ? [] : [choice],
              },
              `Added an account of ${name}.`,
            )
          }
        />
      )}
      <ul className="rows record-rows">
        {list.map((version) => (
          <Account key={version.id} of={id} version={version} forms={forms} />
        ))}
      </ul>
    </Part>
  );
}

function Account({
  of,
  version,
  forms,
}: {
  of: string;
  version: Version;
  forms: Forms;
}) {
  const { story } = useInspector();
  const { writable, edit } = useBibleEdits();
  const menu = useRecordMenu();
  const { id, by } = version;
  const self: Ref = { kind: "version", id };
  const name = quoted(story, self);
  const adding = `teller:${id}`;
  const form = writable ? forms.open(adding) : null;
  /** The account as it stands right before a queued edit, if still on this event. */
  const currentVersion = (now: Story) => {
    const found = now.versions.find((v) => v.id === id);
    return found?.event === of
      ? ok(found)
      : err(`The account is ${found ? "about another event" : "gone"} now.`);
  };
  /** An account keeps its own list of tellers, read again as it is changed. */
  const tell = (who: string, tells: boolean, done: string) =>
    edit(
      {
        type: "updateVersion",
        plan: (now) =>
          currentVersion(now).map((found) => {
            const others = found.by.filter((other) => other !== who);
            return {
              type: "updateVersion" as const,
              id,
              by: tells ? [...others, who] : others,
            };
          }),
      },
      done,
    );
  const tellers = (): MenuItem[] =>
    by.map((who) => ({
      label: `No longer told by ${refLabel(story, actor(who))}`,
      icon: UserMinus,
      run: () =>
        void tell(
          who,
          false,
          `${quoted(story, actor(who))} no longer tells ${name}.`,
        ),
    }));
  return (
    <ActionRow
      name={refLabel(story, self)}
      className="record-row account"
      items={() =>
        menuItems(
          writable && {
            label: "Add who tells it",
            icon: UserPlus,
            run: () => forms.show(adding),
          },
          ...(writable ? tellers() : []),
          SEPARATOR,
          ...menu(self, { at: "row" }),
          SEPARATOR,
          writable && {
            label: "Remove account",
            icon: Trash2,
            danger: true,
            run: () =>
              void edit(
                {
                  type: "removeVersion",
                  plan: (now) =>
                    currentVersion(now).map(() => ({
                      type: "removeVersion" as const,
                      id,
                    })),
                },
                `Removed the account ${name}.`,
              ),
          },
        )
      }
    >
      <div className="row-body">
        <RecordText
          subject={event(of)}
          field={accountField(version)}
          label="Account"
          placeholder="What someone says happened"
          value={version.text}
          command={(text) => ({
            type: "updateVersion",
            plan: (now) =>
              currentVersion(now).map(() => ({
                type: "updateVersion" as const,
                id,
                text,
              })),
          })}
          needed
        />
        {by.length > 0 && (
          <p className="row-line">
            told by <Refs refs={by.map(actor)} />
          </p>
        )}
        {form && (
          <PickForm
            form={form}
            name={`Who tells ${name}`}
            pick={{
              label: "Told by",
              groups: [
                {
                  title: "People and groups",
                  choices: tellerChoices(story, by),
                },
              ],
            }}
            add={({ choice }) =>
              tell(
                choice,
                true,
                `${quoted(story, actor(choice))} now tells ${name}.`,
              )
            }
          />
        )}
      </div>
    </ActionRow>
  );
}

// ── What changes here ────────────────────────────────────────────────────

function WhatChanges({ changes }: { changes: readonly EventChange[] }) {
  if (changes.length === 0) return null;
  return (
    <Part title="What changes here">
      <ul className="rows record-rows event-changes">
        {changes.map((change) => (
          <li
            key={change.key}
            className="record-row"
            data-source={change.source}
          >
            <div className="row-body">
              <Change change={change} />
              {change.note !== "" && <p className="row-line">{change.note}</p>}
            </div>
          </li>
        ))}
      </ul>
    </Part>
  );
}

/** Its parts in a row. A record none of them names is behind the verb. */
function Change({ change: { parts, record } }: { change: EventChange }) {
  const named = parts.some(
    (part) =>
      part.kind === "ref" &&
      record !== null &&
      formatRef(part.ref) === formatRef(record),
  );
  const say = (part: ChangePart) => {
    if (part.kind === "ref") return <RecordRef subject={part.ref} />;
    if (part.kind === "text") return part.text;
    return record && !named ? (
      <RecordRef subject={record} className="ref change-verb">
        {part.text}
      </RecordRef>
    ) : (
      <span className="change-verb">{part.text}</span>
    );
  };
  return parts.map((part, i) => (
    // biome-ignore lint/suspicious/noArrayIndexKey: the parts of one sentence
    <Fragment key={i}>
      {i > 0 && " "}
      {say(part)}
    </Fragment>
  ));
}

// ── Adding ───────────────────────────────────────────────────────────────

interface Picked {
  readonly choice: string;
  readonly text: string;
}

/**
 * One thing to add: chosen from a list, with words of its own where it has
 * any. What must be there comes first.
 */
function PickForm({
  form,
  name,
  pick,
  text,
  add,
}: {
  form: OpenForm;
  /** What it does, read out, and what Home calls it while unfinished. */
  name: string;
  pick: {
    readonly label: string;
    readonly groups: readonly Choices[];
    /** What choosing nobody is called, where that is a choice. */
    readonly optional?: string;
  };
  text?: {
    readonly label: string;
    readonly placeholder: string;
    readonly needed?: boolean;
  };
  /** Resolves true once it is saved. */
  add: (picked: Picked) => Promise<boolean>;
}) {
  const [draft, setDraft] = useFormDraft<Picked>(
    form,
    { choice: "", text: "" },
    {
      name,
      text: ({ text }) => text,
      dirty: ({ choice, text }) => choice !== "" || text !== "",
    },
  );
  const [saving, setSaving] = useState(false);
  const { groups } = pick;
  // What was chosen can have gone, or been added elsewhere, since.
  const choice = groups.some(({ choices }) =>
    choices.some(({ value }) => value === draft.choice),
  )
    ? draft.choice
    : "";
  const written = draft.text.trim();
  const ready =
    (choice !== "" || pick.optional !== undefined) &&
    (written !== "" || !text?.needed);
  const words = text && (
    <label className="field pick-text">
      {text.label}
      <textarea
        rows={1}
        placeholder={text.placeholder}
        value={draft.text}
        ref={text.needed ? focusOnOpen : null}
        readOnly={saving}
        onChange={(e) => setDraft({ ...draft, text: e.target.value })}
        onKeyDown={(e) => {
          if (e.key !== "Enter" || e.shiftKey || e.nativeEvent.isComposing)
            return;
          e.preventDefault();
          e.currentTarget.form?.requestSubmit();
        }}
      />
    </label>
  );
  const options = (list: Choices["choices"]) =>
    list.map(({ value, name }) => (
      <option key={value} value={value}>
        {name}
      </option>
    ));
  return (
    <form
      className="pick-form"
      aria-label={name}
      onSubmit={(e) => {
        e.preventDefault();
        if (!ready || saving) return;
        setSaving(true);
        void add({ choice, text: written }).then((saved) => {
          setSaving(false);
          if (saved) form.close();
        });
      }}
      onKeyDown={(e) => {
        if (e.key !== "Escape" || e.nativeEvent.isComposing) return;
        e.preventDefault();
        e.stopPropagation();
        form.close();
      }}
    >
      {text?.needed && words}
      <label className="field">
        {pick.label}
        <select
          value={choice}
          ref={text?.needed ? null : focusOnOpen}
          onChange={(e) => setDraft({ ...draft, choice: e.target.value })}
        >
          <option value="">{pick.optional ?? "Choose one"}</option>
          {groups.length > 1
            ? groups.map(({ title, choices }) => (
                <optgroup key={title} label={title}>
                  {options(choices)}
                </optgroup>
              ))
            : groups.flatMap(({ choices }) => options(choices))}
        </select>
      </label>
      {!text?.needed && words}
      <div className="actions">
        <button type="submit" className="button" disabled={!ready || saving}>
          Add
        </button>
        <button
          type="button"
          className="button button-ghost"
          onClick={form.close}
        >
          Cancel
        </button>
      </div>
    </form>
  );
}

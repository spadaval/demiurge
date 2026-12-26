/**
 * Etudes: the arcs of the world and of the story, how each stands at a moment,
 * when it runs, and what it is linked with, all changed where it stands. Then
 * the motivations between people that an Etude could be made of: those at
 * odds, and those that are nobody's yet.
 */
import { CircleHelp, Clock, PenLine, Trash2, Users } from "lucide-react";
import { ok } from "neverthrow";
import { nanoid } from "platejs";
import { useMemo, useState } from "react";
import { etudeTitle } from "~/story/event-changes";
import { eventsInStoryOrder } from "~/story/order";
import { formatRef, parseRef } from "~/story/refs";
import { numberedScene } from "~/story/scene-numbers";
import type { Etude, Ref, Story } from "~/story/story";
import { refLabel } from "~/story/touches";
import { worldTab } from "~/workspace/tabs";
import { useBibleEdits } from "./bible-edit";
import {
  AT_THE_END,
  type EtudeEntry,
  type EtudeFields,
  type EtudeLinkGroup,
  type EtudeStatus,
  etudeEntries,
  etudeFields,
  latestMoment,
  withFields,
} from "./etudes-model";
import { articleChoices, type Choices } from "./event-model";
import { focusOnOpen } from "./focus-keeper";
import {
  type Forms,
  type OpenForm,
  useFormDraft,
  useForms,
} from "./form-drafts";
import { useServices } from "./hooks";
import {
  ActionRow,
  capital,
  Dotted,
  event,
  quoted,
  RecordRef,
  useInspector,
} from "./inspector-parts";
import { Field, Links, PickForm } from "./link-fields";
import { menuItems, SEPARATOR } from "./menu";
import { clashes, nobodys, SharedMotivations } from "./motivations";
import { AddRow } from "./object-row";
import { PlanningPage } from "./planning-page";
import { Segmented } from "./segmented";
import { thingIcons, viewIcons } from "./view-icons";
import "./etudes.css";

const STATUS_WORDS: Record<EtudeStatus, string> = {
  active: "active",
  dormant: "dormant",
  ended: "ended",
  uncertain: "unclear",
};

type Scope = Etude["scope"] | "all";
const SCOPES: readonly { value: Scope; label: string }[] = [
  { value: "all", label: "All" },
  { value: "world", label: "World" },
  { value: "story", label: "Story" },
];

const STATES = ["active", "dormant", "ended", "uncertain"] as const;

export function EtudesPage() {
  const { story } = useInspector();
  const [scope, setScope] = useState<Scope>("all");
  const [state, setState] = useState<EtudeStatus | "all">("all");
  /** The scene it is read at, until another is chosen the latest. */
  const [chosen, setChosen] = useState<string | null>(null);
  const moment =
    chosen === AT_THE_END || story.scenes.some(({ id }) => id === chosen)
      ? (chosen ?? AT_THE_END)
      : latestMoment(story);
  const entries = useMemo(() => etudeEntries(story, moment), [story, moment]);
  const tally = (status: EtudeStatus) =>
    entries.filter((entry) => entry.status === status).length;
  const shown = entries.filter(
    ({ etude, status }) =>
      (scope === "all" || etude.scope === scope) &&
      (state === "all" || status === state),
  );
  // One that is left over after its last Etude changed still has to be left.
  const states = STATES.filter(
    (each) => each !== "uncertain" || each === state || tally(each) > 0,
  );
  return (
    <PlanningPage
      view="etudes"
      empty={
        entries.length === 0 &&
        clashes(story).length === 0 &&
        nobodys(story).length === 0
      }
      meta={STATES.filter((status) => tally(status) > 0)
        .map((status) => `${tally(status)} ${STATUS_WORDS[status]}`)
        .join(" · ")}
      addForm={(form) => <EtudeForm form={form} />}
      after={<SharedMotivations />}
    >
      {entries.length > 0 && (
        <div className="etude-filters">
          <Segmented
            label="Scope"
            options={SCOPES}
            value={scope}
            onChange={setScope}
          />
          <Segmented
            label="State"
            options={[
              { value: "all", label: "All" },
              ...states.map((value) => ({
                value,
                label: capital(STATUS_WORDS[value]),
              })),
            ]}
            value={state}
            onChange={setState}
          />
          {story.scenes.length > 0 && (
            <label className="etude-moment">
              As of
              <select
                className="property-select"
                value={moment}
                onChange={(e) => setChosen(e.target.value)}
              >
                {story.scenes.map((scene) => (
                  <option key={scene.id} value={scene.id}>
                    {numberedScene(story, scene)}
                  </option>
                ))}
                <option value={AT_THE_END}>The end</option>
              </select>
            </label>
          )}
        </div>
      )}
      {shown.length > 0 ? (
        <ol className="rows record etudes" aria-label="Etudes">
          {shown.map((entry) => (
            <EtudeItem key={entry.etude.id} entry={entry} />
          ))}
        </ol>
      ) : (
        entries.length > 0 && (
          <p className="empty">
            No{state === "all" ? "" : ` ${STATUS_WORDS[state]}`}
            {scope === "all" ? "" : ` ${scope}`} Etudes.
          </p>
        )
      )}
    </PlanningPage>
  );
}

// ── One of them ──────────────────────────────────────────────────────────

const GROUPS: Record<
  EtudeLinkGroup,
  {
    readonly label: string;
    readonly add: string;
    readonly pick: string;
    readonly icon: typeof Users;
    /** What isn't linked yet. */
    readonly choices: (story: Story, linked: readonly Ref[]) => Choices[];
  }
> = {
  events: {
    label: "Events",
    add: "Add an event",
    pick: "Event",
    icon: viewIcons.timeline,
    choices: (story, linked) =>
      among(
        story,
        "Events",
        linked,
        eventsInStoryOrder(story).map(({ id }) => event(id)),
      ),
  },
  scenes: {
    label: "Scenes",
    add: "Add a scene",
    pick: "Scene",
    icon: thingIcons.scene,
    choices: (story, linked) =>
      among(
        story,
        "Scenes",
        linked,
        story.scenes.map(({ id }) => ({ kind: "scene", id })),
      ),
  },
  involved: {
    label: "Involved",
    add: "Add who or what is involved",
    pick: "Who or what",
    icon: Users,
    choices: articleChoices,
  },
  drives: {
    label: "Motivations",
    add: "Add a motivation",
    pick: "Motivation",
    icon: thingIcons.motivation,
    choices: (story, linked) =>
      among(
        story,
        "Motivations",
        linked,
        story.drives.map(({ id }) => ({ kind: "drive", id })),
      ),
  },
  questions: {
    label: "Open questions",
    add: "Add an open question",
    pick: "Open question",
    icon: CircleHelp,
    choices: (story, linked) =>
      among(
        story,
        "Open questions",
        linked,
        story.openQuestions.map(({ id }) => ({ kind: "openQuestion", id })),
      ),
  },
};
const GROUP_NAMES = Object.keys(GROUPS) as EtudeLinkGroup[];

function among(
  story: Story,
  title: string,
  linked: readonly Ref[],
  all: readonly Ref[],
): Choices[] {
  const taken = new Set(linked.map(formatRef));
  const choices = all.flatMap((ref) => {
    const value = formatRef(ref);
    if (taken.has(value)) return [];
    const scene =
      ref.kind === "scene" && story.scenes.find(({ id }) => id === ref.id);
    return {
      value,
      name: scene ? numberedScene(story, scene) : refLabel(story, ref),
    };
  });
  return choices.length > 0 ? [{ title, choices }] : [];
}

function EtudeItem({ entry }: { entry: EtudeEntry }) {
  const { story } = useInspector();
  const { timelineView, workspace } = useServices();
  const { writable, edit } = useBibleEdits();
  const { etude, title, status, links } = entry;
  const forms = useForms(`etude:${etude.id}`);
  const editing = writable ? forms.open("edit") : null;
  const name = `“${title}”`;
  const missing = GROUP_NAMES.filter(
    (group) =>
      links[group].length === 0 && GROUPS[group].choices(story, []).length > 0,
  ).map((group) => ({
    label: GROUPS[group].pick,
    icon: GROUPS[group].icon,
    run: () => forms.show(group),
  }));
  if (editing)
    return (
      <li>
        <EtudeForm etude={etude} form={editing} />
      </li>
    );
  return (
    <li className="etude" data-status={status}>
      <ActionRow
        as="div"
        name={title}
        items={() =>
          menuItems(
            writable && {
              label: "Edit",
              icon: PenLine,
              run: () => forms.show("edit"),
            },
            {
              label: "Show on the Timeline",
              icon: Clock,
              run() {
                timelineView.narrow(etude.id);
                workspace.commands.showTab(worldTab("timeline"));
              },
            },
            SEPARATOR,
            writable && {
              label: "Remove Etude",
              icon: Trash2,
              danger: true,
              run: () =>
                void edit(
                  { type: "removeEtude", id: etude.id },
                  `Removed the Etude ${name}.`,
                ),
            },
          )
        }
      >
        <div className="row-body">
          <h2 className="etude-title">{title}</h2>
          <p className="row-line">
            <Dotted
              items={[
                <span key="status" className="etude-status">
                  {capital(STATUS_WORDS[status])}
                </span>,
                capital(etude.scope),
                <Span key="span" entry={entry} />,
              ]}
            />
          </p>
          {etude.summary.trim() !== "" && (
            <p className="etude-summary">{etude.summary}</p>
          )}
        </div>
      </ActionRow>
      <dl className="properties">
        {GROUP_NAMES.map((group) => (
          <LinkGroup key={group} entry={entry} group={group} forms={forms} />
        ))}
      </dl>
      {writable && missing.length > 0 && (
        <AddRow place={title} text="Add to the Etude" items={() => missing} />
      )}
    </li>
  );
}

/** A World Etude from its first event to its last, a Story one through its
 * scenes, as `worldStateAt` and `sceneWorldContext` read them. */
function Span({
  entry: { etude, since, until, scenes },
}: {
  entry: EtudeEntry;
}) {
  if (etude.scope === "world") {
    if (!since && !until) return "all through";
    return (
      <>
        {since && <End at={since} />}
        <span className="etude-arrow"> → </span>
        {until ? (
          <End at={until} />
        ) : (
          <span className="visually-hidden">still to end</span>
        )}
        {until && etude.outcome === "abandoned" && " (abandoned)"}
      </>
    );
  }
  if (!scenes) return "in no scene yet";
  const [first, last] = scenes;
  return (
    <>
      <RecordRef subject={{ kind: "scene", id: first.id }} />
      {last !== first && (
        <>
          <span className="etude-arrow"> → </span>
          <RecordRef subject={{ kind: "scene", id: last.id }} />
        </>
      )}
    </>
  );
}

const End = ({ at }: { at: NonNullable<EtudeEntry["since"]> }) => (
  <>
    <RecordRef subject={event(at.event)} />
    {at.date !== null && <span className="tabular time"> {at.date}</span>}
  </>
);

function LinkGroup({
  entry: { etude, title, links },
  group,
  forms,
}: {
  entry: EtudeEntry;
  group: EtudeLinkGroup;
  forms: Forms;
}) {
  const { story } = useInspector();
  const { writable, edit } = useBibleEdits();
  const form = writable ? forms.open(group) : null;
  const refs = links[group];
  if (refs.length === 0 && !form) return null;
  const { label, add, pick, choices } = GROUPS[group];
  const left = choices(story, refs);
  const name = `“${title}”`;
  const link = (target: Ref) => ({ etudeId: etude.id, target });
  return (
    <Field
      label={label}
      add={
        writable && !form && left.length > 0
          ? { label: `${add} to ${name}`, run: () => forms.show(group) }
          : undefined
      }
      form={
        form && (
          <PickForm
            form={form}
            name={`${add} to ${name}`}
            pick={{ label: pick, groups: left }}
            add={async ({ choice }) => {
              const target = parseRef(choice);
              if (target.isErr()) return false;
              return edit(
                { type: "setEtudeLink", ...link(target.value) },
                `${quoted(story, target.value)} is now in ${name}.`,
              );
            }}
          />
        )
      }
    >
      <Links
        refs={refs}
        remove={(target) => ({
          label: `Remove ${quoted(story, target)} from ${name}`,
          run: () =>
            void edit(
              { type: "removeEtudeLink", ...link(target) },
              `${quoted(story, target)} is no longer in ${name}.`,
            ),
        })}
      />
    </Field>
  );
}

// ── Its form ─────────────────────────────────────────────────────────────

interface EtudeDraft {
  /** What the form opened on, to tell what it has changed. */
  readonly was: EtudeFields;
  readonly now: EtudeFields;
}

function EtudeForm({ etude, form }: { etude?: Etude; form: OpenForm }) {
  const { story } = useInspector();
  const { edit } = useBibleEdits();
  const fields = etudeFields(etude);
  const [{ was, now }, setDraft] = useFormDraft<EtudeDraft>(
    form,
    { was: fields, now: fields },
    {
      name: etude ? `Edit “${etudeTitle(etude)}”` : "Add Etude",
      text: ({ now }) => [now.title, now.summary].filter(Boolean).join("\n"),
      dirty: ({ was, now }) => JSON.stringify(was) !== JSON.stringify(now),
    },
  );
  const [saving, setSaving] = useState(false);
  const set = (change: Partial<EtudeFields>) =>
    setDraft({ was, now: { ...now, ...change } });
  const ready = now.title.trim() !== "";
  // A story's arc runs through its scenes. Events it had as a World one are
  // kept, for when it is one again.
  const timed = now.scope === "world";
  const events = eventsInStoryOrder(story).map(({ id }) => (
    <option key={id} value={id}>
      {refLabel(story, event(id))}
    </option>
  ));
  const save = () => {
    if (!ready || saving) return;
    setSaving(true);
    const id = etude?.id ?? nanoid(10);
    void edit(
      {
        type: "setEtude",
        plan: (story) =>
          ok({
            type: "setEtude",
            ...withFields(
              story.etudes.find((e) => e.id === id) ?? etude,
              id,
              was,
              now,
            ),
          }),
      },
      `${etude ? "Saved" : "Added"} the Etude “${now.title.trim()}”.`,
    ).then((saved) => {
      setSaving(false);
      if (saved) form.close();
    });
  };
  return (
    <form
      className="pick-form etude-form"
      aria-label={etude ? `Edit “${etudeTitle(etude)}”` : "Add Etude"}
      onSubmit={(e) => {
        e.preventDefault();
        save();
      }}
      onKeyDown={(e) => {
        if (e.key !== "Escape" || e.nativeEvent.isComposing) return;
        e.preventDefault();
        e.stopPropagation();
        form.close();
      }}
    >
      <label className="field">
        Title
        <input
          type="text"
          value={now.title}
          ref={focusOnOpen}
          readOnly={saving}
          onChange={(e) => set({ title: e.target.value })}
        />
      </label>
      <label className="field">
        Summary
        <textarea
          rows={2}
          value={now.summary}
          readOnly={saving}
          onChange={(e) => set({ summary: e.target.value })}
        />
      </label>
      <Segmented
        label="Scope"
        options={SCOPES.filter(({ value }) => value !== "all")}
        value={now.scope}
        onChange={(scope) => scope !== "all" && set({ scope })}
      />
      {timed && events.length > 0 && (
        <div className="etude-ends">
          <label className="field">
            Begins at
            <select
              value={now.since}
              onChange={(e) => set({ since: e.target.value })}
            >
              <option value="">Before any event</option>
              {events}
            </select>
          </label>
          <label className="field">
            Ends at
            <select
              value={now.until}
              onChange={(e) => set({ until: e.target.value })}
            >
              <option value="">No event yet</option>
              {events}
            </select>
          </label>
          {now.until !== "" && (
            <label className="field">
              It is
              <select
                value={now.outcome}
                onChange={(e) =>
                  set({
                    outcome:
                      e.target.value === "abandoned" ? "abandoned" : "resolved",
                  })
                }
              >
                <option value="resolved">Resolved</option>
                <option value="abandoned">Abandoned</option>
              </select>
            </label>
          )}
        </div>
      )}
      <div className="actions">
        <button
          type="submit"
          className="button button-primary"
          disabled={!ready || saving}
        >
          {etude ? "Save" : "Add"}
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

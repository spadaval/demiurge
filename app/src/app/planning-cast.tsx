/** Cast & motivations: everyone who acts, and under each what they want. */

import { Plus } from "lucide-react";
import { nanoid } from "platejs";
import { type Actor, type Drive, refExists } from "~/story/story";
import { useBibleEdits } from "./bible-edit";
import { type OpenForm, useForms } from "./form-drafts";
import { TextForm } from "./inspector-edits";
import {
  ActionRow,
  actor,
  Dotted,
  drive,
  event,
  plural,
  RecordRef,
  Refs,
  useInspector,
  useRecordMenu,
} from "./inspector-parts";
import { PlanningPage } from "./planning-page";

export const RELATION_WORDS = {
  opposes: "opposes",
  allies: "allies with",
  competes: "competes with",
} as const;

export const TURN_WORDS = {
  satisfied: "satisfied",
  renounced: "renounced",
  replaced: "replaced by",
  flipped: "flips into",
} as const;

export function CastPage() {
  const { story } = useInspector();
  const people = story.actors.filter((a) => a.kind === "person");
  const groups = story.actors.filter((a) => a.kind === "organization");
  const orphans = story.drives.filter(
    (d) => d.actorId === null || !refExists(story, actor(d.actorId)),
  );
  const cast = (actors: readonly Actor[]) => (
    <ol className="rows cast">
      {actors.map((a) => (
        <Person key={a.id} actor={a} />
      ))}
    </ol>
  );
  return (
    <PlanningPage
      view="cast"
      empty={story.actors.length === 0 && story.drives.length === 0}
      meta={[
        people.length
          ? people.length === 1
            ? "1 person"
            : `${people.length} people`
          : null,
        groups.length ? plural(groups.length, "organization") : null,
        story.drives.length ? plural(story.drives.length, "motivation") : null,
      ]
        .filter(Boolean)
        .join(" · ")}
      after={
        <>
          {groups.length > 0 && (
            <section aria-labelledby="cast-organizations">
              <h2 id="cast-organizations" className="section-title">
                Organizations
              </h2>
              {cast(groups)}
            </section>
          )}
          {orphans.length > 0 && (
            <section aria-labelledby="cast-orphans">
              <h2 id="cast-orphans" className="section-title">
                Nobody’s yet
              </h2>
              <ul className="rows motivations">
                {orphans.map((d) => (
                  <Motivation key={d.id} drive={d} />
                ))}
              </ul>
            </section>
          )}
        </>
      }
    >
      {people.length > 0 && (
        <section aria-label="People">{cast(people)}</section>
      )}
    </PlanningPage>
  );
}

function Person({ actor: a }: { actor: Actor }) {
  const { story } = useInspector();
  const { writable, pending } = useBibleEdits();
  const menu = useRecordMenu();
  const forms = useForms(`person:${a.id}`);
  const adding = forms.open("drive");
  const drives = story.drives.filter((d) => d.actorId === a.id);
  return (
    <li className="person">
      <ul className="record-rows">
        <ActionRow
          name={a.name}
          items={() => menu(actor(a.id), { at: "row" })}
          className="record-row person-head"
        >
          <RecordRef subject={actor(a.id)} className="row-link" />
          {a.summary && <span className="row-note">{a.summary}</span>}
        </ActionRow>
      </ul>
      {(drives.length > 0 || adding) && (
        <ul className="motivations">
          {drives.map((d) => (
            <Motivation key={d.id} drive={d} />
          ))}
          {adding && (
            <li className="motivation-row">
              <AddMotivation actor={a} form={adding} />
            </li>
          )}
        </ul>
      )}
      {writable && !adding && (
        <button
          type="button"
          className="add-row"
          aria-label={`Add motivation for ${a.name}`}
          disabled={pending}
          onClick={() => forms.show("drive")}
        >
          <Plus size={16} aria-hidden="true" />
          Add motivation
        </button>
      )}
    </li>
  );
}

export function AddMotivation({
  actor: a,
  form,
}: {
  actor: Actor;
  form: OpenForm;
}) {
  return (
    <TextForm
      label={`What does ${a.name} want?`}
      placeholder={`What ${a.name} wants`}
      submit="Save"
      command={(want) => ({
        type: "addDrive",
        id: nanoid(10),
        actorId: a.id,
        want,
        method: "",
        stakes: "",
      })}
      done={() => `Added a motivation for ${a.name}.`}
      form={form}
    />
  );
}

function Motivation({ drive: d }: { drive: Drive }) {
  const menu = useRecordMenu();
  const why = [d.stakes, d.method].filter((s) => s.trim() !== "");
  const links = [
    d.origins.length > 0 && (
      <>
        from <Refs refs={d.origins.map(event)} />
      </>
    ),
    ...d.relations.map((r) => (
      <>
        {RELATION_WORDS[r.type]} <RecordRef subject={drive(r.to)} />
      </>
    )),
    ...d.turns.map((t) => (
      <>
        {TURN_WORDS[t.how]}
        {t.into !== undefined && (
          <>
            {" "}
            <RecordRef subject={drive(t.into)} />
          </>
        )}
        {t.at !== undefined && (
          <>
            {" "}
            at <RecordRef subject={event(t.at)} />
          </>
        )}
      </>
    )),
  ].filter((link) => link !== false);
  return (
    <ActionRow
      name={d.want}
      items={() => menu(drive(d.id), { at: "row" })}
      className="record-row motivation"
    >
      <div className="row-body">
        <RecordRef subject={drive(d.id)} className="row-link" />
        {why.length > 0 && <p className="row-line">{why.join(" · ")}</p>}
        {links.length > 0 && (
          <p className="row-line">
            <Dotted items={links} />
          </p>
        )}
      </div>
    </ActionRow>
  );
}

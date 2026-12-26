/**
 * What the people of the world want: one motivation as a row, the form that
 * adds one, and, in the People folder and on the Etudes page, those that no
 * single article has room for, which are nobody's yet or pull against someone
 * else's.
 */

import { nanoid } from "platejs";
import { useId } from "react";
import { type Actor, type Drive, refExists, type Story } from "~/story/story";
import { defaultFolder } from "~/story/wiki";
import type { OpenForm } from "./form-drafts";
import { TextForm } from "./inspector-edits";
import {
  ActionRow,
  actor,
  Dotted,
  drive,
  event,
  RecordRef,
  Refs,
  useInspector,
  useRecordMenu,
} from "./inspector-parts";
import { folderTab, OVERVIEW_TAB } from "./tab-routes";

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

/** What someone wants, why, and what it pulls against or turns into. */
export function Motivation({ drive: d }: { drive: Drive }) {
  const menu = useRecordMenu();
  const why = [d.stakes, d.method].filter((s) => s.trim() !== "");
  const links = [
    d.origins.length > 0 && (
      <>
        began at <Refs refs={d.origins.map(event)} />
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

/**
 * Where the world's people are: their folder, or Home in a world that has
 * done away with it. `SharedMotivations` stands there too.
 */
export const peopleTab = (story: Story): string => {
  const folder = defaultFolder(story, "person");
  return folder === null ? OVERVIEW_TAB : folderTab(folder);
};

/** Two motivations at odds, each pair once however many times it is said. */
interface Clash {
  readonly from: Drive;
  readonly to: Drive;
  readonly how: "opposes" | "competes";
}

export function clashes(story: Story): Clash[] {
  const byId = new Map(story.drives.map((d) => [d.id, d]));
  const seen = new Set<string>();
  return story.drives.flatMap((from) =>
    from.relations.flatMap(({ to: id, type }): Clash[] => {
      const to = byId.get(id);
      if (type === "allies" || !to || to === from) return [];
      const pair = JSON.stringify([from.id, to.id].sort());
      if (seen.has(pair)) return [];
      seen.add(pair);
      return [{ from, to, how: type }];
    }),
  );
}

export const nobodys = (story: Story): Drive[] =>
  story.drives.filter(
    (d) => d.actorId === null || !refExists(story, actor(d.actorId)),
  );

/** The motivations that stand between articles rather than in one. */
export function SharedMotivations() {
  const { story } = useInspector();
  const id = useId();
  const menu = useRecordMenu();
  const unowned = nobodys(story);
  const atOdds = clashes(story);
  const whose = ({ actorId }: Drive) =>
    actorId !== null &&
    refExists(story, actor(actorId)) && <RecordRef subject={actor(actorId)} />;
  return (
    <>
      {atOdds.length > 0 && (
        <section aria-labelledby={`${id}-odds`}>
          <h2 id={`${id}-odds`} className="section-title">
            Motivations at odds
          </h2>
          <ul className="rows clashes">
            {atOdds.map(({ from, to, how }) => (
              <ActionRow
                key={`${from.id} ${to.id}`}
                name={from.want}
                items={() => menu(drive(from.id), { at: "row" })}
              >
                <div className="clash">
                  <div>
                    <RecordRef subject={drive(from.id)} className="row-link" />
                    <p className="row-line">{whose(from) || "Nobody’s yet"}</p>
                  </div>
                  <span className="row-note">{RELATION_WORDS[how]}</span>
                  <div>
                    <RecordRef subject={drive(to.id)} className="row-link" />
                    <p className="row-line">{whose(to) || "Nobody’s yet"}</p>
                  </div>
                </div>
              </ActionRow>
            ))}
          </ul>
        </section>
      )}
      {unowned.length > 0 && (
        <section aria-labelledby={`${id}-nobodys`}>
          <h2 id={`${id}-nobodys`} className="section-title">
            Nobody’s motivations yet
          </h2>
          <ul className="rows">
            {unowned.map((d) => (
              <Motivation key={d.id} drive={d} />
            ))}
          </ul>
        </section>
      )}
    </>
  );
}

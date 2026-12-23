/**
 * Timeline: the story's events down one line, each year said once in the
 * margin, then the events with no date and the quantities that change.
 */
import { Fragment, type ReactNode } from "react";
import { countSeries, seriesTexts } from "~/story/counts";
import type { Count } from "~/story/story";
import { refLabel } from "~/story/touches";
import {
  type EventRow,
  eventRows,
  momentInYear,
  positionYear,
} from "./inspector-model";
import {
  ActionRow,
  Dotted,
  event,
  plural,
  RecordRef,
  Refs,
  useInspector,
  useRecordMenu,
  ViewLink,
} from "./inspector-parts";
import { PlanningPage } from "./planning-page";

/** From this many years, the line breaks and says how long nothing happens. */
const LONG_GAP = 10;

export function TimelinePage() {
  const { story, contradictions } = useInspector();
  const { placed, unplaced } = eventRows(story, contradictions);
  const inYears = story.timeline.worldUnit === "year";
  return (
    <PlanningPage
      view="timeline"
      empty={story.timeline.events.length === 0 && story.counts.length === 0}
      meta={[
        plural(story.timeline.events.length, "event"),
        story.counts.length > 0
          ? plural(story.counts.length, "quantity", "quantities")
          : null,
      ]
        .filter(Boolean)
        .join(" · ")}
      after={
        story.counts.length > 0 && (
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
      {placed.length > 0 && (
        <ol className="timeline" aria-label="Events in order">
          {placed.map((row, i) => {
            const year = row.position && positionYear(row.position);
            const before = placed[i - 1]?.position;
            const last = before && positionYear(before);
            const gap =
              year !== undefined && last !== undefined ? year - last : 0;
            return (
              <Fragment key={row.event.id}>
                {inYears && gap >= LONG_GAP && (
                  <li className="timeline-gap">{plural(gap, "year")}</li>
                )}
                <EventItem
                  row={row}
                  year={
                    year !== undefined && (
                      <span
                        className={
                          year === last
                            ? "visually-hidden"
                            : "timeline-year time num"
                        }
                      >
                        {year}
                      </span>
                    )
                  }
                />
              </Fragment>
            );
          })}
        </ol>
      )}
      {unplaced.length > 0 && (
        <section aria-labelledby="timeline-unplaced">
          <h2 id="timeline-unplaced" className="section-title">
            No date yet
          </h2>
          <ul className="rows">
            {unplaced.map((row) => (
              <EventItem key={row.event.id} row={row} year={null} />
            ))}
          </ul>
        </section>
      )}
    </PlanningPage>
  );
}

function EventItem({ row: r, year }: { row: EventRow; year: ReactNode }) {
  const { story } = useInspector();
  const menu = useRecordMenu();
  const subject = event(r.event.id);
  const moment = r.position && momentInYear(story, r.position);
  const facts = [
    moment ? (
      <span key="time" className="time">
        {moment}
      </span>
    ) : null,
    r.depictedBy.length > 0 ? (
      <Refs
        key="scenes"
        refs={r.depictedBy.map((s) => ({ kind: "scene", id: s.id }))}
      />
    ) : null,
    r.causes.length > 0 ? (
      <Fragment key="causes">
        because of <Refs refs={r.causes.map(event)} />
      </Fragment>
    ) : null,
    r.contradictions > 0 ? (
      <ViewLink
        key="conflicts"
        view="contradictions"
        className="ref row-warning"
      >
        {plural(r.contradictions, "contradiction")}
      </ViewLink>
    ) : null,
  ].filter((fact) => fact !== null);
  return (
    <ActionRow
      name={refLabel(story, subject)}
      items={() => menu(subject, { at: "row" })}
      className={`record-row ${r.position ? "timeline-event" : ""}`}
    >
      {year}
      <div className="row-body">
        <RecordRef subject={subject} className="row-link" />
        {facts.length > 0 && (
          <p className="row-line">
            <Dotted items={facts} />
          </p>
        )}
      </div>
    </ActionRow>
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

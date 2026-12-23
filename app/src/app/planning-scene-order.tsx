/**
 * Scene order: the scenes as they are read, each beside its place in story
 * time, so a flashback reads as a swing to the left. Rows are dragged, or
 * moved with Alt and the arrow keys, into the order and chapter they land in.
 */
import type { CSSProperties } from "react";
import { refLabel } from "~/story/touches";
import { useBibleEdits } from "./bible-edit";
import { useRowDrag } from "./drag";
import {
  breaksOrder,
  type Chronology,
  chronology,
  moveSceneBeside,
  positionYear,
  readerQuestionRows,
  type SceneMove,
  type SceneRowData,
  sceneRows,
  stepScene,
} from "./inspector-model";
import {
  ActionRow,
  Dotted,
  plural,
  RecordRef,
  useInspector,
  useRecordMenu,
} from "./inspector-parts";
import { PlanningPage } from "./planning-page";

/** Every row is exactly this tall, so the graph's points sit on them. */
const ROW = 44;

export function SceneOrderPage() {
  const { story, sceneNumbers } = useInspector();
  const { writable, pending, edit } = useBibleEdits();
  const menu = useRecordMenu();
  const dnd = useRowDrag<string>();
  const rows = sceneRows(story);
  const questions = readerQuestionRows(story);
  const graph = chronology(story, rows);
  const back = rows.filter((r) => r.flashback).length;
  const books = new Set(rows.map((r) => r.scene.bookId)).size > 1;
  const move = async (to: SceneMove | null) => {
    if (to === null || pending) return;
    await edit(to.command, to.done);
  };
  /** The chapter, where it changes: said once, as a year is on the Timeline. */
  const place = (row: SceneRowData, i: number) => {
    const before = rows[i - 1]?.scene;
    if (
      before &&
      before.bookId === row.scene.bookId &&
      before.chapterId === row.scene.chapterId
    )
      return "";
    const own = sceneNumbers.get(row.scene.id);
    return [books ? own?.bookTitle : "", own?.chapterTitle]
      .filter(Boolean)
      .join(" › ");
  };
  return (
    <PlanningPage
      view="reader-order"
      empty={rows.length === 0 && questions.length === 0}
      meta={[
        plural(rows.length, "scene"),
        back > 0 ? plural(back, "flashback") : null,
      ]
        .filter(Boolean)
        .join(" · ")}
    >
      {rows.length > 0 && (
        <div
          className="scene-order"
          data-graph={graph !== null || undefined}
          style={{ "--row": `${ROW}px` } as CSSProperties}
        >
          <ol className="rows" aria-label="Scenes in reading order">
            {rows.map((row, i) => {
              const { id } = row.scene;
              const name = refLabel(story, { kind: "scene", id });
              return (
                <ActionRow
                  key={id}
                  name={name}
                  items={() => menu({ kind: "scene", id }, { at: "row" })}
                  className="record-row scene-order-row"
                  {...(writable
                    ? {
                        ...dnd.drag(id),
                        ...dnd.drop(
                          "y",
                          (source, after) =>
                            void move(
                              moveSceneBeside(story, source, id, after),
                            ),
                        ),
                        onKeyDown: (event) => {
                          const step =
                            event.key === "ArrowUp"
                              ? -1
                              : event.key === "ArrowDown"
                                ? 1
                                : null;
                          if (!event.altKey || step === null) return;
                          event.preventDefault();
                          void move(stepScene(story, id, step));
                        },
                      }
                    : {})}
                >
                  <span className="row-number num">
                    {sceneNumbers.get(id)?.position}
                  </span>
                  <RecordRef
                    subject={{ kind: "scene", id }}
                    className="row-link"
                  >
                    {name}
                  </RecordRef>
                  <span className="row-place row-end">{place(row, i)}</span>
                  {row.time && (
                    <span className="visually-hidden">
                      {row.flashback ? "flashback to " : "in "}
                      {positionYear(row.time)}
                    </span>
                  )}
                </ActionRow>
              );
            })}
          </ol>
          {graph && <ChronologyGraph rows={rows} graph={graph} />}
        </div>
      )}
      {questions.length > 0 && <ReaderQuestions />}
    </PlanningPage>
  );
}

/** One point a row, story time from left to right, the years along the top. */
function ChronologyGraph({
  rows,
  graph,
}: {
  rows: readonly SceneRowData[];
  graph: Chronology;
}) {
  const height = rows.length * ROW;
  const y = (i: number) => (i + 0.5) * ROW;
  // Scenes with no date are passed over; the line goes on to the next.
  const placed = graph.at.flatMap((at, i) => (at === null ? [] : [{ at, i }]));
  const line = placed
    .map(({ at, i }, n) => {
      const from = placed[n - 1];
      if (!from) return `M${at * 100} ${y(i)}`;
      const middle = (y(from.i) + y(i)) / 2;
      return `C${from.at * 100} ${middle} ${at * 100} ${middle} ${at * 100} ${y(i)}`;
    })
    .join("");
  return (
    <div className="chronology">
      <div className="chronology-axis" aria-hidden="true">
        {graph.ticks.map((tick) => (
          <span
            key={tick.at}
            className="time num"
            data-edge={
              tick.at === 0 ? "start" : tick.at === 1 ? "end" : undefined
            }
            style={{ left: `${tick.at * 100}%` }}
          >
            {tick.label}
          </span>
        ))}
      </div>
      <svg
        height={height}
        role="img"
        aria-label="Where each scene falls in story time, in reading order"
      >
        {graph.ticks.map((tick) => (
          <line
            key={tick.at}
            className="chronology-tick"
            x1={`${tick.at * 100}%`}
            x2={`${tick.at * 100}%`}
            y1={0}
            y2={height}
          />
        ))}
        <svg
          width="100%"
          height={height}
          viewBox={`0 0 100 ${height}`}
          preserveAspectRatio="none"
          aria-hidden="true"
        >
          <path className="chronology-line" d={line} />
        </svg>
        {placed.map(({ at, i }) => {
          const row = rows[i];
          return (
            row?.time && (
              <circle
                key={row.scene.id}
                className="chronology-point"
                data-flashback={row.flashback || undefined}
                cx={`${at * 100}%`}
                cy={y(i)}
                r={row.flashback ? 5 : 4}
              />
            )
          );
        })}
      </svg>
    </div>
  );
}

/** What the reader is waiting to learn, and the scenes that ask and tell. */
function ReaderQuestions() {
  const { story } = useInspector();
  const menu = useRecordMenu();
  const scene = (position: number) => {
    const s = story.scenes[position - 1];
    return s ? <RecordRef subject={{ kind: "scene", id: s.id }} /> : null;
  };
  return (
    <section aria-labelledby="reader-questions">
      <h2 id="reader-questions" className="section-title">
        Reader questions
      </h2>
      <ul className="rows">
        {readerQuestionRows(story).map((q) => (
          <ActionRow
            key={q.id}
            name={q.question}
            items={() =>
              menu({ kind: "readerQuestion", id: q.id }, { at: "row" })
            }
          >
            <div className="row-body">
              <RecordRef
                subject={{ kind: "readerQuestion", id: q.id }}
                className="row-link"
              />
              <p className="row-line">
                <Dotted
                  items={[
                    q.opens === undefined ? (
                      "never asked"
                    ) : (
                      <>asked in {scene(q.opens)}</>
                    ),
                    q.answered === undefined ? (
                      "not answered"
                    ) : (
                      <>answered in {scene(q.answered)}</>
                    ),
                    breaksOrder(q) && (
                      <span className="row-warning">
                        answered before it is asked
                      </span>
                    ),
                  ]}
                />
              </p>
            </div>
          </ActionRow>
        ))}
      </ul>
    </section>
  );
}

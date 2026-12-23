import { Link } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import { validateDocument } from "~/content/schema";
import type { TellingHow } from "~/story/learning";
import { formatRef, refKey } from "~/story/refs";
import { sceneCheck, viewpointTurnKey } from "~/story/scene-check";
import type { Ref, Story } from "~/story/story";
import { refLabel } from "~/story/touches";
import { useServices, useStore } from "./hooks";
import {
  type Beat,
  beatsAnnotationId,
  parseBeatsRecord,
} from "./passages-model";
import { heldWords } from "./story-words";

/** No DocumentSession or editable annotation controller is needed here. */
export function SceneCheck({ sceneId }: { sceneId: string }) {
  const [open, setOpen] = useState(false);
  const { bible } = useServices();
  const reading = useStore(bible.state);
  const problem = useStore(bible.error);
  useEffect(() => {
    if (open) void bible.refresh();
  }, [open, bible]);
  return (
    <details
      className="scene-check"
      open={open}
      onToggle={(e) => setOpen(e.currentTarget.open)}
    >
      <summary>The story so far</summary>
      {open &&
        (problem || reading.kind !== "ready" ? (
          <output>
            {problem ?? "Reading the story…"}{" "}
            <button
              type="button"
              className="text-button"
              onClick={() => void bible.refresh()}
            >
              Try again
            </button>
          </output>
        ) : (
          <SceneCheckBody story={reading.story} sceneId={sceneId} />
        ))}
    </details>
  );
}

function EvidenceRef({ story, subject }: { story: Story; subject: Ref }) {
  return (
    <Link className="ref" to="/world" search={{ at: formatRef(subject) }}>
      {refLabel(story, subject).replace(/\.$/, "")}
    </Link>
  );
}

function SceneCheckBody({ story, sceneId }: { story: Story; sceneId: string }) {
  const check = useMemo(() => sceneCheck(story, sceneId), [story, sceneId]);
  if (!check) return <p>This scene is in Trash. Restore it to see this.</p>;
  const named = (subject: Ref) => (
    <EvidenceRef story={check.story} subject={subject} />
  );
  const event = (id: string) => named({ kind: "event", id });
  const untold = check.knowledge.filter(
    ({ status, evidence, trackedBy }) =>
      heldWords(status) === "" &&
      evidence.length === 0 &&
      trackedBy.length === 0,
  );
  const told = check.knowledge.filter((row) => !untold.includes(row));
  const who = check.viewpoint
    ? refLabel(check.story, { kind: "actor", id: check.viewpoint.id })
    : null;
  return (
    <div className="scene-check-body">
      <p>
        {check.opens ? (
          <>Opens before {event(check.opens)}.</>
        ) : (
          "Nothing in this scene is placed in time yet, so what comes before it isn’t known."
        )}{" "}
        {check.viewpoint ? (
          <>Told through {named({ kind: "actor", id: check.viewpoint.id })}.</>
        ) : (
          "No viewpoint is set."
        )}
      </p>
      {check.timeProblems.length > 0 && (
        <p>The Timeline contradicts itself, so this order may be wrong.</p>
      )}
      {check.opens &&
        !check.story.timeline.positions.some(
          (p) => p.event === check.opens,
        ) && (
          <p>
            {event(check.opens)} has no date. Only what is set before or after
            it says when it happens.
          </p>
        )}
      <details>
        <summary>What has happened</summary>
        {check.happened.length === 0 ? (
          <p>Nothing yet.</p>
        ) : (
          <ul>
            {check.happened.map((e) => (
              <li key={e.id}>
                {event(e.id)}
                {e.summary && <>: {e.summary}</>}
              </li>
            ))}
          </ul>
        )}
        {check.uncertainEvents.length > 0 && (
          <p>
            May have happened:{" "}
            {check.uncertainEvents.map((e, i) => (
              <span key={e.id}>
                {i > 0 && "; "}
                {event(e.id)}
              </span>
            ))}
            .
          </p>
        )}
      </details>
      <details>
        <summary>
          {who === null ? "What the viewpoint knows" : `What ${who} knows`}
        </summary>
        {check.knowledge.length === 0 && <p>Nothing in the story says yet.</p>}
        <ul>
          {told.map((row) => (
            <li key={refKey(row.ref)}>
              {named(row.ref)}
              {heldWords(row.status) && (
                <>
                  : <strong>{heldWords(row.status)}</strong>
                </>
              )}
              .
              {row.evidence.map(({ record, state }) => (
                <div key={record.id}>
                  {named({ kind: "knowledge", id: record.id })}:{" "}
                  {state === "holds"
                    ? "true as the scene opens"
                    : state === "later"
                      ? "not until later"
                      : state === "ended"
                        ? "no longer"
                        : "perhaps by now"}
                  .
                  {record.since ? (
                    <> From {event(record.since)}.</>
                  ) : (
                    " From the start."
                  )}
                  {record.until && <> Until {event(record.until)}.</>}
                </div>
              ))}
              {row.trackedBy.length > 0 && (
                <div>
                  Others:{" "}
                  {row.trackedBy.map((k, i) => (
                    <span key={k.id}>
                      {i > 0 && "; "}
                      {named({ kind: "knowledge", id: k.id })}
                    </span>
                  ))}
                  .
                </div>
              )}
            </li>
          ))}
        </ul>
        {untold.length > 0 && (
          <p>
            The story doesn’t say about:{" "}
            {untold.map((row, i) => (
              <span key={refKey(row.ref)}>
                {i > 0 && "; "}
                {named(row.ref)}
              </span>
            ))}
            .
          </p>
        )}
      </details>
      <details>
        <summary>What the reader knows</summary>
        {check.before.told.length === 0 && <p>Nothing yet.</p>}
        <ul>
          {check.before.told.map(({ ref, tellings }) => (
            <li key={refKey(ref)}>
              {named(ref)}:{" "}
              {tellings.map((t, i) => {
                const scene = check.story.scenes[t.index];
                return (
                  <span key={`${t.index}:${t.how}`}>
                    {i > 0 && "; "}
                    {TOLD[t.how]} in{" "}
                    {scene
                      ? named({ kind: "scene", id: scene.id })
                      : "a scene that is gone"}
                  </span>
                );
              })}
              .
            </li>
          ))}
        </ul>
        {check.before.withheld.length > 0 && (
          <>
            <p>Held back so far:</p>
            <ul>
              {check.before.withheld.map((ref) => (
                <li key={refKey(ref)}>{named(ref)}</li>
              ))}
            </ul>
          </>
        )}
      </details>
      <details>
        <summary>In this scene</summary>
        {check.depicted.length === 0 ? (
          <p>No events happen here yet.</p>
        ) : (
          <ul>
            {check.depicted.map((e) => (
              <li key={e.id}>
                {event(e.id)}
                {e.summary && <>: {e.summary}</>}
              </li>
            ))}
          </ul>
        )}
        {check.telling.length > 0 && (
          <>
            <p>The reader:</p>
            <ul>
              {check.telling.map(({ how, ref }) => (
                <li key={JSON.stringify([how, refKey(ref)])}>
                  {named(ref)}: {TOLD[how]}.
                </li>
              ))}
            </ul>
          </>
        )}
        {check.changes.length > 0 && (
          <>
            <p>{who}:</p>
            <ul>
              {check.changes.map((t) => (
                <li key={viewpointTurnKey(t)}>
                  {t.turn === "starts" ? "Starts" : "Stops"}{" "}
                  {t.how === "knows" ? "knowing" : "believing"} {named(t.what)}{" "}
                  at {event(t.event)}.
                </li>
              ))}
            </ul>
          </>
        )}
      </details>
      <SavedBeatIntentions story={story} sceneId={sceneId} />
    </div>
  );
}

/** What a scene does with something, as the reader meets it. */
const TOLD: Record<TellingHow, string> = {
  shows: "seen",
  reveals: "revealed",
  implies: "hinted at",
  withholds: "held back",
  plants: "planted",
  paysOff: "paid off",
};

type SavedBeats = {
  attempt: number;
  story: Story;
  beats: readonly Beat[];
  notices: string[];
};

function SavedBeatIntentions({
  story,
  sceneId,
}: {
  story: Story;
  sceneId: string;
}) {
  const { bible } = useServices();
  const documentId = story.scenes.find((s) => s.id === sceneId)?.documentId;
  const [saved, setSaved] = useState<SavedBeats | null>(null);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (!documentId) return;
    let current = true;
    setSaved(null);
    void (async () => {
      const [document, annotation] = await Promise.all([
        bible.storage.documents.load(documentId),
        bible.storage.annotations.load(beatsAnnotationId(documentId)),
      ]);
      if (!current) return;
      const notices: string[] = [];
      if (document.isErr())
        notices.push(
          document.error.kind === "not_found"
            ? "This scene’s prose is missing."
            : "This scene’s prose couldn’t be read.",
        );
      else if (validateDocument(document.value.content).isErr())
        notices.push("This scene’s prose is damaged.");
      let beats: readonly Beat[] = [];
      if (annotation.isErr()) {
        if (annotation.error.kind !== "not_found")
          notices.push("The beats couldn’t be read.");
      } else {
        const parsed = parseBeatsRecord(annotation.value);
        if (annotation.value.documentId !== documentId || parsed.isErr())
          notices.push("The beats are damaged.");
        else beats = parsed.value.beats;
      }
      setSaved({ story, beats, notices, attempt });
    })();
    return () => {
      current = false;
    };
    // The explicit retry re-reads saved data without creating a controller.
  }, [bible, story, documentId, attempt]);
  return (
    <details className="scene-check-beats">
      <summary>Beats</summary>
      {!documentId ? (
        <p>No beats. This scene has no prose yet.</p>
      ) : !saved || saved.story !== story || saved.attempt !== attempt ? (
        <output>Reading the beats…</output>
      ) : (
        <>
          {saved.notices.map((notice) => (
            <output key={notice}>{notice}</output>
          ))}
          {saved.notices.length > 0 && (
            <button
              className="text-button"
              type="button"
              onClick={() => setAttempt((n) => n + 1)}
            >
              Try again
            </button>
          )}
          {saved.beats.length === 0 ? (
            saved.notices.length === 0 && <p>No beats yet.</p>
          ) : (
            <ul>
              {saved.beats.map((beat) => (
                <li key={beat.id}>
                  <strong>{beat.name || "Untitled beat"}</strong>
                  <dl>
                    {[
                      ["Summary", beat.summary],
                      ["Purpose", beat.purpose],
                      ["The reader learns", beat.learns],
                      ["Holds back", beat.holdsBack],
                    ].map(
                      ([label, value]) =>
                        value && (
                          <div key={label}>
                            <dt>{label}</dt>
                            <dd>{value}</dd>
                          </div>
                        ),
                    )}
                  </dl>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </details>
  );
}

import { Link, useRouter } from "@tanstack/react-router";
import { use, useEffect, useMemo, useState } from "react";
import { flushSync } from "react-dom";
import { validateDocument } from "~/content/schema";
import { tellingWords } from "~/story/learning";
import { formatRef, refKey } from "~/story/refs";
import { sceneCheck, viewpointTurnKey } from "~/story/scene-check";
import { sceneOfDocument } from "~/story/scenes";
import type { Ref, Story } from "~/story/story";
import { refLabel } from "~/story/touches";
import { activeTab } from "~/workspace/tabs";
import { PaneIdContext } from "./beside";
import { useServices, useStore } from "./hooks";
import {
  type Beat,
  beatsAnnotationId,
  parseBeatsRecord,
} from "./passages-model";

/** A writing-head link, shared by writers, readers and split-pane mirrors. */
export function SceneCheckLink({ documentId }: { documentId: string }) {
  const router = useRouter();
  const paneId = use(PaneIdContext);
  const { bible, workspace } = useServices();
  const reading = useStore(bible.state);
  const scene =
    reading.kind === "ready"
      ? sceneOfDocument(reading.story, documentId)
      : undefined;
  if (!scene) return null;
  return (
    <Link
      className="scene-check-link ref"
      to="/world"
      search={{ at: formatRef({ kind: "scene", id: scene.id }) }}
      onClick={(event) => {
        if (
          event.button !== 0 ||
          event.ctrlKey ||
          event.metaKey ||
          event.altKey ||
          event.shiftKey
        )
          return;
        if (paneId === undefined) return;
        if (activeTab(workspace.tabs.get()) === documentId) {
          workspace.commands.focusPane(paneId);
          return;
        }
        // A mirror defers focus until activation. A third pane may still
        // own the URL, even at this link's destination. Finish the shell's
        // focus replace before Link pushes, or history batches them together
        // and Back returns to the third pane's page.
        flushSync(() => workspace.commands.focusPane(paneId));
        router.history.flush();
      }}
    >
      At this point
    </Link>
  );
}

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
      <summary>At this point</summary>
      {open &&
        (problem || reading.kind !== "ready" ? (
          <output>
            The story records could not be checked.{" "}
            {problem ?? "Waiting for the story records."}{" "}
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
    <Link
      className="ref"
      to="/world"
      search={{ at: formatRef(subject) }}
      title={formatRef(subject)}
    >
      {refLabel(story, subject)} <small>({formatRef(subject)})</small>
    </Link>
  );
}

function SceneCheckBody({ story, sceneId }: { story: Story; sceneId: string }) {
  const check = useMemo(() => sceneCheck(story, sceneId), [story, sceneId]);
  if (!check)
    return <p>This scene is unavailable. Restore it from Trash to check it.</p>;
  const named = (subject: Ref) => (
    <EvidenceRef story={check.story} subject={subject} />
  );
  const event = (id: string) => named({ kind: "event", id });
  return (
    <div className="scene-check-body">
      <p>
        Recorded evidence only. Beat intentions and prose do not establish
        knowledge here.
      </p>
      <p>
        {check.opens ? (
          <>Opening before {event(check.opens)} happens.</>
        ) : (
          "Opening time is uncertain: no depicted event establishes an ordered opening."
        )}{" "}
        {check.viewpoint ? (
          <>Viewpoint: {named({ kind: "actor", id: check.viewpoint.id })}.</>
        ) : (
          "No viewpoint recorded; character knowledge cannot be checked."
        )}
      </p>
      {check.timeProblems.length > 0 && (
        <p>
          Timeline problems make timing uncertain. Check the Timeline before
          relying on its order.
        </p>
      )}
      {check.opens &&
        !check.story.timeline.positions.some(
          (p) => p.event === check.opens,
        ) && (
          <p>
            The opening event has no clock position. Only recorded relative
            ordering can establish timing.
          </p>
        )}
      <details>
        <summary>What happened before opening</summary>
        {check.happened.length === 0 ? (
          <p>No earlier events established.</p>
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
            Time relative to opening is uncertain for{" "}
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
        <summary>Viewpoint at opening</summary>
        <p>
          Known and believed are distinct. Untracked means the records do not
          establish a holding or ignorance. Only typed references select
          relevant facts.
        </p>
        {check.knowledge.length === 0 && (
          <p>No relevant facts or disclosures recorded.</p>
        )}
        <ul>
          {check.knowledge.map((row) => (
            <li key={refKey(row.ref)}>
              {named(row.ref)}: <strong>{row.status}</strong>.
              {row.evidence.map(({ record, state }) => (
                <div key={record.id}>
                  {named({ kind: "knowledge", id: record.id })}: {record.how}{" "}
                  {named(record.what)};{" "}
                  {state === "holds"
                    ? "holds at opening"
                    : state === "later"
                      ? "begins at or after opening"
                      : state === "ended"
                        ? "ended before opening"
                        : "timing uncertain"}
                  .
                  {record.since ? (
                    <> Begins after {event(record.since)}.</>
                  ) : (
                    " Recorded from the start."
                  )}
                  {record.until && (
                    <> Ends when {event(record.until)} happens.</>
                  )}
                </div>
              ))}
              {row.trackedBy.length > 0 && (
                <div>
                  Other knowledge records:{" "}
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
      </details>
      <details>
        <summary>Prior reader disclosures</summary>
        <p>
          In manuscript order, including accounts, implications and plants; a
          disclosure does not prove an account true.
        </p>
        {check.before.told.length === 0 && (
          <p>No prior disclosures recorded.</p>
        )}
        <ul>
          {check.before.told.map(({ ref, tellings }) => (
            <li key={refKey(ref)}>
              {named(ref)}:{" "}
              {tellings.map((t, i) => {
                const scene = check.story.scenes[t.index];
                return (
                  <span key={`${t.index}:${t.how}`}>
                    {i > 0 && "; "}
                    {tellingWords(t.how)} in{" "}
                    {scene
                      ? named({ kind: "scene", id: scene.id })
                      : "unavailable scene"}
                  </span>
                );
              })}
              .
            </li>
          ))}
        </ul>
        <p>Previously withheld and still untold:</p>
        {check.before.withheld.length === 0 ? (
          <p>None recorded.</p>
        ) : (
          <ul>
            {check.before.withheld.map((ref) => (
              <li key={refKey(ref)}>{named(ref)}</li>
            ))}
          </ul>
        )}
      </details>
      <details>
        <summary>Within this scene</summary>
        <p>
          Depicted events in story order. Unordered events use the Timeline’s
          display order:
        </p>
        {check.depicted.length === 0 ? (
          <p>No depicted events recorded.</p>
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
        <p>Typed disclosures and withheld material:</p>
        {check.telling.length === 0 ? (
          <p>None recorded.</p>
        ) : (
          <ul>
            {check.telling.map(({ how, ref }) => (
              <li key={JSON.stringify([how, refKey(ref)])}>
                {tellingWords(how)} {named(ref)}.
              </li>
            ))}
          </ul>
        )}
        <p>Recorded changes for the viewpoint:</p>
        {check.changes.length === 0 ? (
          <p>No changes recorded.</p>
        ) : (
          <ul>
            {check.changes.map((t) => (
              <li key={viewpointTurnKey(t)}>
                {t.turn === "starts" ? "Begins" : "Ends"}{" "}
                {t.how === "knows" ? "knowing" : "believing"} {named(t.what)} at{" "}
                {event(t.event)}.
              </li>
            ))}
          </ul>
        )}
      </details>
      <SavedBeatIntentions story={story} sceneId={sceneId} />
    </div>
  );
}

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
            ? "The linked prose is missing."
            : "Saved prose could not be read.",
        );
      else if (validateDocument(document.value.content).isErr())
        notices.push("Saved prose is unreadable.");
      let beats: readonly Beat[] = [];
      if (annotation.isErr()) {
        if (annotation.error.kind !== "not_found")
          notices.push("Saved beat intentions could not be read.");
      } else {
        const parsed = parseBeatsRecord(annotation.value);
        if (annotation.value.documentId !== documentId || parsed.isErr())
          notices.push("Saved beat intentions are unreadable.");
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
      <summary>Beat intentions (free text)</summary>
      <p>
        Writer’s plans, separate from typed disclosures above. Saved notes only;
        unsaved edits are not included.
      </p>
      {!documentId ? (
        <p>Planned scene; no prose document or saved beat notes.</p>
      ) : !saved || saved.story !== story || saved.attempt !== attempt ? (
        <output>Reading saved beat intentions…</output>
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
              Try reading saved notes again
            </button>
          )}
          {saved.beats.length === 0 ? (
            <p>
              {saved.notices.some((n) => n.includes("intentions"))
                ? "Beat intentions are unavailable."
                : "No saved beat intentions."}
            </p>
          ) : (
            <ul>
              {saved.beats.map((beat) => (
                <li key={beat.id}>
                  <strong>{beat.name || "Untitled beat"}</strong>
                  <dl>
                    {[
                      ["Summary", beat.summary],
                      ["Purpose", beat.purpose],
                      ["Intends the reader to learn", beat.learns],
                      ["Intends to hold back", beat.holdsBack],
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

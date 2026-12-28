/**
 * Simulate, at the foot of a scene (DESIGN.md, Simulate): who is played, what
 * they are told, what the Director alone is told, and what came of it. The
 * beats aren't shown here. They are in the scene, where they are edited.
 */
import { Link } from "@tanstack/react-router";
import {
  Clapperboard,
  Drama,
  EyeOff,
  Play,
  RotateCw,
  Square,
  TriangleAlert,
  UserPlus,
  Users,
  X,
} from "lucide-react";
import {
  type ReactNode,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from "react";
import { MOST_ACTORS, type PlayerResult } from "~/agent/simulate";
import { createRequestStore } from "~/context/requests";
import { draftOf } from "~/generate/draft";
import { SentPart } from "~/generate/slip-parts";
import type { LlmRequest } from "~/llm/types";
import { momentOf } from "~/story/actor-sim";
import { openingEvents, storyWithBeatLinks } from "~/story/scene-links";
import { sceneOfDocument } from "~/story/scenes";
import type { RetconSuggestion } from "~/story/simulation";
import type { Story } from "~/story/story";
import { refLabel } from "~/story/touches";
import { activeStory } from "~/story/trash";
import { compileChronology } from "~/time/chronology";
import { worldTab } from "~/workspace/tabs";
import { Dialog } from "./dialog";
import { useServices, useSlow, useStore } from "./hooks";
import { MenuButton } from "./menu";
import { RunChange } from "./run-change";
import { isChosen } from "./simulation-plan";
import type { SimulationMode, WhenChosen } from "./simulation-setup";
import {
  type CallProblem,
  type EditEffects,
  EFFECT_NAMES,
  editEffects,
  outcomeOf,
  partName,
} from "./simulation-words";
import type { Simulation } from "./simulations";
import { SYNC_WORDS } from "./sync-words";
import "./story-tree.css";
import "./simulation.css";

const icon = { size: 16, "aria-hidden": true } as const;

export function Simulate({
  documentId,
  readOnly,
}: {
  documentId: string;
  readOnly: boolean;
}) {
  const { simulations, bible } = useServices();
  useStore(simulations.all);
  useStore(simulations.setups.state);
  const reading = useStore(bible.state);
  const story = useMemo(
    () => (reading.kind === "ready" ? activeStory(reading.story) : null),
    [reading],
  );
  if (!story || !sceneOfDocument(story, documentId)) return null;
  const working = (["scene", "next"] as const).find(
    (mode) => simulations.at(documentId, mode, story)?.running,
  );
  const opened = simulations.setups.opened(documentId);
  const isLast = story.scenes.at(-1)?.documentId === documentId;
  // Whatever else goes, Stop stays while there is something to stop.
  const mode =
    working ?? (readOnly || (opened === "next" && !isLast) ? null : opened);
  return (
    mode && (
      <Strip
        key={`${documentId} ${mode}`}
        documentId={documentId}
        mode={mode}
        story={story}
      />
    )
  );
}

/** Whether the story says when the scene opens; why not, if it doesn't. */
function placeOf(story: Story, documentId: string) {
  const scene = sceneOfDocument(story, documentId);
  if (!scene) return "placed";
  const placed = momentOf(story, compileChronology(story.timeline, []), {
    sceneId: scene.id,
  }).isOk();
  if (placed) return "placed";
  const linked = storyWithBeatLinks(story);
  const own = linked.scenes.find(({ id }) => id === scene.id);
  // It shows several, and nothing says which is first.
  return own && openingEvents(linked, own).length > 0 ? "unordered" : "none";
}

function Strip({
  documentId,
  mode,
  story,
}: {
  documentId: string;
  mode: SimulationMode;
  story: Story;
}) {
  const { simulations, models } = useServices();
  const { setups } = simulations;
  const profile = useStore(models.agent);
  const arriving = useStore(simulations.arriving);
  const run = simulations.at(documentId, mode, story);
  const setup = setups.of(documentId, mode);
  const actors = simulations.actorsOf(story, documentId, mode);
  const place = useMemo(
    () => (mode === "scene" ? placeOf(story, documentId) : "placed"),
    [story, documentId, mode],
  );
  const placed =
    mode === "next" ? isChosen(story, setup.when) : place === "placed";
  const ready = profile !== null && actors.length > 0 && placed;
  /** Whether it was asked to go on with something missing, which is marked. */
  const [asked, setAsked] = useState(false);
  const strip = useRef<HTMLElement>(null);
  /** Goes to the first thing that is missing. */
  const ask = () => {
    setAsked(true);
    strip.current
      ?.querySelector<HTMLElement>(
        "[data-needed]:not(div), div[data-needed] [aria-haspopup]",
      )
      ?.focus();
  };
  const title = useId();
  const head = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (arriving?.documentId !== documentId) return;
    simulations.arriving.set(null);
    head.current?.focus({ preventScroll: true });
    if (arriving.scroll)
      head.current?.parentElement?.scrollIntoView?.({ block: "start" });
  }, [arriving, documentId, simulations]);
  const busy = run?.running != null;
  // What is being saved is over in a moment, and whole.
  const canStop = busy && run.running !== "saving";
  const close = () => {
    const page = head.current?.closest(".pane, body");
    setups.open(documentId, null);
    requestAnimationFrame(() =>
      page
        ?.querySelector<HTMLElement>(`[data-simulate="${mode}"]`)
        ?.focus({ preventScroll: true }),
    );
  };
  const start = () => {
    if (busy) return;
    if (!ready) return ask();
    setAsked(false);
    void simulations.run(documentId, mode);
  };
  const again =
    run?.players.some(({ outcome }) => outcome.ok) === true && !busy;
  return (
    <section
      className="simulate"
      aria-labelledby={title}
      ref={strip}
      data-asked={asked || undefined}
    >
      <h2
        id={title}
        ref={head}
        tabIndex={-1}
        className="section-title simulate-title"
      >
        {mode === "next" ? "Simulate the next scene" : "Simulate this scene"}
        {!busy && (
          <button
            type="button"
            className="icon-button"
            aria-label="Close Simulate"
            title="Close"
            onClick={close}
          >
            <X {...icon} />
          </button>
        )}
      </h2>
      <form
        className="simulate-setup"
        onSubmit={(event) => {
          event.preventDefault();
          start();
        }}
        onKeyDown={(event) => {
          if (event.key !== "Enter" || !(event.ctrlKey || event.metaKey))
            return;
          event.preventDefault();
          start();
        }}
      >
        {(mode === "next" || place !== "placed") && (
          <Opens
            documentId={documentId}
            mode={mode}
            story={story}
            unordered={place === "unordered"}
            asked={asked}
            onMissing={ask}
            onPlaced={() => head.current?.focus({ preventScroll: true })}
          />
        )}
        <fieldset className="simulate-side">
          <legend>
            <Users {...icon} />
            Characters
          </legend>
          <Characters
            documentId={documentId}
            mode={mode}
            story={story}
            chosen={actors}
          />
          <label className="field">
            What they all see and hear
            <textarea
              rows={2}
              value={setup.situation}
              onChange={(event) =>
                setups.set(documentId, mode, { situation: event.target.value })
              }
            />
          </label>
        </fieldset>
        <fieldset className="simulate-side" data-secret="">
          <legend>
            <Clapperboard {...icon} />
            Director
          </legend>
          <label className="field">
            <span className="simulate-secret">
              <EyeOff {...icon} />
              Secret from the characters
            </span>
            <textarea
              rows={2}
              value={setup.directorNotes}
              onChange={(event) =>
                setups.set(documentId, mode, {
                  directorNotes: event.target.value,
                })
              }
            />
          </label>
        </fieldset>
      </form>
      {run && <Outcome key={run.id} run={run} story={story} />}
      <div className="simulate-foot">
        {/* One button, so that the focus stays on it as it turns. */}
        <button
          type="button"
          className={canStop ? "button" : "button button-primary"}
          aria-disabled={(busy && !canStop) || undefined}
          title={
            canStop
              ? "Stop, and keep the moves that came back"
              : ready
                ? "Play the characters, and add the Director’s beats (Ctrl+Enter)"
                : "Choose when it opens and who is in it first"
          }
          onClick={() => (canStop ? simulations.stop(run.id) : start())}
        >
          {canStop ? (
            <Square size={16} fill="currentColor" aria-hidden="true" />
          ) : (
            <Play {...icon} />
          )}
          {canStop ? "Stop" : "Run"}
        </button>
        {again && run && (
          <button
            type="button"
            className="button"
            title="Ask the Director again over the same moves. Beats you changed or wrote under stay."
            onClick={() => void simulations.regenerate(run.id)}
          >
            <RotateCw {...icon} />
            {run.director?.problem || !run.proposal
              ? "Ask the Director again"
              : "Regenerate Director"}
          </button>
        )}
        {profile === null ? (
          <Link
            to="/settings"
            search={{ section: "defaults" }}
            className="ref"
            data-needed=""
          >
            Set up a model
          </Link>
        ) : (
          <output className="simulate-status">{statusOf(run)}</output>
        )}
      </div>
    </section>
  );
}

function statusOf(run: Simulation | undefined): string {
  if (!run) return "";
  const { running, answered, actorIds } = run;
  switch (running) {
    case "players":
      return `${answered} of ${actorIds.length} ${actorIds.length === 1 ? "character" : "characters"} answered`;
    case "director":
      return "The Director is answering";
    case "saving":
      return "Adding the beats";
    case null:
      return "";
  }
}

// ------------------------------------------------------------------- Setting up

const HOW = { at: "At", after: "After", new: "At a new event" } as const;

/** When the scene opens, where the story doesn't say. */
function Opens({
  documentId,
  mode,
  story,
  unordered,
  asked,
  onMissing,
  onPlaced,
}: {
  documentId: string;
  mode: SimulationMode;
  story: Story;
  unordered: boolean;
  /** Whether what is missing here is marked. */
  asked: boolean;
  onMissing: () => void;
  onPlaced: () => void;
}) {
  const { simulations, workspace } = useServices();
  const [problem, setProblem] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const { events } = story.timeline;
  const saved = simulations.setups.of(documentId, mode).when;
  const none = events.length === 0;
  const when: WhenChosen = none
    ? { how: "new", eventId: "" }
    : saved && saved.how !== "new"
      ? saved
      : { how: mode === "next" ? "after" : "at", eventId: "" };
  const set = (part: Partial<WhenChosen>) => {
    setProblem(null);
    simulations.setups.set(documentId, mode, { when: { ...when, ...part } });
  };
  const chosen = isChosen(story, saved);
  if (unordered)
    return (
      <div className="simulate-opens">
        <p>Nothing says which of this scene’s events comes first.</p>
        <button
          type="button"
          className="button button-small"
          data-needed=""
          onClick={() => workspace.commands.showTab(worldTab("timeline"))}
        >
          Order them on the Timeline
        </button>
      </div>
    );
  return (
    <fieldset className="simulate-opens">
      <legend>When it opens</legend>
      <div className="simulate-when">
        {none ? (
          <label className="simulate-new">
            <input
              type="checkbox"
              data-needed={!chosen || undefined}
              aria-invalid={(asked && !chosen) || undefined}
              checked={saved?.how === "new"}
              onChange={(event) =>
                simulations.setups.set(documentId, mode, {
                  when: event.target.checked ? when : null,
                })
              }
            />
            {HOW.new}
          </label>
        ) : (
          <>
            <select
              aria-label="At or after"
              value={when.how}
              onChange={(event) =>
                set({ how: event.target.value === "at" ? "at" : "after" })
              }
            >
              <option value="at">{HOW.at}</option>
              <option value="after">{HOW.after}</option>
            </select>
            <select
              aria-label="Event"
              data-needed={!chosen || undefined}
              aria-invalid={(asked && !chosen) || undefined}
              value={chosen ? when.eventId : ""}
              onChange={(event) => set({ eventId: event.target.value })}
            >
              <option value="" disabled>
                Choose an event
              </option>
              {events.map(({ id, label }) => (
                <option key={id} value={id}>
                  {label.trim() || "Untitled event"}
                </option>
              ))}
            </select>
          </>
        )}
        {mode === "scene" && (
          <button
            type="button"
            className="button"
            data-needed={chosen || undefined}
            aria-disabled={saving || undefined}
            onClick={() => {
              if (saving) return;
              if (!chosen) return onMissing();
              setSaving(true);
              void simulations.place(documentId).then((refused) => {
                setSaving(false);
                setProblem(refused);
                if (refused === null) onPlaced();
              });
            }}
          >
            Place the scene
          </button>
        )}
      </div>
      {problem && (
        <p className="simulate-problem" role="alert">
          {problem}
        </p>
      )}
    </fieldset>
  );
}

function Characters({
  documentId,
  mode,
  story,
  chosen,
}: {
  documentId: string;
  mode: SimulationMode;
  story: Story;
  chosen: readonly string[];
}) {
  const { simulations } = useServices();
  const box = useRef<HTMLDivElement>(null);
  const set = (actors: readonly string[]) =>
    simulations.setups.set(documentId, mode, { actors });
  const name = (id: string) =>
    refLabel(story, { kind: "actor", id }) || "Unnamed";
  const full = chosen.length >= MOST_ACTORS;
  return (
    <div
      className="next-links"
      ref={box}
      data-needed={chosen.length === 0 || undefined}
    >
      {chosen.map((id) => (
        <button
          key={id}
          type="button"
          className="next-link"
          aria-label={`Take out ${name(id)}`}
          title="Press to take them out"
          onClick={() => {
            set(chosen.filter((each) => each !== id));
            // The one pressed is gone, and the keyboard with it.
            box.current
              ?.querySelector<HTMLElement>("[aria-haspopup]")
              ?.focus({ preventScroll: true });
          }}
        >
          {name(id)}
          <X size={12} aria-hidden="true" />
        </button>
      ))}
      <MenuButton
        label="Add a character"
        title={full ? `At most ${MOST_ACTORS} at once` : "Add a character"}
        icon={UserPlus}
        items={() =>
          story.actors.length === 0
            ? [
                {
                  label: "No characters in this world yet",
                  disabled: true,
                  run: () => {},
                },
              ]
            : story.actors.map(({ id }) => {
                const on = chosen.includes(id);
                return {
                  label: name(id),
                  checked: on,
                  disabled: full && !on,
                  run: () =>
                    set(
                      on
                        ? chosen.filter((each) => each !== id)
                        : [...chosen, id],
                    ),
                };
              })
        }
      />
    </div>
  );
}

// --------------------------------------------------------------- What came of it

/** Two answers can suggest the same in words and not in what it would do. */
const keys = new WeakMap<RetconSuggestion, number>();
let given = 0;
function keyOf(suggestion: RetconSuggestion): number {
  const key = keys.get(suggestion) ?? ++given;
  keys.set(suggestion, key);
  return key;
}

function Outcome({ run, story }: { run: Simulation; story: Story }) {
  const { undo } = useServices();
  const views = useStore(undo.runs);
  const { proposal, director, players, running, problem } = run;
  const name = (id: string) =>
    refLabel(story, { kind: "actor", id }) || "Unnamed";
  // One that was undone uncovers the one before it, with its own Undo.
  const undone = [...run.changes]
    .reverse()
    .findIndex((change) => views.get(change)?.undone !== true);
  const changes = undone === -1 ? run.changes : run.changes.slice(-1 - undone);
  const line =
    running || problem || players.length === 0
      ? ""
      : outcomeOf({ ...run, written: run.changes.length > 0 });
  // Those pressed keep their Undo when the Director has answered again.
  const suggestions = [
    ...new Set([
      ...run.upstream.keys(),
      ...(proposal?.retconSuggestions ?? []),
    ]),
  ];
  return (
    <div className="simulate-outcome">
      {problem && (
        <p className="simulate-problem" role="alert">
          <TriangleAlert {...icon} />
          {problem}
        </p>
      )}
      {line && <p className="simulate-line">{line}</p>}
      {director && (
        <section aria-label="What the Director says">
          <h3 className="simulate-part">
            Director
            <Sent
              id={director.requestId}
              reply={director.reply}
              of="the Director"
            />
          </h3>
          {director.problem && <Failed problem={director.problem} />}
          {proposal?.summary && (
            <p className="simulate-summary">{proposal.summary}</p>
          )}
        </section>
      )}
      {changes.map((change) => (
        <RunChange
          key={change}
          change={change}
          running={running !== null}
          label="What the run changed"
        />
      ))}
      {run.kept.length > 0 && (
        <p className="simulate-line">
          Kept, because you changed, moved or wrote under them:{" "}
          {run.kept.map((beat) => `“${beat}”`).join(", ")}
        </p>
      )}
      {players.length > 0 && (
        <section aria-label="Moves">
          <h3 className="simulate-part">Moves</h3>
          <ul className="simulate-moves">
            {players.map((player) => (
              <li key={player.actorId}>
                <Move player={player} name={name(player.actorId)} />
              </li>
            ))}
          </ul>
        </section>
      )}
      {suggestions.length > 0 && (
        <section aria-label="Changes upstream">
          <h3 className="simulate-part">Changes upstream</h3>
          <ul className="simulate-upstream">
            {suggestions.map((suggestion) => (
              <li key={keyOf(suggestion)}>
                <Suggestion run={run} suggestion={suggestion} story={story} />
              </li>
            ))}
          </ul>
        </section>
      )}
      {proposal && proposal.dropped.length > 0 && (
        <section aria-label="Left out">
          <h3 className="simulate-part">Left out of the Director’s answer</h3>
          <ul className="simulate-dropped">
            {proposal.dropped.map((part) => (
              <li key={part.path}>
                {partName(part)}: “{part.said}”, because {part.reason}
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}

const MOVE_NAMES = [
  ["intent", "Wants"],
  ["action", "Does"],
  ["spokenOrInternal", "Says or thinks"],
  ["reasoning", "Why"],
  ["wouldChangeMindIf", "Would act otherwise if"],
] as const;

function Move({ player, name }: { player: PlayerResult; name: string }) {
  const { outcome, requestId, reply } = player;
  const [open, setOpen] = useState(false);
  if (!outcome.ok)
    return (
      <div className="simulate-move">
        <p className="simulate-who">
          {name}
          <Sent id={requestId} reply={reply} of={name} />
        </p>
        <Failed problem={outcome.problem} />
      </div>
    );
  const { move } = outcome;
  return (
    <details
      className="simulate-move"
      open={open}
      onToggle={(event) => setOpen(event.currentTarget.open)}
    >
      <summary>
        <span className="simulate-who">{name}</span>
        {!open && (
          <span className="simulate-action">{move.action || move.intent}</span>
        )}
      </summary>
      <dl>
        {MOVE_NAMES.map(
          ([field, label]) =>
            move[field] !== "" && (
              <div key={field}>
                <dt>{label}</dt>
                <dd>{move[field]}</dd>
              </div>
            ),
        )}
      </dl>
      <Sent id={requestId} reply={reply} of={name} />
    </details>
  );
}

const Failed = ({ problem }: { problem: CallProblem }) => (
  <p className="simulate-problem">
    <TriangleAlert {...icon} />
    {problem.kind === "cancelled" ? "Stopped" : "Failed"}. {problem.message}
  </p>
);

function Suggestion({
  run,
  suggestion,
  story,
}: {
  run: Simulation;
  suggestion: RetconSuggestion;
  story: Story;
}) {
  const { simulations } = useServices();
  const { change, why, check } = suggestion;
  const done = run.upstream.get(suggestion);
  // As the run found them. The story may have moved on, so pressing it plans
  // the edit again.
  const [effects] = useState<EditEffects | null>(() =>
    check.kind === "checked" ? editEffects(story, check.diff) : null,
  );
  const kinds = (Object.keys(EFFECT_NAMES) as (keyof EditEffects)[]).filter(
    (kind) => effects && effects[kind].length > 0,
  );
  return (
    <>
      <p className="simulate-change">{change}</p>
      {why && <p className="simulate-why">{why}</p>}
      {check.kind === "not_checked" ? (
        <p className="simulate-line">Not checked. {check.reason}</p>
      ) : (
        <>
          {effects && kinds.length > 0 ? (
            <dl className="simulate-effects">
              {kinds.map((kind) => (
                <div key={kind}>
                  <dt>{EFFECT_NAMES[kind]}</dt>
                  {effects[kind].map((line, i) => (
                    // biome-ignore lint/suspicious/noArrayIndexKey: a fixed text
                    <dd key={i}>{line}</dd>
                  ))}
                </div>
              ))}
            </dl>
          ) : (
            <p className="simulate-line">
              Adds no problem, resolves none and moves nothing.
            </p>
          )}
          {done?.change ? (
            <RunChange
              change={done.change}
              running={run.running !== null}
              label="What this changed"
            />
          ) : (
            <button
              type="button"
              className="button button-small"
              aria-disabled={done?.saving || run.running !== null || undefined}
              onClick={() => {
                if (!run.running) void simulations.change(run.id, suggestion);
              }}
            >
              Make this change
            </button>
          )}
          {done?.problem && (
            <p className="simulate-problem" role="alert">
              <TriangleAlert {...icon} />
              {done.problem}
            </p>
          )}
        </>
      )}
    </>
  );
}

// ---------------------------------------------------------------- What was sent

function Sent({
  id,
  reply,
  of,
}: {
  id: string | null;
  reply: string | null;
  of: string;
}) {
  const [open, setOpen] = useState(false);
  if (id === null) return null;
  return (
    <>
      <button
        type="button"
        className="text-action simulate-sent"
        aria-label={`What was sent for ${of}`}
        onClick={() => setOpen(true)}
      >
        What was sent
      </button>
      {open && (
        // biome-ignore lint/a11y/noStaticElementInteractions: keeps the page's own keys from reaching through the dialog
        <div onKeyDown={(event) => event.stopPropagation()}>
          <Dialog
            title={`What was sent for ${of}`}
            onClose={() => setOpen(false)}
            wide
            easy
          >
            <SentRequest id={id} reply={reply} />
          </Dialog>
        </div>
      )}
    </>
  );
}

function SentRequest({ id, reply }: { id: string; reply: string | null }) {
  const { behindText } = useServices();
  const [found, setFound] = useState<LlmRequest | string | null>(null);
  useEffect(() => {
    let current = true;
    void createRequestStore(behindText)
      .load(id)
      .then((result) => {
        if (current)
          setFound(
            result.match(
              ({ request }) => request,
              () => "The request couldn’t be read.",
            ),
          );
      });
    return () => {
      current = false;
    };
  }, [behindText, id]);
  const slow = useSlow(found === null);
  if (found === null)
    return slow ? <p className="field-hint">{SYNC_WORDS.fetching}</p> : null;
  if (typeof found === "string")
    return (
      <p className="field-hint" role="alert">
        {found}
      </p>
    );
  const { input, parameters } = draftOf(found);
  const parts: ReactNode =
    input?.kind === "chat"
      ? input.messages.map(({ role, content }, i) => (
          <SentPart
            // biome-ignore lint/suspicious/noArrayIndexKey: a request's messages never reorder
            key={i}
            label={role === "system" ? "Instructions" : "What it was told"}
            kind={role}
            value={content}
          />
        ))
      : null;
  return (
    <div className="context-viewer">
      {parts}
      <SentPart
        label="Parameters (JSON)"
        kind="parameters"
        value={parameters}
        code
      />
      {reply !== null && (
        <SentPart
          label="Answer"
          kind="assistant"
          value={reply}
          state="as it came"
        />
      )}
    </div>
  );
}

/** The ways in: from the end of the last scene, and from a scene's bar. */
export function SimulateButton({ documentId }: { documentId: string }) {
  const { simulations } = useServices();
  return (
    <button
      type="button"
      className="button button-ghost button-small"
      data-simulate="next"
      title="Play the next scene out with its characters"
      onClick={() => simulations.open(documentId, "next")}
    >
      <Drama {...icon} />
      Simulate
    </button>
  );
}

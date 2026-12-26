/**
 * When an event happens, changed on its row of the Timeline or with the rest
 * of it (`./event-editor.tsx`): a date in one of the world's eras, or what it
 * comes before or after. What is typed is kept
 * as any other form's is.
 */
import { X } from "lucide-react";
import { err } from "neverthrow";
import { nanoid } from "platejs";
import {
  type ReactNode,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { erasOf } from "~/story/eras";
import { refLabel } from "~/story/touches";
import type { Position, TimeRelation } from "~/time/timeline";
import { WORLD_FRAME } from "~/time/timeline";
import { type StoryEdit, useBibleEdits } from "./bible-edit";
import { FieldProblem, refused } from "./field-problem";
import { type OpenForm, useFormDraft } from "./form-drafts";
import { worldPosition } from "./inspector-model";
import { event, quoted, RecordRef, useInspector } from "./inspector-parts";
import { Segmented } from "./segmented";
import {
  coordinate,
  eventRelations,
  openWhen,
  RELATION_WORDS,
  readWhen,
  refreshWhen,
  relatable,
  type WhenDraft,
  type WhenProblem,
  whenShifted,
  whenTyped,
} from "./timeline-model";

const RELATIONS = Object.keys(RELATION_WORDS) as TimeRelation[];

interface Draft extends WhenDraft {
  readonly by: "date" | "event";
  readonly relation: TimeRelation;
  readonly other: string;
}

/** When an event happens, which opens the form that sets it. */
export function WhenButton({
  id,
  position,
  open,
  toggle,
}: {
  id: string;
  position: Position | undefined;
  /** Whether its form is. */
  open: boolean;
  toggle: () => void;
}) {
  const { story } = useInspector();
  const { writable } = useBibleEdits();
  const button = useRef<HTMLButtonElement>(null);
  const was = useRef(open);
  // Back from the form to where it was opened, unless focus has gone on.
  useLayoutEffect(() => {
    if (was.current && !open && document.activeElement === document.body)
      button.current?.focus();
    was.current = open;
  }, [open]);
  const text = position && coordinate(story, position);
  const name = quoted(story, event(id));
  if (!writable)
    return text ? <span className="tabular time">{text}</span> : null;
  return (
    <button
      ref={button}
      type="button"
      className={text ? "when tabular time" : "when when-unset"}
      aria-expanded={open}
      aria-label={
        text ? `${text}, when ${name} happens` : `Set date of ${name}`
      }
      onClick={toggle}
    >
      {text ?? "Set date"}
    </button>
  );
}

export function WhenForm({
  id,
  position,
  era = "",
  form,
  focus,
}: {
  id: string;
  position: Position | undefined;
  /** The era a first date starts in. */
  era?: string | undefined;
  form: OpenForm;
  /** Whether it was just asked for, and takes the caret. One that comes with
   * the page, or moves with its row to another era, leaves focus alone. */
  focus: () => boolean;
}) {
  const { story } = useInspector();
  const { pending, edit } = useBibleEdits();
  const name = quoted(story, event(id));
  // The eras can change while this is open, and so can the date.
  const now = openWhen(story, position, era);
  const [draft, setTyped] = useFormDraft<Draft>(
    form,
    { ...now, by: "date", relation: "after", other: "" },
    {
      name: `When ${name} happens`,
      text: ({ start, end, precision }) =>
        [start, end, precision].filter(Boolean).join(", "),
      dirty: (typed) => whenTyped(typed) || typed.other !== "",
    },
  );
  const typed = refreshWhen(draft, now);
  const [problem, setProblem] = useState<WhenProblem | null>(null);
  const element = useRef<HTMLFormElement>(null);
  // biome-ignore lint/correctness/useExhaustiveDependencies: as it opens
  useLayoutEffect(() => {
    if (focus())
      element.current
        ?.querySelector<HTMLElement>("input:not([type=radio]), select")
        ?.focus();
  }, []);
  const change = (next: Partial<Draft>) => {
    setProblem(null);
    // A date typed now is typed over what the story has now. Which eras the
    // rest of it was typed in stays, until `save` has asked about them.
    const over =
      "start" in next || "era" in next || "end" in next
        ? { opened: { ...typed.opened, when: now.opened.when } }
        : {};
    setTyped({ ...typed, ...over, ...next });
  };
  const run = (command: StoryEdit, done: string) => {
    if (pending) return;
    void edit(command, done).then((saved) => {
      if (saved) form.close();
    });
  };
  const save = () => {
    if (typed.by === "event") {
      if (typed.other === "") return;
      return run(
        {
          type: "constrain",
          id: nanoid(10),
          a: id,
          relation: typed.relation,
          b: typed.other,
        },
        `${name} is now ${RELATION_WORDS[typed.relation]} ${quoted(story, event(typed.other))}.`,
      );
    }
    const shifted = whenShifted(story, typed);
    if (shifted) {
      // Said once: set again, it is meant as the eras have it now.
      change({ opened: now.opened });
      return setProblem(shifted);
    }
    const read = readWhen(story, typed);
    if (read.isErr()) return setProblem(read.error);
    const next = read.value;
    if (
      position?.start === next.start &&
      position.end === next.end &&
      position.precision === (next.precision ?? null)
    )
      return form.close();
    run(
      {
        type: "setPosition",
        // The date and how exact it is are one record: whichever of them wasn't
        // typed here is as the story has it by then, and so are the eras.
        plan: (then) => {
          const latest = refreshWhen(
            typed,
            openWhen(then, worldPosition(then, id), era),
          );
          const moved = whenShifted(then, latest);
          if (moved) return err(moved.message);
          return readWhen(then, latest)
            .map((position) => ({
              type: "setPosition" as const,
              event: id,
              frame: WORLD_FRAME,
              position,
            }))
            .mapErr(({ message }) => message);
        },
      },
      `${name} is now dated ${coordinate(story, { ...next, event: id, frame: WORLD_FRAME, precision: null, authority: { level: "asserted" } })}.`,
    );
  };
  return (
    <form
      ref={element}
      className="when-form"
      aria-label={`When ${name} happens`}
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
      <Segmented
        label="Place it by"
        options={[
          { value: "date", label: "Date" },
          { value: "event", label: "Another event" },
        ]}
        value={typed.by}
        onChange={(by) => change({ by })}
      />
      {typed.by === "date" ? (
        <DateFields typed={typed} change={change} problem={problem} />
      ) : (
        <EventFields id={id} typed={typed} change={change} />
      )}
      <div className="actions">
        <button
          type="submit"
          className="button"
          disabled={
            pending ||
            (typed.by === "date"
              ? typed.start.trim() === ""
              : typed.other === "")
          }
        >
          {typed.by === "date" ? "Set date" : "Add"}
        </button>
        {typed.by === "date" && position && (
          <button
            type="button"
            className="button button-ghost"
            disabled={pending}
            onClick={() =>
              run(
                {
                  type: "setPosition",
                  event: id,
                  frame: WORLD_FRAME,
                  position: null,
                },
                `${name} has no date now.`,
              )
            }
          >
            Remove date
          </button>
        )}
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

function DateFields({
  typed,
  change,
  problem,
}: {
  typed: Draft;
  change: (next: Partial<Draft>) => void;
  problem: WhenProblem | null;
}) {
  const { story } = useInspector();
  const eras = erasOf(story);
  const inYears = story.timeline.worldUnit === "year";
  /** The era was removed while this was open. */
  const gone =
    inYears && typed.era !== "" && !eras.some((era) => era.id === typed.era);
  const id = useId();
  const field = (
    name: "start" | "end",
    label: string,
    placeholder: string,
  ): ReactNode => (
    <label className="field">
      {label}
      <input
        type="text"
        className="tabular"
        value={typed[name]}
        placeholder={placeholder}
        onChange={(e) => change({ [name]: e.target.value })}
        {...refused(
          `${id}-${name}`,
          problem?.field === name ? problem.message : undefined,
        )}
      />
    </label>
  );
  return (
    <div className="when-fields">
      {field(
        "start",
        inYears ? "Year or date" : `Which ${story.timeline.worldUnit}`,
        inYears ? "312 or 312-10-04" : "12",
      )}
      {(eras.length > 0 || gone) && (
        <label className="field">
          Era
          <select
            value={typed.era}
            onChange={(e) => change({ era: e.target.value })}
          >
            {gone && <option value={typed.era}>Removed</option>}
            {eras.map((era) => (
              <option key={era.id} value={era.id}>
                {era.label}, {era.name}
              </option>
            ))}
            <option value="">None</option>
          </select>
        </label>
      )}
      {field("end", "Until", "Optional")}
      <label className="field">
        How exact
        <input
          type="text"
          value={typed.precision}
          placeholder="Optional"
          onChange={(e) => change({ precision: e.target.value })}
        />
      </label>
      {problem && (
        <FieldProblem id={`${id}-${problem.field}`}>
          {`${problem.message}.`}
        </FieldProblem>
      )}
    </div>
  );
}

function EventFields({
  id,
  typed,
  change,
}: {
  id: string;
  typed: Draft;
  change: (next: Partial<Draft>) => void;
}) {
  const { story } = useInspector();
  const { pending, edit } = useBibleEdits();
  const relations = eventRelations(story, id);
  const first = useRef<HTMLSelectElement>(null);
  return (
    <>
      {relations.length > 0 && (
        <ul className="when-relations" aria-label="Set already">
          {relations.map(({ id: constraint, relation, other }) => {
            const said = `${RELATION_WORDS[relation]} ${refLabel(story, event(other))}`;
            return (
              <li key={constraint}>
                <span>
                  {RELATION_WORDS[relation]}{" "}
                  <RecordRef subject={event(other)} />
                </span>
                <button
                  type="button"
                  className="icon-button"
                  aria-label={`Remove “${said}”`}
                  title="Remove"
                  disabled={pending}
                  onClick={() => {
                    // The row it was pressed in goes with it.
                    first.current?.focus();
                    void edit(
                      { type: "removeConstraint", id: constraint },
                      `${quoted(story, event(id))} is no longer ${said}.`,
                    );
                  }}
                >
                  <X size={16} aria-hidden="true" />
                </button>
              </li>
            );
          })}
        </ul>
      )}
      <div className="when-fields">
        <label className="field">
          It happens
          <select
            ref={first}
            value={typed.relation}
            onChange={(e) =>
              change({
                relation:
                  RELATIONS.find((each) => each === e.target.value) ?? "after",
              })
            }
          >
            {RELATIONS.map((relation) => (
              <option key={relation} value={relation}>
                {RELATION_WORDS[relation]}
              </option>
            ))}
          </select>
        </label>
        <label className="field when-other">
          Event
          <select
            value={typed.other}
            onChange={(e) => change({ other: e.target.value })}
          >
            <option value="">Choose one</option>
            {relatable(story, id).map((other) => (
              <option key={other} value={other}>
                {refLabel(story, event(other))}
              </option>
            ))}
          </select>
        </label>
      </div>
    </>
  );
}

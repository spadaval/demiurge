/**
 * The world's eras, edited together: what each is called, which way it
 * counts, and from which year. Saving changes how years are written and
 * grouped, and no event's date.
 */
import { Plus, X } from "lucide-react";
import { nanoid } from "platejs";
import { useId, useState } from "react";
import { type Era, type EraDirection, eraProblem } from "~/story/eras";
import { useBibleEdits } from "./bible-edit";
import { Dialog } from "./dialog";
import { FieldProblem, refused } from "./field-problem";
import { type OpenForm, useFormDraft } from "./form-drafts";
import { capital, useInspector } from "./inspector-parts";

/** An era as it is typed: its numbers are still words. */
interface EraDraft {
  readonly id: string;
  readonly label: string;
  readonly name: string;
  readonly direction: EraDirection;
  readonly epoch: string;
  readonly present: string;
}

const blank = (direction: EraDirection): EraDraft => ({
  id: nanoid(10),
  label: "",
  name: "",
  direction,
  epoch: "0",
  present: "",
});

const isBlank = ({ label, name }: EraDraft) =>
  label.trim() === "" && name.trim() === "";

type Problem = { readonly id: string; readonly message: string };

/** The eras typed, those left blank aside, or what is wrong with one. */
export function readEras(drafts: readonly EraDraft[]): Era[] | Problem {
  const written = drafts.filter((draft) => !isBlank(draft));
  const eras: Era[] = [];
  for (const { epoch, present, ...draft } of written) {
    if (!/^-?\d+$/.test(epoch.trim()))
      return { id: draft.id, message: "Its year 0 is a whole year" };
    const now = present.trim();
    if (now !== "" && !Number.isFinite(Number(now)))
      return { id: draft.id, message: "The year it is now is a number" };
    eras.push({
      ...draft,
      epoch: Number(epoch),
      ...(now === "" ? {} : { present: Number(now) }),
    });
  }
  const problem = eraProblem(eras);
  return problem === undefined
    ? eras
    : {
        id: written[problem.index]?.id ?? "",
        message: capital(problem.message),
      };
}

export function ErasDialog({ form }: { form: OpenForm }) {
  const { story } = useInspector();
  const { pending, write } = useBibleEdits();
  const [stored] = useState<readonly EraDraft[]>(() => {
    const eras = story.eraConfig?.eras ?? [];
    return eras.length === 0
      ? [blank("backward"), blank("forward")]
      : eras.map(({ present, epoch, ...era }) => ({
          ...era,
          epoch: String(epoch),
          present: present === undefined ? "" : String(present),
        }));
  });
  const [drafts, setDrafts] = useFormDraft<readonly EraDraft[]>(form, stored, {
    name: "Eras",
    text: (eras) =>
      eras
        .map(({ label, name }) => [label, name].filter(Boolean).join(", "))
        .filter(Boolean)
        .join("; "),
    dirty: (eras) => JSON.stringify(eras) !== JSON.stringify(stored),
  });
  const [problem, setProblem] = useState<Problem | null>(null);
  const id = useId();
  const change = (next: readonly EraDraft[]) => {
    setProblem(null);
    setDrafts(next);
  };
  const save = async () => {
    const eras = readEras(drafts);
    if ("message" in eras) return setProblem(eras);
    const refusal = await write({ type: "setEraConfig", eras }, () =>
      eras.length === 0 ? "The world has no eras now." : "Saved the eras.",
    );
    if (refusal === null) form.close();
    else setProblem({ id: "", message: refusal });
  };
  return (
    <Dialog title="Eras" onClose={form.close} wide>
      <form
        className="eras-form"
        onSubmit={(e) => {
          e.preventDefault();
          if (!pending) void save();
        }}
      >
        <p className="field-hint">
          Eras name your world’s years and group the Timeline. Every date stays
          where it is.
        </p>
        <ul className="rows">
          {drafts.map((era, i) => (
            <li key={era.id}>
              <EraFields
                era={era}
                nth={i + 1}
                problem={problem?.id === era.id ? problem.message : undefined}
                change={(next) =>
                  change(
                    drafts.map((each) =>
                      each.id === era.id ? { ...each, ...next } : each,
                    ),
                  )
                }
                remove={() => change(drafts.filter(({ id }) => id !== era.id))}
              />
            </li>
          ))}
        </ul>
        <button
          type="button"
          className="add-row"
          onClick={() => change([...drafts, blank("forward")])}
        >
          <Plus size={16} aria-hidden="true" />
          <span>Add era</span>
        </button>
        {problem?.id === "" && (
          <FieldProblem id={id}>{problem.message}</FieldProblem>
        )}
        <div className="actions">
          <button
            type="submit"
            className="button button-primary"
            disabled={pending}
          >
            Save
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
    </Dialog>
  );
}

function EraFields({
  era,
  nth,
  problem,
  change,
  remove,
}: {
  era: EraDraft;
  nth: number;
  problem: string | undefined;
  change: (next: Partial<EraDraft>) => void;
  remove: () => void;
}) {
  const id = useId();
  const label = era.label.trim();
  const epoch = /^-?\d+$/.test(era.epoch.trim()) ? Number(era.epoch) : null;
  const field = (
    name: "label" | "name" | "epoch" | "present",
    words: string,
    placeholder: string,
  ) => (
    <label className={`field era-${name}`}>
      {words}
      <input
        type="text"
        value={era[name]}
        placeholder={placeholder}
        onChange={(e) => change({ [name]: e.target.value })}
        {...refused(id, problem)}
      />
    </label>
  );
  const back = era.direction === "backward";
  return (
    <fieldset className="era-fields">
      <legend className="visually-hidden">
        {era.name.trim() || `Era ${nth}`}
      </legend>
      {field("label", "Short", back ? "BT" : "AT")}
      {field("name", "Name", back ? "Before Tide" : "After Tide")}
      <label className="field era-direction">
        Counts
        <select
          value={era.direction}
          onChange={(e) =>
            change({
              direction: e.target.value === "backward" ? "backward" : "forward",
            })
          }
        >
          <option value="backward">back from</option>
          <option value="forward">on from</option>
        </select>
      </label>
      {field("epoch", "Year", "0")}
      {field("present", "Now", "Optional")}
      <button
        type="button"
        className="icon-button"
        aria-label={`Remove ${era.name.trim() || `era ${nth}`}`}
        title="Remove"
        onClick={remove}
      >
        <X size={16} aria-hidden="true" />
      </button>
      {problem !== undefined ? (
        <FieldProblem id={id}>{`${problem}.`}</FieldProblem>
      ) : (
        label !== "" &&
        epoch !== null && (
          <p className="field-hint">
            <span className="tabular time">1 {label}</span> is year{" "}
            <span className="tabular">{back ? epoch - 1 : epoch + 1}</span> of
            your calendar
          </p>
        )
      )}
    </fieldset>
  );
}

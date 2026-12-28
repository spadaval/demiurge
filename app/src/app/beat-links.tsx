/**
 * The records a beat names, each with what the beat does with it: what it
 * shows, tells the reader, keeps from them, sets up or needs. They are the
 * beat's own links, never those of its scene (`~/story/scene-links.ts` has
 * the scene's with its beats' among them, for reading only).
 */
import { Link } from "@tanstack/react-router";
import { Plus, X } from "lucide-react";
import {
  type KeyboardEvent,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from "react";
import type { StoryCommand } from "~/story/commands";
import { formatRef, refKey } from "~/story/refs";
import {
  type BeatLinkKind,
  type Ref,
  refExists,
  type Story,
  sameRef,
} from "~/story/story";
import { refLabel } from "~/story/touches";
import { articleKindLabel } from "./inspector-parts";
import type { Beat } from "./passages-model";

/** Every way a beat links a record, in the order they show. */
export type BeatHow = "depicts" | BeatLinkKind | "pressures";

/** What each says before the record's name, and the hue it says it in. */
const HOWS: Readonly<
  Record<BeatHow, { readonly word: string; readonly hue: string }>
> = {
  depicts: { word: "Shows", hue: "time" },
  reveals: { word: "Reveals", hue: "subtext" },
  implies: { word: "Hints at", hue: "subtext" },
  withholds: { word: "Holds back", hue: "subtext" },
  plants: { word: "Plants", hue: "arc" },
  paysOff: { word: "Pays off", hue: "arc" },
  pressures: { word: "Tests", hue: "arc" },
  reliesOn: { word: "Relies on", hue: "arc" },
};
const ORDER = Object.keys(HOWS) as BeatHow[];

const linksOf = (beat: Beat, how: BeatHow): readonly Ref[] =>
  how === "depicts"
    ? (beat.depicts ?? []).map((id) => ({ kind: "event", id }))
    : how === "pressures"
      ? (beat.pressures ?? []).map((id) => ({ kind: "drive", id }))
      : (beat[how] ?? []);

/** The command that gives the beat these links of a kind, and no others. */
export function linkCommand(
  sceneId: string,
  id: string,
  how: BeatHow,
  refs: readonly Ref[],
): StoryCommand {
  if (how === "depicts")
    return {
      type: "setBeatEvents",
      sceneId,
      id,
      depicts: refs.map((ref) => ref.id),
    };
  if (how === "pressures")
    return {
      type: "setBeatPressures",
      sceneId,
      id,
      pressures: refs.map((ref) => ref.id),
    };
  return { type: "setBeatLinks", sceneId, id, how, refs: [...refs] };
}

export function BeatLinks({
  beat,
  story,
  sceneId,
  on,
  edit,
}: {
  beat: Beat;
  story: Story;
  sceneId: string;
  /** The beat is in use, so what it links can be changed. */
  on: boolean;
  /** Saves a change, which `undo` takes back. Absent where nothing can be
   * changed. */
  edit?:
    | ((command: StoryCommand, undo?: StoryCommand) => Promise<boolean>)
    | undefined;
}) {
  const [adding, setAdding] = useState(false);
  const plus = useRef<HTMLButtonElement>(null);
  const links = ORDER.flatMap((how) =>
    linksOf(beat, how)
      // One in the Trash is kept on the beat, and shows again once restored.
      .filter((ref) => refExists(story, ref))
      .map((ref) => ({ how, ref })),
  );
  const change = (how: BeatHow, refs: readonly Ref[], undoable = false) =>
    edit?.(
      linkCommand(sceneId, beat.id, how, refs),
      undoable
        ? linkCommand(sceneId, beat.id, how, linksOf(beat, how))
        : undefined,
    );
  const changing = on && edit !== undefined;
  if (links.length === 0 && !beat.flashback && !changing && !adding)
    return null;
  return (
    <div
      className="beat-links"
      data-empty={(links.length === 0 && !beat.flashback) || undefined}
    >
      {beat.flashback && (
        <span className="beat-link">
          <span data-hue="time">Flashback</span>
        </span>
      )}
      {links.map(({ how, ref }) => {
        const name = refLabel(story, ref);
        const { word, hue } = HOWS[how];
        return (
          <span key={`${how} ${refKey(ref)}`} className="beat-link">
            <span data-hue={hue}>{word}</span>{" "}
            <Link to="/world" search={{ at: formatRef(ref) }} title={name}>
              {name}
            </Link>
            {changing && (
              <button
                type="button"
                className="icon-button"
                aria-label={`Unlink ${name}`}
                title="Unlink"
                onClick={() => {
                  plus.current?.focus();
                  void change(
                    how,
                    linksOf(beat, how).filter((other) => !sameRef(other, ref)),
                    true,
                  );
                }}
              >
                <X size={14} aria-hidden="true" />
              </button>
            )}
          </span>
        );
      })}
      {(changing || adding) && (
        <button
          type="button"
          ref={plus}
          className="icon-button beat-link-add"
          aria-label="Link a record"
          title="Link a record"
          aria-haspopup="dialog"
          aria-expanded={adding}
          onClick={() => setAdding(!adding)}
        >
          <Plus size={16} aria-hidden="true" />
        </button>
      )}
      {adding && (
        <Picker
          beat={beat}
          story={story}
          close={(back) => {
            setAdding(false);
            if (back) plus.current?.focus();
          }}
          add={async (how, ref) => {
            const now = linksOf(beat, how);
            if (now.some((other) => sameRef(other, ref))) return true;
            return (await change(how, [...now, ref])) ?? false;
          }}
        />
      )}
    </div>
  );
}

interface Option {
  readonly ref: Ref;
  readonly name: string;
  readonly kind: string;
  readonly words: string;
}

/** The records a beat can name. */
function optionsOf(story: Story): Option[] {
  const of =
    (kind: Exclude<Ref["kind"], "candidate" | "beat">) =>
    (items: readonly { readonly id: string }[]): Option[] =>
      items.map(({ id }) => {
        const ref: Ref = { kind, id };
        const name = refLabel(story, ref);
        return {
          ref,
          name,
          kind: articleKindLabel(story, ref),
          words: name.toLowerCase(),
        };
      });
  return [
    of("actor")(story.actors),
    of("entity")(story.entities),
    of("object")(story.objects),
    of("event")(story.timeline.events),
    of("fact")(story.facts),
    of("drive")(story.drives),
    of("version")(story.versions),
    of("knowledge")(story.knowledge),
    of("readerQuestion")(story.readerQuestions),
    of("openQuestion")(story.openQuestions),
    of("count")(story.counts),
  ].flat();
}

const SHOWN = 8;

/** What fits the kind of link and every word typed, best first. */
function search(
  options: readonly Option[],
  how: BeatHow,
  text: string,
  has: readonly Ref[],
): Option[] {
  const typed = text.toLowerCase().split(/\s+/).filter(Boolean);
  const rank = ({ words }: Option) =>
    words.startsWith(typed[0] ?? "")
      ? 0
      : words.includes(` ${typed[0] ?? ""}`)
        ? 1
        : 2;
  return options
    .filter(
      ({ ref, words }) =>
        (how === "depicts"
          ? ref.kind === "event"
          : how === "pressures"
            ? ref.kind === "drive"
            : true) &&
        typed.every((word) => words.includes(word)) &&
        !has.some((other) => sameRef(other, ref)),
    )
    .sort((a, b) => rank(a) - rank(b))
    .slice(0, SHOWN);
}

function Picker({
  beat,
  story,
  add,
  close,
}: {
  beat: Beat;
  story: Story;
  add: (how: BeatHow, ref: Ref) => Promise<boolean>;
  /** `back` when focus goes back to what opened it. */
  close: (back: boolean) => void;
}) {
  const [how, setHow] = useState<BeatHow>("reveals");
  const [text, setText] = useState("");
  const [at, setAt] = useState(0);
  const box = useRef<HTMLDivElement>(null);
  const field = useRef<HTMLInputElement>(null);
  const list = useId();
  const leave = useRef(close);
  leave.current = close;
  const options = useMemo(() => optionsOf(story), [story]);
  const found = search(options, how, text, linksOf(beat, how));
  const active = Math.min(at, found.length - 1);
  useEffect(() => {
    field.current?.focus();
    box.current?.scrollIntoView?.({ block: "nearest" });
    const press = (event: PointerEvent) => {
      const own = box.current?.parentElement;
      if (event.target instanceof Node && !own?.contains(event.target))
        leave.current(false);
    };
    document.addEventListener("pointerdown", press);
    return () => document.removeEventListener("pointerdown", press);
  }, []);
  const pick = async (option: Option | undefined) => {
    if (option && (await add(how, option.ref))) close(true);
  };
  const keys = (event: KeyboardEvent) => {
    if (event.nativeEvent.isComposing) return;
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      close(true);
    } else if (event.target !== field.current) return;
    else if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      const step = event.key === "ArrowDown" ? 1 : -1;
      setAt(Math.max(0, Math.min(found.length - 1, active + step)));
    } else if (event.key === "Enter") {
      event.preventDefault();
      void pick(found[active]);
    }
  };
  return (
    <div
      ref={box}
      className="beat-picker"
      role="dialog"
      aria-label="Link a record"
      onKeyDown={keys}
      onBlur={(event) => {
        const { relatedTarget, currentTarget } = event;
        if (relatedTarget && !currentTarget.contains(relatedTarget))
          close(false);
      }}
    >
      <div className="beat-picker-ask">
        <select
          aria-label="What the beat does with it"
          value={how}
          onChange={(event) => {
            setHow(event.target.value as BeatHow);
            setAt(0);
            field.current?.focus();
          }}
        >
          {ORDER.map((each) => (
            <option key={each} value={each}>
              {HOWS[each].word}
            </option>
          ))}
        </select>
        <input
          ref={field}
          type="text"
          role="combobox"
          aria-label="Find a record"
          aria-expanded={found.length > 0}
          aria-controls={list}
          aria-activedescendant={
            found[active] ? `${list}-${active}` : undefined
          }
          autoComplete="off"
          placeholder={
            how === "depicts"
              ? "Find an event"
              : how === "pressures"
                ? "Find a motivation"
                : "Find a record"
          }
          value={text}
          onChange={(event) => {
            setText(event.target.value);
            setAt(0);
          }}
        />
      </div>
      <div id={list} role="listbox" aria-label="Records">
        {found.map((option, i) => (
          <button
            key={refKey(option.ref)}
            id={`${list}-${i}`}
            type="button"
            role="option"
            tabIndex={-1}
            aria-selected={i === active}
            // Focus stays in the field, and with it the keyboard on a phone.
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => void pick(option)}
          >
            <span>{option.name}</span>
            <small>{option.kind}</small>
          </button>
        ))}
      </div>
      {found.length === 0 && (
        <p className="beat-picker-none">
          {text.trim() ? "Nothing by that name." : "Nothing to link yet."}
        </p>
      )}
    </div>
  );
}

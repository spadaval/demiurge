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
import { formatRef, refKey } from "~/story/refs";
import {
  type BeatLinkKind,
  type Ref,
  refExists,
  type Story,
  sameRef,
} from "~/story/story";
import { refLabel } from "~/story/touches";
import { articleKindLabel, KIND_GROUPS } from "./inspector-parts";
import type { BeatLinks as BeatLinksChange } from "./passages-controller";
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

/** The beat's links of a kind, given these and no others. */
const linksWith = (how: BeatHow, refs: readonly Ref[]): BeatLinksChange =>
  how === "depicts" || how === "pressures"
    ? { [how]: refs.map((ref) => ref.id) }
    : { [how]: [...refs] };
/** The story command that changes links of a kind. */
const labelOf = (how: BeatHow) =>
  how === "depicts"
    ? "setBeatEvents"
    : how === "pressures"
      ? "setBeatPressures"
      : "setBeatLinks";

export function BeatLinks({
  beat,
  story,
  on,
  edit,
}: {
  beat: Beat;
  story: Story;
  /** The beat is in use, so what it links can be changed. */
  on: boolean;
  /** Saves a change, and offers `undo` for it in a notice. Absent where
   * nothing can be changed. */
  edit?:
    | ((
        beatId: string,
        links: BeatLinksChange,
        label: string,
        undo?: BeatLinksChange,
      ) => Promise<boolean>)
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
      beat.id,
      linksWith(how, refs),
      labelOf(how),
      undoable ? linksWith(how, linksOf(beat, how)) : undefined,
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

/** The kinds a beat can name, by what most of its links are about. */
const KINDS = [
  "fact",
  "event",
  "actor",
  "entity",
  "object",
  "drive",
  "readerQuestion",
  "openQuestion",
  "knowledge",
  "version",
  "count",
] as const satisfies readonly Ref["kind"][];
type Kind = (typeof KINDS)[number];

const KIND_NAMES: Readonly<Record<Kind, string>> = {
  ...KIND_GROUPS,
  entity: "Places and lore",
};

/** The records a beat can name. */
function optionsOf(story: Story): Option[] {
  const records: Readonly<Record<Kind, readonly { readonly id: string }[]>> = {
    fact: story.facts,
    event: story.timeline.events,
    actor: story.actors,
    entity: story.entities,
    object: story.objects,
    drive: story.drives,
    readerQuestion: story.readerQuestions,
    openQuestion: story.openQuestions,
    knowledge: story.knowledge,
    version: story.versions,
    count: story.counts,
  };
  return KINDS.flatMap((kind) =>
    records[kind].map(({ id }) => {
      const ref: Ref = { kind, id };
      const name = refLabel(story, ref);
      return {
        ref,
        name,
        kind: articleKindLabel(story, ref),
        words: name.toLowerCase(),
      };
    }),
  );
}

/** What this kind of link can name, and the beat doesn't yet. */
const linkable = (
  options: readonly Option[],
  how: BeatHow,
  has: readonly Ref[],
): Option[] =>
  options.filter(
    ({ ref }) =>
      (how === "depicts"
        ? ref.kind === "event"
        : how === "pressures"
          ? ref.kind === "drive"
          : true) && !has.some((other) => sameRef(other, ref)),
  );

/** Those with every word typed, best first. */
function search(options: readonly Option[], text: string): Option[] {
  const typed = text.toLowerCase().split(/\s+/).filter(Boolean);
  const rank = ({ words }: Option) =>
    words.startsWith(typed[0] ?? "")
      ? 0
      : words.includes(` ${typed[0] ?? ""}`)
        ? 1
        : 2;
  return options
    .filter(({ words }) => typed.every((word) => words.includes(word)))
    .sort((a, b) => rank(a) - rank(b));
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
  /** The one kind to list; null for all. */
  const [only, setOnly] = useState<Kind | null>(null);
  const [at, setAt] = useState(0);
  const box = useRef<HTMLDivElement>(null);
  const field = useRef<HTMLInputElement>(null);
  const list = useId();
  const leave = useRef(close);
  leave.current = close;
  const options = useMemo(() => optionsOf(story), [story]);
  const fits = linkable(options, how, linksOf(beat, how));
  const kinds = KINDS.filter((kind) =>
    fits.some(({ ref }) => ref.kind === kind),
  );
  const kind = kinds.find((each) => each === only);
  const found = search(
    kind ? fits.filter(({ ref }) => ref.kind === kind) : fits,
    text,
  );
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
  useEffect(() => {
    document
      .getElementById(`${list}-${active}`)
      ?.scrollIntoView?.({ block: "nearest" });
  }, [list, active]);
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
      {kinds.length > 1 && (
        // biome-ignore lint/a11y/useSemanticElements: a fieldset draws a border
        <div className="beat-picker-kinds" role="group" aria-label="Kinds">
          {kinds.map((each) => (
            <button
              key={each}
              type="button"
              aria-pressed={each === kind}
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => {
                setOnly(each === kind ? null : each);
                setAt(0);
                field.current?.focus();
              }}
            >
              {KIND_NAMES[each]}
            </button>
          ))}
        </div>
      )}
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

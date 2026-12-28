/**
 * What the co-author is doing, in the writer's words: "Adding Orrin Pell and
 * 3 more", from the tool call that does it. A call is read while the model is
 * still writing it, since that is where most of a long turn goes, so its
 * arguments can be cut off anywhere and can be wrong in any way.
 *
 * Nothing here says a tool's name, a record's ID or a field: what has no name
 * the writer knows is counted ("2 facts") or left out.
 */
import { excerpt } from "../story/refs";
import { numberedScene } from "../story/scene-numbers";
import { type Ref, resolveRef, type Story } from "../story/story";
import { canonicalStory } from "../story/trash";
import type { ContainerKind } from "../story/write-schema";

/** A call, as far as the model has written it. */
export interface CallSoFar {
  readonly name: string;
  readonly arguments: string;
}

/** The same thing while it happens and once it has. */
export interface Deed {
  readonly now: string;
  readonly done: string;
  /** What it only looked at, which the list of changes won't show. */
  readonly looked: boolean;
}

type Json =
  | string
  | number
  | boolean
  | null
  | readonly Json[]
  | { readonly [key: string]: Json };
type Fields = { readonly [key: string]: Json };

const isFields = (value: Json | undefined): value is Fields =>
  typeof value === "object" && value !== null && !Array.isArray(value);
const listOf = (value: Json | undefined): readonly Json[] =>
  Array.isArray(value) ? value : [];
const textOf = (value: Json | undefined) =>
  typeof value === "string" ? value.trim() : "";

/**
 * As much of a JSON text as is there. A string, number or word it breaks off
 * in is left out, so a name shows once it is whole.
 */
export function partialJson(text: string): Json | undefined {
  let at = 0;
  const space = () => {
    while (/\s/.test(text[at] ?? "")) at++;
  };
  const string = (): string | undefined => {
    const start = at++;
    while (at < text.length && text[at] !== '"')
      at += text[at] === "\\" ? 2 : 1;
    if (at >= text.length) return undefined;
    at++;
    try {
      const read: unknown = JSON.parse(text.slice(start, at));
      return typeof read === "string" ? read : undefined;
    } catch {
      return undefined;
    }
  };
  const value = (): Json | undefined => {
    space();
    const first = text[at];
    if (first === '"') return string();
    if (first === "[") {
      at++;
      const items: Json[] = [];
      for (;;) {
        space();
        if (at >= text.length) return items;
        if (text[at] === "]") {
          at++;
          return items;
        }
        if (text[at] === ",") {
          at++;
          continue;
        }
        const before = at;
        const item = value();
        if (item !== undefined) items.push(item);
        if (at === before) return items;
      }
    }
    if (first === "{") {
      at++;
      const fields: Record<string, Json> = {};
      for (;;) {
        space();
        if (at >= text.length) return fields;
        if (text[at] === "}") {
          at++;
          return fields;
        }
        if (text[at] === ",") {
          at++;
          continue;
        }
        if (text[at] !== '"') return fields;
        const key = string();
        space();
        if (key === undefined || text[at] !== ":") return fields;
        at++;
        const item = value();
        // Kept as its own field whatever it is called.
        if (item !== undefined)
          Object.defineProperty(fields, key, {
            value: item,
            enumerable: true,
            configurable: true,
          });
      }
    }
    const word = /^[^\s,\]}]+/.exec(text.slice(at))?.[0];
    if (word === undefined) return undefined;
    at += word.length;
    // Cut off here, `12` may yet be `125`.
    if (at >= text.length) return undefined;
    try {
      return JSON.parse(word) as Json;
    } catch {
      return undefined;
    }
  };
  return value();
}

// -------------------------------------------------------------------- Names

type Kind = Ref["kind"] | ContainerKind;

/** Each kind in the writer's words: one, several, and which name it has. */
const KINDS: Readonly<
  Record<Kind, { one: string; many: string; named: boolean }>
> = {
  actor: { one: "a person", many: "people", named: true },
  entity: { one: "an article", many: "articles", named: true },
  object: { one: "an object", many: "objects", named: true },
  book: { one: "a book", many: "books", named: true },
  chapter: { one: "a chapter", many: "chapters", named: true },
  beat: { one: "a beat", many: "beats", named: true },
  rule: { one: "a world rule", many: "world rules", named: true },
  scene: { one: "a scene", many: "scenes", named: true },
  event: { one: "an event", many: "events", named: true },
  count: { one: "a quantity", many: "quantities", named: true },
  folder: { one: "a folder", many: "folders", named: true },
  drive: { one: "a motivation", many: "motivations", named: false },
  fact: { one: "a fact", many: "facts", named: false },
  version: { one: "an account", many: "accounts", named: false },
  knowledge: {
    one: "what a person knows",
    many: "things people know",
    named: false,
  },
  openQuestion: {
    one: "an open question",
    many: "open questions",
    named: false,
  },
  candidate: {
    one: "a possible answer",
    many: "possible answers",
    named: false,
  },
  readerQuestion: {
    one: "a question for the reader",
    many: "questions for the reader",
    named: false,
  },
};

const isKind = (kind: string): kind is Kind => Object.hasOwn(KINDS, kind);
/** `open-question` in a ref is `openQuestion` in the story. */
const kindIn = (ref: string): Kind | null => {
  const kind = ref
    .slice(0, Math.max(ref.indexOf(":"), 0))
    .replace(/-(.)/g, (_, letter: string) => letter.toUpperCase());
  return isKind(kind) ? kind : null;
};

/** The lists `write` takes, the kind in each and the field that names one. */
const LISTS: Readonly<Record<string, readonly [Kind, string]>> = {
  folders: ["folder", "name"],
  actors: ["actor", "name"],
  entities: ["entity", "name"],
  objects: ["object", "name"],
  events: ["event", "label"],
  drives: ["drive", "want"],
  facts: ["fact", "text"],
  versions: ["version", "text"],
  knowledge: ["knowledge", ""],
  counts: ["count", "label"],
  openQuestions: ["openQuestion", "question"],
  candidates: ["candidate", "answer"],
  books: ["book", "title"],
  chapters: ["chapter", "title"],
  scenes: ["scene", "title"],
  readerQuestions: ["readerQuestion", "question"],
  rules: ["rule", "name"],
};

/** What a record is called, with those in Trash; null when it isn't there. */
function storedName(
  story: Story,
  kind: Kind,
  id: string,
): string | null | undefined {
  const whole = canonicalStory(story);
  const at = (list: readonly { id: string }[]) => list.find((r) => r.id === id);
  switch (kind) {
    case "actor":
    case "object":
    case "entity": {
      const now = resolveRef(whole, { kind, id });
      const list = [...whole.actors, ...whole.objects, ...whole.entities];
      return "id" in now ? list.find((r) => r.id === now.id)?.name : undefined;
    }
    case "scene": {
      const scene = story.scenes.find((s) => s.id === id);
      return scene
        ? numberedScene(story, scene)
        : whole.scenes.find((s) => s.id === id)?.title;
    }
    case "book":
      return whole.books.find((b) => b.id === id)?.title;
    case "chapter":
      return whole.chapters.find((c) => c.id === id)?.title;
    case "folder":
      return whole.folders.find((f) => f.id === id)?.name;
    case "event":
      return whole.timeline.events.find((e) => e.id === id)?.label;
    case "count":
      return whole.counts.find((c) => c.id === id)?.label;
    case "drive":
      return whole.drives.find((d) => d.id === id)?.want;
    case "fact":
      return whole.facts.find((f) => f.id === id)?.text;
    case "openQuestion":
      return whole.openQuestions.find((q) => q.id === id)?.question;
    case "readerQuestion":
      return whole.readerQuestions.find((q) => q.id === id)?.question;
    case "candidate":
      return whole.openQuestions
        .flatMap((q) =>
          q.candidates.map((c) => ({ ...c, at: `${q.id}/${c.id}` })),
        )
        .find((c) => c.at === id)?.answer;
    case "beat":
      return whole.beats.find((b) => `${b.sceneId}/${b.id}` === id)?.name;
    case "rule":
      return whole.rules.find((r) => r.id === id)?.name;
    // They have no name of their own, so they are only ever counted.
    case "version":
      return at(whole.versions) && null;
    case "knowledge":
      return at(whole.knowledge) && null;
  }
}

/** A record as a line names it. */
interface Named {
  readonly kind: Kind;
  /** Null when there is no name to give it. */
  readonly name: string | null;
}

const NAMED = 3;

/**
 * "Mara Vance, Orrin Pell, a fact and 4 more", or with one `named` "Mara
 * Vance and 6 more". One over that is named too: it is as short as "1 more".
 */
function together(records: readonly Named[], named = NAMED): string {
  const [first] = records;
  // Alone, what has only its text is worth quoting.
  if (first && records.length === 1 && first.name && !KINDS[first.kind].named)
    return `${KINDS[first.kind].one}, “${excerpt(first.name)}”`;
  const said: { text: string; of: number }[] = [];
  const counted = new Map<Kind, number>();
  for (const { kind, name } of records)
    if (KINDS[kind].named && name) said.push({ text: name, of: 1 });
    else counted.set(kind, (counted.get(kind) ?? 0) + 1);
  for (const [kind, of] of counted)
    said.push({
      text: of === 1 ? KINDS[kind].one : `${of} ${KINDS[kind].many}`,
      of,
    });
  const shown = said.length <= named + 1 ? said : said.slice(0, named);
  const rest = said
    .slice(shown.length)
    .reduce((total, { of }) => total + of, 0);
  const parts = [
    ...shown.map(({ text }) => text),
    ...(rest === 0 ? [] : [`${rest} more`]),
  ];
  return parts.length < 2
    ? (parts[0] ?? "")
    : `${parts.slice(0, -1).join(", ")} and ${parts.at(-1)}`;
}

// -------------------------------------------------------------------- Deeds

const deed = (now: string, done: string, looked = false): Deed => ({
  now,
  done,
  looked,
});

/** Records as each half of a deed names them: one is glanced at, one read. */
interface Said {
  readonly now: string;
  readonly done: string;
  /** What `now` says after another part, where names would be too many. */
  readonly after?: string;
}
const both = (records: readonly Named[]): Said => ({
  now: together(records, 1),
  done: together(records),
  ...(records.length > 1 ? { after: `${records.length} others` } : {}),
});
const same = (text: string): Said => ({ now: text, done: text });
/** The parts that say something, with `between` them; null for none. */
function joined(parts: readonly Said[], between: string): Said | null {
  const said = parts.filter(({ done }) => done !== "");
  if (said.length < 2) return said[0] ?? null;
  return {
    now: said.map(({ now }) => now).join(between),
    done: said.map(({ done }) => done).join(between),
  };
}

/** "Adding A and changing B", of the parts that have something in them. */
function inOne(
  parts: readonly (readonly [now: string, done: string, of: Said | null])[],
) {
  const said = parts.flatMap(([now, done, of]) =>
    of && of.done !== "" ? [{ now, done, of }] : [],
  );
  const lower = (text: string) => text.charAt(0).toLowerCase() + text.slice(1);
  if (said.length === 0) return null;
  return {
    now: said
      .map(({ now, of }, i) =>
        i === 0 ? `${now} ${of.now}` : `${lower(now)} ${of.after ?? of.now}`,
      )
      .join(", and "),
    done: said
      .map(({ done, of }, i) => `${i === 0 ? done : lower(done)} ${of.done}`)
      .join(", and "),
  };
}

/** What `search` looks through, by the kind it is told. */
const LOOKED: Readonly<Partial<Record<Kind, string>>> = {
  readerQuestion: "the questions for the reader",
  knowledge: "what people know",
  candidate: "the possible answers",
  entity: "the articles",
};
const lookedThrough = (kind: Kind) => LOOKED[kind] ?? `the ${KINDS[kind].many}`;

/**
 * Tells what calls do, one turn at a time: a record the turn made is known
 * to it by name before the story on the page has it.
 */
export function createTeller(story: () => Story | null) {
  const learned = new Map<string, string | null>();

  /** The record a ref names; a bare ID is taken as `kind`. */
  function find(
    ref: string,
    kind?: Kind,
  ): (Named & { isThere: boolean }) | null {
    const own = kindIn(ref) ?? (ref.includes(":") ? null : kind);
    if (!own) return null;
    const id = ref.slice(ref.indexOf(":") + 1);
    const now = story();
    const stored = now ? storedName(now, own, id) : undefined;
    const known = learned.get(`${own}:${id}`);
    return {
      kind: own,
      name: known?.trim() || stored?.trim() || null,
      isThere: stored !== undefined || learned.has(`${own}:${id}`),
    };
  }
  const named = (refs: Json | undefined): Named[] =>
    listOf(refs).flatMap((ref) => {
      const found = find(textOf(ref));
      return found ? [found] : [];
    });

  function write(args: Fields, whole: boolean): Deed | null {
    const added: Named[] = [];
    const changed: Named[] = [];
    const lists = Object.keys(args);
    for (const [list, items] of Object.entries(args)) {
      const of = LISTS[list];
      if (of === undefined) continue;
      const [kind, field] = of;
      const all = listOf(items);
      all.forEach((item, i) => {
        if (!isFields(item)) return;
        const ref = textOf(item.ref);
        const found = ref === "" ? null : find(ref, kind);
        const given = field === "" ? "" : textOf(item[field]);
        const isLast = list === lists.at(-1) && i === all.length - 1;
        // Its name may be the next thing the model writes.
        if (!whole && isLast && !found?.isThere && given === "") return;
        if (found?.isThere) changed.push({ kind, name: found.name ?? given });
        else added.push({ kind, name: given || null });
      });
    }
    const story: string[] = [
      ...(isFields(args.world) ? ["what the story is"] : []),
      ...(listOf(args.deliberateGaps).length > 0
        ? ["what is left open on purpose"]
        : []),
    ];
    const said = inOne([
      ["Adding", "Added", both(added)],
      [
        "Changing",
        "Changed",
        joined([both(changed), ...story.map(same)], ", "),
      ],
    ]);
    return said && deed(said.now, said.done);
  }

  /** The names a write gives, for the calls that come after it. */
  function learn({ name, arguments: text }: CallSoFar) {
    const args = partialJson(text);
    if (name !== "write" || !isFields(args)) return;
    for (const [list, items] of Object.entries(args)) {
      const of = LISTS[list];
      if (of === undefined) continue;
      for (const item of listOf(items)) {
        if (!isFields(item)) continue;
        const ref = textOf(item.ref);
        const given = textOf(item[of[1]]);
        const id = ref.slice(ref.indexOf(":") + 1);
        if (id !== "" && (given !== "" || !find(ref, of[0])?.isThere))
          learned.set(`${of[0]}:${id}`, given || null);
      }
    }
  }

  function tell(call: CallSoFar, whole = true): Deed | null {
    const read = partialJson(call.arguments);
    const args = isFields(read) ? read : {};
    switch (call.name) {
      case "search": {
        const looking = textOf(args.text);
        const kind = kindIn(`${textOf(args.kind)}:`);
        // A ref looked for is the record it names.
        const about = find(looking);
        const words = about
          ? (about.name ?? KINDS[about.kind].one)
          : `“${excerpt(looking)}”`;
        if (looking === "") {
          if (!whole) return deed("Looking through the world", "", true);
          const through = kind ? lookedThrough(kind) : "the world";
          return deed(
            `Looking through ${through}`,
            `Looked through ${through}`,
            true,
          );
        }
        const where = kind ? ` in ${lookedThrough(kind)}` : "";
        return deed(
          `Looking for ${words}${where}`,
          `Looked for ${words}${where}`,
          true,
        );
      }
      case "read": {
        const refs = listOf(args.refs);
        const at = textOf(args.at);
        const what = [
          ...(refs.includes("world") ? ["the premise"] : []),
          ...(refs.includes("rules") ? ["how rules work"] : []),
          ...(at === ""
            ? []
            : [
                at === "end"
                  ? "what each scene tells the reader"
                  : `what the reader knows before ${find(at, "scene")?.name ?? "a scene"}`,
              ]),
        ];
        const said =
          joined([both(named(args.refs)), ...what.map(same)], " and ") ??
          same("the world");
        return deed(`Reading ${said.now}`, `Read ${said.done}`, true);
      }
      case "write":
        return write(args, whole) ?? deed("Making changes", "Made changes");
      case "editProse": {
        const of = find(textOf(args.ref));
        const where = of?.name ?? (of ? KINDS[of.kind].one : "the text");
        return deed(`Writing in ${where}`, `Wrote in ${where}`);
      }
      case "remove": {
        const said = inOne([
          ["Removing", "Removed", both(named(args.refs))],
          ["Bringing back", "Brought back", both(named(args.restore))],
        ]);
        return said
          ? deed(said.now, said.done)
          : deed("Removing something", "Removed something");
      }
      case "check": {
        const what = joined([both(named(args.refs))], "") ?? same("the world");
        if (args.suppose !== undefined)
          return deed(
            "Working out what a change would do",
            "Worked out what a change would do",
            true,
          );
        if (args.pacing === true && listOf(args.refs).length === 0)
          return deed("Checking the pacing", "Checked the pacing", true);
        return deed(
          `Checking ${what.now} for contradictions`,
          `Checked ${what.done} for contradictions`,
          true,
        );
      }
      case "simulate": {
        const who = joined([both(named(args.actors))], "");
        return who
          ? deed(`Playing out ${who.now}`, `Played out ${who.done}`, true)
          : deed("Playing out a moment", "Played out a moment", true);
      }
      case "run":
        return deed("Working through the world", "Worked through the world");
      default:
        return null;
    }
  }

  /** What the record a ref names is called; null for one it can't name. */
  const nameOf = (ref: string) => find(ref)?.name ?? null;

  return { tell, learn, nameOf };
}
export type Teller = ReturnType<typeof createTeller>;

/**
 * What a turn looked at, as one line for after it: "Read Mara Vance and the
 * premise. Looked for “tide”." What it changed has a list of its own.
 */
export function lookedLine(deeds: readonly Deed[]): string {
  const said = [
    ...new Set(deeds.filter(({ looked }) => looked).map(({ done }) => done)),
  ];
  const shown = said.length <= NAMED ? said : said.slice(0, NAMED);
  const rest = said.length - shown.length;
  return [
    ...shown,
    ...(rest === 0 ? [] : [`${rest} more ${rest === 1 ? "look" : "looks"}`]),
  ]
    .map((part) => `${part}.`)
    .join(" ");
}

/**
 * A proposed set of records as a writer reads it: one row for each record,
 * with its name or sentence, what it is linked to, and what would change in
 * one that exists. Pure, so the column and the notices count the same rows.
 */
import { object } from "~/agent/proposal-plan";
import type { Proposal } from "~/agent/proposals";
import type { JsonValue } from "~/storage/types";
import { storyRecordId, storyToRecords } from "~/story/store";
import type { Ref } from "~/story/story";
import { type ArticleKind, defaultFolder } from "~/story/wiki";
import { fieldWords, REVIEW_HEADINGS } from "./story-words";
import { ARTICLE_KINDS } from "./wiki-model";

/** A record by its name. Whether it can be opened depends on the world. */
export interface NamedRecord {
  readonly name: string;
  readonly ref: Ref | { readonly kind: "folder"; readonly id: string };
}

export interface ReviewChange {
  readonly label: string;
  /** Null when there was nothing before, so there is nothing to compare. */
  readonly before: string | null;
  readonly after: string;
}

export interface ReviewRow {
  /** The record's ID in storage, as `accept` takes what is left out. */
  readonly id: string;
  readonly heading: keyof typeof REVIEW_HEADINGS;
  readonly isNew: boolean;
  readonly icon: ArticleKind | "folder" | "event" | null;
  /** What to call it, in one line. */
  readonly name: string;
  /** The name or sentence itself, in parts where it links other records.
   * Empty where the comparison below already shows it. */
  readonly title: readonly (string | NamedRecord)[];
  /** Whether that is a sentence of the story rather than a name. */
  readonly sentence: boolean;
  readonly texts: readonly string[];
  readonly links: readonly {
    readonly how: string;
    readonly to: readonly NamedRecord[];
  }[];
  readonly changes: readonly ReviewChange[];
}

type Fields = Readonly<Record<string, JsonValue>>;
const fieldsOf = (value: unknown): Fields => (object(value) ? value : {});
const textOf = (value: JsonValue | undefined) =>
  typeof value === "string" ? value : "";

const HEADINGS: Readonly<Record<string, ReviewRow["heading"]>> = {
  actor: "people",
  entity: "things",
  object: "things",
  drive: "motivations",
  membership: "memberships",
  fact: "facts",
  event: "events",
  folder: "folders",
};
/** The field that says a record best. */
const TITLES: Readonly<Record<string, string>> = {
  drive: "want",
  fact: "text",
  event: "label",
};
const SENTENCES = new Set(["drive", "fact", "membership"]);
/** Which kind of record a field's ID belongs to. */
const REFERENCES: Readonly<Record<string, "actor" | "event" | "folder">> = {
  actorId: "actor",
  member: "actor",
  group: "actor",
  since: "event",
  until: "event",
  folderId: "folder",
  parentId: "folder",
};

const UNTITLED = "Untitled";

/** Finds a record's name, before or after the set is added. */
function naming(records: ReadonlyMap<string, JsonValue>) {
  const nameOf = (value: JsonValue | undefined): string => {
    const fields = fieldsOf(value);
    for (const field of ["name", "title", "label", "want", "question", "text"])
      if (textOf(fields[field]).trim()) return textOf(fields[field]).trim();
    return UNTITLED;
  };
  const named = (ref: NamedRecord["ref"]): NamedRecord => {
    if (ref.kind === "candidate") {
      const { candidates } = fieldsOf(
        records.get(storyRecordId("openQuestion", ref.questionId)),
      );
      const answer = Array.isArray(candidates)
        ? candidates.find((each) => fieldsOf(each).id === ref.id)
        : undefined;
      return { ref, name: textOf(fieldsOf(answer).answer) || UNTITLED };
    }
    const at =
      ref.kind === "beat"
        ? storyRecordId(ref.kind, ref.sceneId, ref.id)
        : storyRecordId(ref.kind, ref.id);
    return { ref, name: nameOf(records.get(at)) };
  };
  /** The records a field's value links to. */
  const linked = (field: string, value: JsonValue | undefined) => {
    const kind = REFERENCES[field];
    if (kind) return textOf(value) ? [named({ kind, id: textOf(value) })] : [];
    return field === "about" && Array.isArray(value)
      ? value.filter(object).map((ref) => named(ref as Ref))
      : [];
  };
  const say = (field: string, value: JsonValue | undefined): string =>
    field in REFERENCES || field === "about"
      ? linked(field, value)
          .map(({ name }) => name)
          .join(", ")
      : field === "kind"
        ? (ARTICLE_KINDS.find((k) => k.kind === value)?.label ?? "")
        : value === null || value === undefined
          ? ""
          : String(value);
  return { nameOf, named, linked, say };
}

const LINKS: Readonly<Record<string, string>> = {
  actorId: "Wanted by",
  about: "About",
  since: "From",
  until: "Until",
  folderId: "In",
  parentId: "In",
};

/** The rows of a review, by heading. An applied set has what was added. */
export function reviewRows(
  p: Pick<Proposal, "snapshot" | "review" | "state" | "outcome">,
): ReviewRow[] {
  const base = storyToRecords(p.snapshot);
  if (!p.review || base.isErr()) return [];
  const applied = p.state === "applied";
  const added = applied
    ? new Set(p.outcome?.changes.map(({ id }) => id))
    : null;
  const effects = p.review.effects.filter(
    ({ id, kind, after }) =>
      kind in HEADINGS && after !== null && (!added || added.has(id)),
  );
  const old = new Map(base.value.map(({ id, data }) => [id, data]));
  const now = new Map(old);
  for (const { id, after } of effects) if (after !== null) now.set(id, after);
  const names = naming(now);
  const before = naming(old);
  const rows = effects.map(({ id, kind, before: was, after: is, fields }) => {
    const data = fieldsOf(is);
    const previous = fieldsOf(was);
    const isNew = was === null;
    const articleKind = (
      kind === "object" ? "object" : textOf(data.kind)
    ) as ArticleKind;
    const isArticle = ["actor", "entity", "object"].includes(kind);
    const subject = {
      kind,
      id: textOf(data.id),
    } as NamedRecord["ref"];
    const changed = isNew
      ? []
      : Object.keys(fields ?? {}).filter((field) => field !== "order");
    const titleField = TITLES[kind] ?? "name";
    // Its new words are the title once they are in the world.
    const compared = changed.filter(
      (field) => !(applied && kind !== "membership" && field === titleField),
    );
    const name =
      kind === "membership"
        ? `${names.linked("member", data.member)[0]?.name} in ${names.linked("group", data.group)[0]?.name}`
        : !isNew && !applied
          ? before.nameOf(was)
          : names.nameOf(is);
    const [member] = names.linked("member", data.member);
    const [group] = names.linked("group", data.group);
    const row: ReviewRow = {
      id,
      heading: HEADINGS[kind] ?? "things",
      isNew,
      icon: isArticle
        ? articleKind
        : kind === "folder" || kind === "event"
          ? kind
          : null,
      name,
      title:
        kind === "membership"
          ? [member ?? "", " belongs to ", group ?? ""]
          : SENTENCES.has(kind) && compared.includes(titleField)
            ? []
            : [{ name, ref: subject }],
      sentence: SENTENCES.has(kind),
      texts: isNew
        ? kind === "drive"
          ? (["stakes", "method"] as const).flatMap((field) =>
              textOf(data[field]).trim()
                ? [`${fieldWords(kind, field)}: ${textOf(data[field])}`]
                : [],
            )
          : [textOf(data.notes), textOf(data.summary)].filter((t) => t.trim())
        : [],
      links: Object.entries(LINKS).flatMap(([field, how]) => {
        if (compared.includes(field)) return [];
        // Everything has a folder. Only one the set chose is worth a line.
        if (
          field === "folderId" &&
          (!isNew ||
            textOf(data.folderId) ===
              (defaultFolder(p.snapshot, articleKind) ?? ""))
        )
          return [];
        const to = names.linked(field, data[field]);
        return to.length > 0 ? [{ how, to }] : [];
      }),
      changes: compared.map((field) => {
        const from = before.say(field, previous[field]);
        return {
          label: fieldWords(kind, field),
          before: from === "" ? null : from,
          after: names.say(field, data[field]),
        };
      }),
    };
    return row;
  });
  const order = Object.keys(REVIEW_HEADINGS);
  return rows.sort(
    (a, b) => order.indexOf(a.heading) - order.indexOf(b.heading),
  );
}

/** The name of a record of the world as it was when the set was proposed. */
export function recordName(
  p: Pick<Proposal, "snapshot">,
  id: string,
): string | null {
  const records = storyToRecords(p.snapshot).unwrapOr([]);
  const found = records.find((record) => record.id === id);
  const name = found && naming(new Map()).nameOf(found.data);
  return name && name !== UNTITLED ? name : null;
}

/** "9 new records and 2 changes". */
export function reviewCount(rows: readonly ReviewRow[]): string {
  const fresh = rows.filter(({ isNew }) => isNew).length;
  const changed = rows.length - fresh;
  return [
    fresh > 0 && `${fresh} new ${fresh === 1 ? "record" : "records"}`,
    changed > 0 && `${changed} ${changed === 1 ? "change" : "changes"}`,
  ]
    .filter(Boolean)
    .join(" and ");
}

/** The model that made the proposal, as its first request names it. */
export function reviewModel(p: Pick<Proposal, "steps">): string | null {
  const body = p.steps[0]?.request.body;
  return object(body) && typeof body.model === "string" ? body.model : null;
}

/**
 * A record in the fields `write` takes (`./write-schema.ts`), for a script to
 * change and give back (`../agent/script.ts`). Giving one back unchanged
 * changes nothing.
 *
 * Every field is there, empty ones too, so a script can add to a list without
 * asking whether there is one. Two things are left out, since a script that
 * moves a record would otherwise have to change them as well: `after`, because
 * search lists scenes, beats, books and chapters in order already, and the book of a
 * scene in a chapter, which is its chapter's.
 */

import type { JsonObject, JsonValue } from "../llm/types";
import { type Duration, type Position, WORLD_FRAME } from "../time/timeline";
import { inYears, writeSpan } from "./calendar";
import { type Era, erasOf, writeEraWhen } from "./eras";
import { CRAFT_FIELDS } from "./metadata";
import type { Readable } from "./reading";
import { formatRef } from "./refs";
import {
  type Article,
  BEAT_LINK_KINDS,
  beatNamed,
  type Ref,
  SCENE_LINK_KINDS,
  type Story,
  type WorldEntityKind,
} from "./story";
import { activeStory } from "./trash";
import { gapFrom } from "./when";
import { linkId, stateId } from "./world-refs";
import { nameOf, type WriteArgs, type WriteKind } from "./write-schema";

export type AsWritten = {
  /** The argument of `write` it goes in. All but `world` take a list. */
  list: keyof WriteArgs;
  record: JsonObject;
};

const refOrNull = (kind: WriteKind, id: string | null | undefined) =>
  id == null ? null : nameOf(kind, id);
const refsOf = (kind: WriteKind, ids: readonly string[]) =>
  ids.map((id) => nameOf(kind, id));

const during = (range: { since?: string; until?: string }) => ({
  since: refOrNull("event", range.since),
  until: refOrNull("event", range.until),
});

const craft = (record: object): JsonObject =>
  Object.fromEntries(
    Object.keys(CRAFT_FIELDS).map((field): [string, JsonValue] => {
      const value: unknown = Reflect.get(record, field);
      return [field, typeof value === "string" ? value : ""];
    }),
  );

const article = (record: Article & { notes: string }) => ({
  notes: record.notes,
  summary: record.summary ?? "",
  aliases: record.aliases ?? [],
  tags: record.tags ?? [],
  status: record.status ?? "",
  folder: refOrNull("folder", record.folderId),
});

const whenOf = (
  { start, end, precision }: Position,
  eras: readonly Era[],
): JsonObject => ({
  ...writeEraWhen({ start, end }, eras),
  ...(precision === undefined ? {} : { precision }),
});

/** `gapFrom` (`./when.ts`) fills in a tolerance for any unit but years. */
function gapOf(duration: Duration | null | undefined): JsonObject {
  if (duration == null) return {};
  const { amount, tolerance } = duration;
  if (tolerance === undefined) return { gap: inYears(amount) };
  const gap = writeSpan(amount);
  return gapFrom({ gap }).unwrapOr(undefined)?.tolerance === tolerance
    ? { gap }
    : { gap, tolerance: writeSpan(tolerance) };
}

/** A record that is there and not in Trash; undefined for any other. */
export function asWritten(
  whole: Story,
  target: Readable,
): AsWritten | undefined {
  const story = activeStory(whole);
  if (target.kind === "rules") return undefined;
  if (target.kind === "world")
    return {
      list: "world",
      record: {
        premise: story.premise,
        ...craft(story),
        eras: (story.eraConfig?.eras ?? []).map(({ id: _, ...era }) => ({
          ...era,
        })),
      },
    };
  const byId = <T extends { id: string }>(items: readonly T[]) =>
    items.find(({ id }) => id === target.id);
  const made = <T>(
    list: keyof WriteArgs,
    found: T | undefined,
    fields: (record: T) => JsonObject,
  ): AsWritten | undefined =>
    found === undefined
      ? undefined
      : {
          list,
          record: {
            ref:
              target.kind === "candidate" || target.kind === "beat"
                ? formatRef(target)
                : nameOf(target.kind, target.id),
            ...fields(found),
          },
        };
  const texts = (refs: readonly Ref[]) => refs.map(formatRef);
  switch (target.kind) {
    case "beat":
      return made("beats", beatNamed(story, target), (beat) => ({
        name: beat.name,
        summary: beat.summary,
        purpose: beat.purpose,
        learns: beat.learns ?? "",
        holdsBack: beat.holdsBack ?? "",
        flashback: beat.flashback ?? false,
        depicts: refsOf("event", beat.depicts ?? []),
        pressures: refsOf("drive", beat.pressures ?? []),
        ...Object.fromEntries(
          BEAT_LINK_KINDS.map((how) => [how, texts(beat[how] ?? [])]),
        ),
      }));
    case "rule":
      return made("rules", byId(story.rules), (rule) => ({
        name: rule.name,
        description: rule.description,
        code: rule.code,
        enabled: rule.enabled,
        tags: rule.tags ?? [],
      }));
    case "folder":
      return made("folders", byId(story.folders), (folder) => ({
        name: folder.name,
        parent: refOrNull("folder", folder.parentId),
        description: folder.description ?? "",
        defaultKind: folder.defaultKind ?? null,
      }));
    case "actor":
      return made("actors", byId(story.actors), (actor) => ({
        name: actor.name,
        kind: actor.kind,
        ...article(actor),
        memberOf: story.memberships
          .filter(({ member }) => member === actor.id)
          .map((membership) => ({
            group: nameOf("actor", membership.group),
            ...during(membership),
          })),
      }));
    case "entity":
      return made("entities", byId(story.entities), (entity) => ({
        name: entity.name,
        kind: entity.kind satisfies WorldEntityKind,
        ...article(entity),
      }));
    case "object":
      return made("objects", byId(story.objects), (object) => ({
        name: object.name,
        ...article(object),
      }));
    case "event":
      return made("events", byId(story.timeline.events), (event) => {
        const position = story.timeline.positions.find(
          (p) => p.event === event.id && p.frame === WORLD_FRAME,
        );
        return {
          label: event.label,
          summary: event.summary,
          when: position === undefined ? null : whenOf(position, erasOf(story)),
          // As it is stored, so that giving it back changes nothing, even in
          // a loop that sync made. A parent that is gone is none.
          parent: refOrNull(
            "event",
            story.timeline.events.find((e) => e.id === event.parentEventId)?.id,
          ),
          who: story.participants
            .filter((p) => p.event === event.id)
            .map((p) => ({ ref: formatRef(p.who), role: p.role })),
          causes: refsOf(
            "event",
            story.causes
              .filter(({ effect }) => effect === event.id)
              .map(({ cause }) => cause),
          ),
          order: story.timeline.constraints
            .filter(({ a }) => a === event.id)
            .map(({ relation, b, duration }) => ({
              relation,
              event: nameOf("event", b),
              ...gapOf(duration),
            })),
          tags: event.tags ?? [],
          location: event.location ? formatRef(event.location) : null,
          canon: event.canon ?? false,
        };
      });
    case "drive":
      return made("drives", byId(story.drives), (drive) => ({
        actor: refOrNull("actor", drive.actorId),
        want: drive.want,
        stakes: drive.stakes,
        method: drive.method,
        origins: refsOf("event", drive.origins),
        // One record is kept for the pair, on either of the two.
        relations: story.drives.flatMap((other) =>
          other.relations.flatMap(({ to, type }) =>
            other.id === drive.id
              ? [{ drive: nameOf("drive", to), type }]
              : to === drive.id
                ? [{ drive: nameOf("drive", other.id), type }]
                : [],
          ),
        ),
        turns: drive.turns.map(({ how, at, into, note }) => ({
          how,
          ...(at === undefined ? {} : { at: nameOf("event", at) }),
          ...(into === undefined ? {} : { into: nameOf("drive", into) }),
          note,
        })),
      }));
    case "fact":
      return made("facts", byId(story.facts), (fact) => ({
        text: fact.text,
        about: texts(fact.about),
      }));
    case "version":
      return made("versions", byId(story.versions), (version) => ({
        event: nameOf("event", version.event),
        text: version.text,
        by: refsOf("actor", version.by),
      }));
    case "knowledge":
      return made("knowledge", byId(story.knowledge), (known) => ({
        actor: nameOf("actor", known.actor),
        how: known.how,
        what: formatRef(known.what),
        ...during(known),
      }));
    case "relationship":
      return made("relationships", byId(story.relationships), (r) => ({
        from: formatRef(r.from),
        to: formatRef(r.to),
        kind: r.kind,
        inverseKind: r.inverseKind ?? null,
        note: r.note,
        ...during(r),
      }));
    case "etude":
      return made("etudes", byId(story.etudes), (e) => ({
        title: e.title,
        scope: e.scope,
        summary: e.summary,
        outcome: e.outcome ?? null,
        trajectory: e.trajectory ?? "",
        ...during(e),
      }));
    case "entity-state": {
      const s = story.entityStates.find((s) => stateId(s) === target.id);
      return (
        s && {
          list: "entityStates",
          record: {
            id: s.id,
            subject: formatRef(s.subject),
            attribute: s.attribute,
            event: refOrNull("event", s.event),
            // A literal may itself look like a ref. Preserve its type on replay.
            value:
              typeof s.value !== "string"
                ? formatRef(s.value)
                : /^[a-z-]+:\S+$/.test(s.value)
                  ? { text: s.value }
                  : s.value,
            note: s.note ?? null,
          },
        }
      );
    }
    case "etude-link": {
      const l = story.etudeLinks.find((l) => linkId(l) === target.id);
      return (
        l && {
          list: "etudeLinks",
          record: {
            etude: nameOf("etude", l.etudeId),
            target: formatRef(l.target),
            remove: false,
          },
        }
      );
    }
    case "count":
      return made("counts", byId(story.counts), (count) => ({
        label: count.label,
        about: texts(count.about ?? []),
        notes: count.notes,
        total: count.total ?? null,
        of: refOrNull("count", count.of),
        threshold: count.threshold ?? null,
        direction: count.direction ?? null,
        values: count.values.map(({ at, value, note }) => ({
          at: nameOf("event", at),
          value,
          note,
        })),
      }));
    case "openQuestion":
      return made("openQuestions", byId(story.openQuestions), (question) => ({
        question: question.question,
        about: texts(question.about),
        conflict: question.conflict,
        answer:
          question.answer === undefined
            ? null
            : formatRef({
                kind: "candidate",
                questionId: question.id,
                id: question.answer,
              }),
        leftOpen: question.leftOpen ?? "",
      }));
    case "candidate":
      return made(
        "candidates",
        story.openQuestions
          .find(({ id }) => id === target.questionId)
          ?.candidates.find(({ id }) => id === target.id),
        (candidate) => ({
          answer: candidate.answer,
          touches: texts(candidate.touches),
          rejected: candidate.rejected ?? "",
        }),
      );
    case "book":
    case "chapter": {
      const heading = (kept: Story["books"][number]) => ({
        title: kept.title,
        synopsis: kept.synopsis,
        notes: kept.notes,
        status: kept.status ?? "",
        wordTarget: kept.wordTarget ?? null,
      });
      return target.kind === "book"
        ? made("books", byId(story.books), (book) => ({
            ...heading(book),
            ...craft(book),
          }))
        : made("chapters", byId(story.chapters), (chapter) => ({
            ...heading(chapter),
            book: refOrNull("book", chapter.bookId),
          }));
    }
    case "scene":
      return made("scenes", byId(story.scenes), (scene) => ({
        title: scene.title,
        summary: scene.summary,
        ...(scene.chapterId === undefined
          ? { book: refOrNull("book", scene.bookId) }
          : {}),
        chapter: refOrNull("chapter", scene.chapterId),
        actors: refsOf("actor", scene.actors),
        viewpoint: refOrNull("actor", scene.viewpoint),
        depicts: refsOf("event", scene.depicts),
        pressures: refsOf("drive", scene.pressures),
        ...Object.fromEntries(
          SCENE_LINK_KINDS.map((how) => [how, texts(scene[how])]),
        ),
        reliesOn: texts(scene.reliesOn ?? []),
        tags: scene.tags ?? [],
        status: scene.status ?? "",
      }));
    case "readerQuestion":
      return made(
        "readerQuestions",
        byId(story.readerQuestions),
        (question) => ({
          question: question.question,
          opensAt: refOrNull("scene", question.opensAt),
          answeredAt: refOrNull("scene", question.answeredAt),
        }),
      );
  }
}

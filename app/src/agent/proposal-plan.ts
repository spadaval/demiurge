/** Pure planning. No command in this module can write to an adapter. */
import { err, ok, type Result } from "neverthrow";
import { parseToolArguments } from "../llm/parse";
import type { JsonValue, ToolCall } from "../llm/types";
import { MAX_KEY_LENGTH } from "../storage/limits";
import { applyStoryCommands, type StoryCommand } from "../story/commands";
import { KIND_NAMES } from "../story/refs";
import {
  canonical,
  type StoryRecordKind,
  storyRecordId,
  storyToRecords,
} from "../story/store";
import {
  REF_KINDS,
  type Ref,
  refExists,
  type Story,
  type StoryError,
} from "../story/story";
import { storyTool } from "../story/tools";
import { activeStory, trashedDocuments } from "../story/trash";

/** Deliberately bounded: prose, removal, restoration and bookkeeping need
 * their own review effects before they can join this contract. */
export const PROPOSAL_MUTATIONS = [
  "addActor",
  "updateActor",
  "addMembership",
  "updateMembership",
  "addDrive",
  "updateDrive",
  "addFact",
  "updateFact",
  "addObject",
  "updateObject",
  "addEntity",
  "updateEntity",
  "addFolder",
  "renameFolder",
  "fileArticle",
  "addEvent",
  "describeEvent",
] as const;

export type ProposalProblem = {
  kind: "invalid_proposal";
  message: string;
  /** The world's record that changed since the review, by its record ID. */
  record?: string;
};
export const problem = (message: string, record?: string): ProposalProblem => ({
  kind: "invalid_proposal",
  message,
  ...(record === undefined ? {} : { record }),
});
export const json = (value: unknown): JsonValue =>
  JSON.parse(JSON.stringify(value));
export const same = (a: unknown, b: unknown) =>
  canonical(json(a)) === canonical(json(b));
export const object = (v: unknown): v is Record<string, JsonValue> =>
  v !== null && typeof v === "object" && !Array.isArray(v);

export type Identity = {
  kind: StoryRecordKind;
  id: string;
};
/** A beat's record is named by its scene too, since its ID is the scene's. */
const key = (r: Identity & { sceneId?: string }) =>
  r.kind === "beat" && r.sceneId !== undefined
    ? storyRecordId("beat", r.sceneId, r.id)
    : storyRecordId(r.kind, r.id);
/** The identity as a model writes a ref to it: `actor:helios`. */
const named = ({ kind, id }: Identity) =>
  `${Object.hasOwn(KIND_NAMES, kind) ? KIND_NAMES[kind as keyof typeof KIND_NAMES] : kind}:${id}`;
type Parsed = {
  command: StoryCommand;
  target: Identity;
  create: boolean;
  refs: (Identity | Ref)[];
  fields: string[];
};

export function proposalCommand(
  call: ToolCall,
  offered: readonly string[],
): Result<Parsed, ProposalProblem> {
  const name = call.function.name;
  const tool = storyTool(name);
  if (
    !offered.includes(name) ||
    !PROPOSAL_MUTATIONS.some((n) => n === name) ||
    !tool?.command
  )
    return err(problem(`Command ${name} is not offered for review.`));
  const args = parseToolArguments(call);
  if (args.isErr()) return err(problem(args.error.message));
  const parsed = tool.parameters.parse(args.value, "");
  if (parsed.isErr())
    return err(
      problem(
        `${name}: ${parsed.error.map((i) => `${i.path} ${i.message}`).join("; ")}`,
      ),
    );
  const command = tool.command(parsed.value);
  return describeCommand(command);
}

/** Typed producers join below tool policy and argument parsing. */
function describeCommand(
  command: StoryCommand,
  typed = false,
): Result<Parsed, ProposalProblem> {
  const refs: (Identity | Ref)[] = [];
  const add = (kind: Identity["kind"], id: string | null | undefined) => {
    if (id !== null && id !== undefined) refs.push({ kind, id });
  };
  let target: Identity;
  switch (command.type) {
    case "addActor":
    case "updateActor":
      target = { kind: "actor", id: command.id };
      break;
    case "addMembership":
    case "updateMembership":
      target = { kind: "membership", id: command.id };
      if (command.type === "addMembership") {
        add("actor", command.member);
        add("actor", command.group);
      }
      add("event", command.since);
      add("event", command.until);
      break;
    case "addDrive":
    case "updateDrive":
      target = { kind: "drive", id: command.id };
      add("actor", command.actorId);
      break;
    case "addOpenQuestion":
      target = { kind: "openQuestion", id: command.id };
      for (const ref of command.about) {
        if (ref.kind === "candidate" && !typed)
          return err(
            problem("Candidate references are not supported in proposals."),
          );
        refs.push(ref);
      }
      break;
    case "updateScene":
      target = { kind: "scene", id: command.id };
      break;
    case "setArticleMetadata":
      if (!["actor", "object", "entity"].includes(command.ref.kind))
        return err(problem("Only article metadata can be reviewed."));
      target = command.ref as Identity;
      break;
    case "addFact":
    case "updateFact":
      target = { kind: "fact", id: command.id };
      for (const ref of command.about ?? []) {
        if (ref.kind === "candidate" && !typed)
          return err(
            problem("Candidate references are not supported in proposals."),
          );
        // All ordinary refs have canonical story record keys, even when this
        // proposal's creation vocabulary cannot create that kind.
        refs.push(ref);
      }
      break;
    case "addObject":
    case "updateObject":
      target = { kind: "object", id: command.id };
      break;
    case "addEntity":
    case "updateEntity":
      target = { kind: "entity", id: command.id };
      break;
    case "addFolder":
    case "renameFolder":
      target = { kind: "folder", id: command.id };
      if (command.type === "addFolder") add("folder", command.parentId);
      break;
    case "addEvent":
    case "describeEvent":
      target = { kind: "event", id: command.id };
      break;
    case "fileArticle":
      if (!["actor", "object", "entity"].includes(command.ref.kind))
        return err(problem("Only articles can be filed."));
      target = command.ref as Identity;
      add("folder", command.folderId);
      break;
    default:
      return err(problem(`Unsupported proposal command ${command.type}.`));
  }
  if ("folderId" in command) add("folder", command.folderId);
  if (!target.id.trim())
    return err(problem("A proposal must supply a nonblank canonical ID."));
  const fields =
    command.type === "fileArticle"
      ? ["folderId"]
      : command.type === "setArticleMetadata"
        ? Object.keys(command).filter((k) => k !== "type" && k !== "ref")
        : Object.keys(command).filter((k) => k !== "type" && k !== "id");
  return ok({
    command,
    target,
    create: command.type.startsWith("add"),
    refs,
    fields,
  });
}

export type FieldValue = { present: boolean; value: JsonValue };
export type ProposalGuard = {
  id: string;
  generation: string | null;
  fields: Record<string, FieldValue> | null;
};
export type ProposalEffect = {
  id: string;
  kind: string;
  fields: Record<string, FieldValue> | null;
  before: JsonValue | null;
  after: JsonValue | null;
};
export type ProposalPlan = {
  order: number[];
  dependencies: number[][];
  guards: ProposalGuard[];
  effects: ProposalEffect[];
};
const field = (data: Record<string, JsonValue>, name: string): FieldValue => ({
  present: Object.hasOwn(data, name),
  value: data[name] ?? null,
});
// Candidates live inside their question. Guard only the referenced answer
// so the writer can keep working on other answers during review.
const candidatePrefix = "candidate/";
function guardedField(
  data: Record<string, JsonValue>,
  name: string,
): FieldValue {
  if (!name.startsWith(candidatePrefix)) return field(data, name);
  const id = name.slice(candidatePrefix.length);
  const candidate = Array.isArray(data.candidates)
    ? data.candidates.find((c) => object(c) && c.id === id)
    : undefined;
  if (!object(candidate)) return { present: false, value: null };
  return {
    present: true,
    value: {
      answer: candidate.answer ?? null,
      rejected: candidate.rejected ?? null,
      chosen: data.answer === id,
    },
  };
}
const authored = new Set(["createdAt", "updatedAt"]);

/** The complete canonical effects, including defaults added by commands. */
export function effects(
  before: Story,
  after: Story,
): Result<ProposalEffect[], StoryError> {
  return storyToRecords(before).andThen((old) =>
    storyToRecords(after).map((next) => {
      const byId = new Map(old.map((r) => [r.id, r]));
      const changes: ProposalEffect[] = [];
      for (const record of next) {
        const was = byId.get(record.id);
        byId.delete(record.id);
        // Staging plans the set again at every call, and nearly every record
        // is unchanged down to its key order, which plain JSON shows cheaply.
        if (
          was &&
          (JSON.stringify(was.data) === JSON.stringify(record.data) ||
            same(was.data, record.data))
        )
          continue;
        const a = object(was?.data) ? was.data : {};
        const b = object(record.data) ? record.data : {};
        const fields = Object.fromEntries(
          Object.keys({ ...a, ...b })
            .filter((k) => !authored.has(k) && !same(field(a, k), field(b, k)))
            .map((k) => [k, field(b, k)]),
        );
        changes.push({
          id: record.id,
          kind: record.kind,
          fields,
          before: was?.data ?? null,
          after: record.data,
        });
      }
      for (const record of byId.values())
        changes.push({
          id: record.id,
          kind: record.kind,
          fields: null,
          before: record.data,
          after: null,
        });
      return changes;
    }),
  );
}

/** Topologically sort creators and links; successive writes to one target
 * retain their order. No trial-and-retry of partially applied commands. */
export function planProposal(
  story: Story,
  calls: readonly ToolCall[],
  offered: readonly string[],
  generations: Record<string, string | null>,
): Result<ProposalPlan, ProposalProblem | StoryError> {
  const parsed: Parsed[] = [];
  for (const call of calls) {
    const result = proposalCommand(call, offered);
    if (result.isErr()) return err(result.error);
    parsed.push(result.value);
  }
  return planCommands(story, parsed, generations);
}

/** A set of calls under review, with the plan made of all of them. */
type ReviewedSet = {
  calls: readonly ToolCall[];
  offered: readonly string[];
  review: ProposalPlan | null;
};

/** The record each call writes, by its record ID. */
const targetsOf = ({ calls, offered }: ReviewedSet) =>
  calls.map((call) =>
    proposalCommand(call, offered)
      .map(({ target }): string | null => key(target))
      .unwrapOr(null),
  );

/** Every record a set writes, with the set's other records it can't do
 * without: those it links to that the set itself creates. */
export function proposalNeeds(set: ReviewedSet): Map<string, Set<string>> {
  const targets = targetsOf(set);
  const needs = new Map<string, Set<string>>();
  for (const [i, target] of targets.entries()) {
    if (target === null) continue;
    const needed = needs.get(target) ?? new Set();
    needs.set(target, needed);
    for (const at of set.review?.dependencies[i] ?? []) {
      const other = targets[at];
      if (other && other !== target) needed.add(other);
    }
  }
  return needs;
}

/** All that stays out when `chosen` is left out: those records, and any that
 * need one of them. Each has the left-out records it needs. */
export function leaveOut(
  needs: ReadonlyMap<string, ReadonlySet<string>>,
  chosen: Iterable<string>,
): Map<string, string[]> {
  const out = new Set(chosen);
  for (let before = -1; before !== out.size; ) {
    before = out.size;
    for (const [id, needed] of needs)
      if ([...needed].some((other) => out.has(other))) out.add(id);
  }
  return new Map(
    [...out].map((id) => [
      id,
      [...(needs.get(id) ?? [])].filter((other) => out.has(other)),
    ]),
  );
}

/** The calls that are left once `chosen` is left out. */
export function keptCalls(
  set: ReviewedSet,
  chosen: readonly string[],
): Result<ToolCall[], ProposalProblem> {
  const needs = proposalNeeds(set);
  // Adding something the writer meant to leave out is worse than refusing.
  if (chosen.some((id) => !needs.has(id)))
    return err(problem("What was left out is no part of this review."));
  const out = leaveOut(needs, chosen);
  const targets = targetsOf(set);
  const kept = set.calls.filter((_, i) => !out.has(targets[i] ?? ""));
  return kept.length > 0
    ? ok(kept)
    : err(problem("Everything is left out, so there is nothing to add."));
}

/** Immutable typed commands use the same field, identity and effect planner. */
export function planStoryCommands(
  story: Story,
  commands: readonly StoryCommand[],
  generations: Record<string, string | null>,
  references: readonly Identity[] = [],
  sourceDocument?: string,
): Result<ProposalPlan, ProposalProblem | StoryError> {
  const parsed: Parsed[] = [];
  for (const command of commands) {
    const result = describeCommand(command, true);
    if (result.isErr()) return err(result.error);
    parsed.push(result.value);
  }
  return planCommands(
    story,
    parsed,
    generations,
    references,
    sourceDocument,
    true,
  );
}

function planCommands(
  story: Story,
  parsed: readonly Parsed[],
  generations: Record<string, string | null>,
  references: readonly Identity[] = [],
  sourceDocument?: string,
  trashGenerations = false,
): Result<ProposalPlan, ProposalProblem | StoryError> {
  const records = storyToRecords(story);
  if (records.isErr()) return err(records.error);
  const stored = new Map(records.value.map((r) => [r.id, r]));
  const active = trashGenerations ? activeStory(story) : story;
  if (sourceDocument && trashedDocuments(story).has(sourceDocument))
    return err(
      problem("The source document is in Trash. Restore it and re-review."),
    );
  const inTrash = (r: Identity) =>
    story.trash?.some((t) => t.kind === r.kind && t.id === r.id) === true;
  const creates = new Map<string, number>();
  for (const [i, p] of parsed.entries())
    if (p.create) {
      const id = key(p.target);
      if (creates.has(id))
        return err(
          problem(`${named(p.target)} is created twice in these changes.`),
        );
      if (stored.has(id))
        return err(
          problem(
            inTrash(p.target)
              ? `The ID ${named(p.target)} is taken by a record in Trash.`
              : `${named(p.target)} already exists.`,
          ),
        );
      creates.set(id, i);
    }
  const dependencies = parsed.map(() => new Set<number>());
  const guardFields = new Map<string, Set<string>>();
  const requireRecord = (
    r: Identity,
    at: number | null,
    endpoint = false,
    suspendedLink = false,
  ): Result<void, ProposalProblem> => {
    const id = key(r);
    const creator = creates.get(id);
    if (creator !== undefined) {
      if (at !== null) dependencies[at]?.add(creator);
      return ok(undefined);
    }
    const record = stored.get(id);
    if (!record) return err(problem(`There is no ${named(r)}.`));
    if (
      !suspendedLink &&
      (inTrash(r) ||
        (trashGenerations &&
          REF_KINDS.some((kind) => kind === r.kind) &&
          !refExists(active, r as Ref)))
    )
      return err(problem(`${named(r)} is in Trash.`));
    const fields = guardFields.get(id) ?? new Set<string>();
    for (const f of [
      "id",
      "kind",
      "createdAt",
      "documentId",
      "since",
      "until",
      "actor",
      "how",
      "actorId",
      "member",
      "group",
      "event",
      "what",
      "by",
      "about",
    ])
      fields.add(f);
    // A link reviewed as pointing at Ivo must not quietly point at a renamed
    // subject. Notes and authoring timestamps remain unrelated to the link.
    if (endpoint)
      for (const f of ["name", "title", "label", "want", "text", "question"])
        fields.add(f);
    if (trashGenerations && r.kind === "scene")
      for (const f of [
        "viewpoint",
        "actors",
        "depicts",
        "pressures",
        "reveals",
        "implies",
        "withholds",
        "plants",
        "paysOff",
        // Only a scene that has it, so that a review of any other scene stays
        // as it was before the field came, and as older builds make it.
        ...(object(record.data) && "reliesOn" in record.data
          ? ["reliesOn"]
          : []),
      ])
        fields.add(f);
    guardFields.set(id, fields);
    return ok(undefined);
  };
  for (const ref of references) {
    const found = requireRecord(ref, null, true);
    if (found.isErr()) return err(found.error);
  }
  const last = new Map<string, number>();
  for (const [i, p] of parsed.entries()) {
    const id = key(p.target);
    if (!p.create) {
      const found = requireRecord(
        p.target,
        i,
        p.command.type === "fileArticle",
      );
      if (found.isErr()) return err(found.error);
      const previous = last.get(id);
      if (previous !== undefined) dependencies[i]?.add(previous);
      last.set(id, i);
      if (!creates.has(id))
        for (const f of p.fields) guardFields.get(id)?.add(f);
    }
    for (const ref of p.refs) {
      const parent: Identity =
        ref.kind === "candidate"
          ? { kind: "openQuestion", id: ref.questionId }
          : ref;
      const found = requireRecord(parent, i, true);
      if (found.isErr()) return err(found.error);
      if (ref.kind === "candidate")
        guardFields.get(key(parent))?.add(candidatePrefix + ref.id);
    }
  }
  // A target's pre-existing relationship endpoints are part of the review,
  // even when an update changes only its text. Walk with a visited set so
  // ordinary canonical relationship cycles remain readable.
  const visited = new Map<string, string>();
  const signature = (fields: Set<string>) => JSON.stringify([...fields].sort());
  while (
    [...guardFields].some(
      ([id, fields]) => visited.get(id) !== signature(fields),
    )
  ) {
    for (const [id, fields] of guardFields) {
      if (visited.get(id) === signature(fields)) continue;
      visited.set(id, signature(fields));
      const record = stored.get(id);
      if (!record || !object(record.data)) continue;
      const data = record.data;
      const endpoints: (Identity | Ref)[] = [];
      const add = (kind: Identity["kind"], value: JsonValue | undefined) => {
        if (typeof value === "string") endpoints.push({ kind, id: value });
      };
      if (record.kind === "drive") add("actor", data.actorId);
      if (record.kind === "membership" || record.kind === "knowledge") {
        add("event", data.since);
        add("event", data.until);
      }
      if (record.kind === "membership") {
        add("actor", data.member);
        add("actor", data.group);
      }
      if (record.kind === "knowledge") {
        add("actor", data.actor);
        if (object(data.what)) endpoints.push(data.what as Ref);
      }
      if (record.kind === "version") {
        add("event", data.event);
        if (Array.isArray(data.by))
          for (const actor of data.by) add("actor", actor);
      }
      if (trashGenerations && record.kind === "scene") {
        add("actor", data.viewpoint);
        for (const [kind, values] of [
          ["actor", data.actors],
          ["event", data.depicts],
          ["drive", data.pressures],
        ] as const)
          if (Array.isArray(values))
            for (const value of values) add(kind, value);
        for (const name of [
          "reveals",
          "implies",
          "withholds",
          "plants",
          "paysOff",
          "reliesOn",
        ])
          if (Array.isArray(data[name]))
            for (const ref of data[name])
              if (object(ref)) endpoints.push(ref as Ref);
      }
      if (
        (record.kind === "fact" ||
          (trashGenerations && record.kind === "openQuestion")) &&
        Array.isArray(data.about)
      )
        for (const ref of data.about) {
          if (object(ref)) endpoints.push(ref as Ref);
        }
      if (
        trashGenerations &&
        record.kind === "openQuestion" &&
        Array.isArray(data.candidates)
      )
        for (const candidate of data.candidates) {
          if (
            !object(candidate) ||
            typeof candidate.id !== "string" ||
            !guardFields.get(id)?.has(candidatePrefix + candidate.id) ||
            !Array.isArray(candidate.touches)
          )
            continue;
          for (const ref of candidate.touches)
            if (object(ref)) endpoints.push(ref as Ref);
        }
      for (const endpoint of endpoints) {
        const parent: Identity =
          endpoint.kind === "candidate"
            ? { kind: "openQuestion", id: endpoint.questionId }
            : endpoint;
        const found = requireRecord(parent, null, true, trashGenerations);
        if (found.isErr()) return err(found.error);
        if (endpoint.kind === "candidate")
          guardFields.get(key(parent))?.add(candidatePrefix + endpoint.id);
      }
    }
  }
  const order: number[] = [];
  const remaining = new Set(parsed.map((_, i) => i));
  while (remaining.size) {
    const ready = [...remaining].find((i) =>
      [...(dependencies[i] ?? [])].every((d) => !remaining.has(d)),
    );
    if (ready === undefined)
      return err(problem("Cyclic proposal dependencies."));
    order.push(ready);
    remaining.delete(ready);
  }
  const commands = order.flatMap((i) => (parsed[i] ? [parsed[i].command] : []));
  const simulated = applyStoryCommands(story, commands);
  if (simulated.isErr()) return err(simulated.error);
  // Defaults such as implicit filing can affect fields not named by the call.
  const changed = effects(story, simulated.value.story);
  if (changed.isErr()) return err(changed.error);
  if (changed.value.some((effect) => effect.id.length > MAX_KEY_LENGTH))
    return err(problem("A proposed identity is too long to save and sync."));
  // A command that actually files an article also reviews its destination.
  // Derive defaults from canonical effects, without guarding an article's
  // unrelated existing filing or inventing dependencies for old references.
  for (const effect of changed.value) {
    if (
      object(effect.after) &&
      typeof effect.after.folderId === "string" &&
      (effect.before === null || Object.hasOwn(effect.fields ?? {}, "folderId"))
    ) {
      const found = requireRecord(
        { kind: "folder", id: effect.after.folderId },
        null,
        true,
      );
      if (found.isErr()) return err(found.error);
    }
  }
  for (const effect of changed.value)
    if (effect.before !== null) {
      const fields = guardFields.get(effect.id) ?? new Set<string>();
      for (const f of Object.keys(effect.fields ?? {})) fields.add(f);
      guardFields.set(effect.id, fields);
    }
  const guards: ProposalGuard[] = [...creates.keys()].map((id) => ({
    id,
    generation: trashGenerations ? (generations[id] ?? null) : null,
    fields: null,
  }));
  for (const [id, fields] of guardFields) {
    const data = stored.get(id)?.data;
    if (!object(data)) return err(problem(`Invalid guarded record ${id}.`));
    const baseline: Record<string, FieldValue> = {};
    for (const name of fields) {
      const value = guardedField(data, name);
      if (name.startsWith(candidatePrefix) && !value.present)
        return err(problem(`Missing reference ${id}/${name}.`));
      baseline[name] = value;
    }
    guards.push({ id, generation: generations[id] ?? null, fields: baseline });
  }
  if (trashGenerations) {
    const targets = new Set(guards.map((g) => g.id));
    if (sourceDocument)
      targets.add(`document/${encodeURIComponent(sourceDocument)}`);
    for (const guard of guards) {
      const data = stored.get(guard.id)?.data;
      if (object(data) && typeof data.documentId === "string")
        targets.add(`document/${encodeURIComponent(data.documentId)}`);
    }
    for (const target of targets) {
      const id = `trash/${target}`;
      // Existing canonical links may be suspended. Pin the present marker
      // so restoring it cannot revive this approval. Explicit targets and new
      // references already passed the active-record check above.
      guards.push({
        id,
        generation: generations[id] ?? null,
        fields: stored.has(id) ? {} : null,
      });
    }
  }
  return ok({
    order,
    dependencies: dependencies.map((d) => [...d]),
    guards,
    effects: changed.value,
  });
}

export function checkGuards(
  story: Story,
  generations: Record<string, string | null>,
  guards: readonly ProposalGuard[],
  checkAbsentGenerations = false,
): Result<void, ProposalProblem | StoryError> {
  const records = storyToRecords(story);
  if (records.isErr()) return err(records.error);
  const byId = new Map(records.value.map((r) => [r.id, r]));
  for (const guard of guards) {
    const record = byId.get(guard.id);
    if (guard.fields === null) {
      if (
        record ||
        (checkAbsentGenerations &&
          (generations[guard.id] ?? null) !== guard.generation)
      )
        return err(
          problem(
            `Identity ${guard.id} is occupied or changed since review.`,
            guard.id,
          ),
        );
      continue;
    }
    if (
      !record ||
      (generations[guard.id] ?? null) !== guard.generation ||
      !object(record.data)
    )
      return err(
        problem(`Identity ${guard.id} changed since review.`, guard.id),
      );
    for (const [name, expected] of Object.entries(guard.fields))
      if (!same(guardedField(record.data, name), expected))
        return err(
          problem(`Field ${guard.id}.${name} changed since review.`, guard.id),
        );
    if (
      !guards.some((g) => g.id === `trash/${guard.id}` && g.fields !== null) &&
      story.trash?.some(
        (t) => `${t.kind}/${encodeURIComponent(t.id)}` === guard.id,
      )
    )
      return err(problem(`Reference ${guard.id} is in Trash.`, guard.id));
  }
  return ok(undefined);
}

export const effectValues = (items: readonly ProposalEffect[]) =>
  items.map(({ id, kind, fields }) => ({ id, kind, fields }));

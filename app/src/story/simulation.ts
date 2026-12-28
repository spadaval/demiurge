/**
 * What the models of a simulation answer, and what comes of it. A reply is
 * text from a model, so nothing in it is taken as it stands: a reply that
 * can't be read is a typed problem, and a link to a record that isn't there is
 * left out and said to be.
 *
 * A proposal writes nothing. `proposalCommands` gives the story commands that
 * would add its beats, and is the one way to do that, so that a screen and the
 * co-author add the same ones.
 */

import { err, ok, type Result } from "neverthrow";
import type { Completion, JsonObject, JsonValue } from "../llm/types";
import type { StoryCommand } from "./commands";
import type { Counterfactual } from "./counterfactual";
import { formatRef, parseRef } from "./refs";
import {
  BEAT_LINK_KINDS,
  type BeatLinkKind,
  beatsOfScene,
  type Ref,
  refExists,
  resolveRef,
  type StoryView,
} from "./story";
import type { Issue } from "./tool-schema";
import { activeStory, canonicalStory } from "./trash";
import { planWrite } from "./write";
import { idLike } from "./write-schema";

/** Why a model's reply gave nothing. */
export type ReplyProblem = {
  readonly kind: "empty" | "cut_off" | "malformed";
  readonly message: string;
};

/** What a Player answers for their character. */
export type PlayerMove = {
  readonly intent: string;
  readonly action: string;
  /** What they say aloud or think. */
  readonly spokenOrInternal: string;
  readonly reasoning: string;
  readonly wouldChangeMindIf: string;
};

export const MOVE_FIELDS = [
  "intent",
  "action",
  "spokenOrInternal",
  "reasoning",
  "wouldChangeMindIf",
] as const satisfies readonly (keyof PlayerMove)[];

/** A beat to add. The links are checked: each is of a record there is. */
export type ProposedBeat = {
  /** Free in the scene it was proposed for. */
  readonly id: string;
  readonly name: string;
  readonly summary: string;
  readonly purpose: string;
  readonly learns: string;
  readonly holdsBack: string;
  readonly flashback: boolean;
  /** Event and motivation IDs, as a `Beat` has them. */
  readonly depicts: readonly string[];
  readonly pressures: readonly string[];
} & { readonly [K in BeatLinkKind]: readonly Ref[] };

/** An edit upstream that would make a turn believable. */
export type RetconSuggestion = {
  readonly change: string;
  readonly why: string;
  /** What `write` takes, with `remove` for refs, as the Director gave it. */
  readonly edit: JsonObject | null;
  readonly check: RetconCheck;
};

export type RetconCheck =
  /** `diff.commands` make the edit; the rest says what it would do. */
  | { readonly kind: "checked"; readonly diff: Counterfactual }
  /** Only an idea: nothing is known of what it would do. */
  | { readonly kind: "not_checked"; readonly reason: string };

/** Something of the Director's reply that was left out. */
export type DroppedPart = {
  /** `beats[0].reveals[1]`. */
  readonly path: string;
  readonly said: string;
  readonly reason: string;
};

export type SimulationProposal = {
  readonly summary: string;
  /** The scene the beats are for; null when only an event was given. */
  readonly sceneId: string | null;
  readonly beats: readonly ProposedBeat[];
  readonly retconSuggestions: readonly RetconSuggestion[];
  readonly dropped: readonly DroppedPart[];
};

/** What the Director's reply holds before its edits are checked. */
export type DirectorDraft = Omit<SimulationProposal, "retconSuggestions"> & {
  readonly retcons: readonly Omit<RetconSuggestion, "check">[];
};

// ----------------------------------------------------------- Reading replies

/** Longer than any part of a reply should be. */
const LONGEST = 4_000;
/** More than a scene could use; the rest is dropped. */
const MOST_BEATS = 20;
const MOST_RETCONS = 6;

const isObject = (value: unknown): value is JsonObject =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const asText = (value: JsonValue | undefined): string =>
  typeof value !== "string"
    ? ""
    : value.length > LONGEST
      ? `${value.slice(0, LONGEST).trimEnd()}…`
      : value.trim();

function parsed(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

/** The JSON object a reply is, or has in it. */
function objectIn({
  text,
  finishReason,
}: Pick<Completion, "text" | "finishReason">): Result<
  JsonObject,
  ReplyProblem
> {
  if (finishReason === "length")
    return err({
      kind: "cut_off",
      message: "The reply was cut off before its end.",
    });
  const said = text.replace(/<think>[\s\S]*?(<\/think>|$)/g, "").trim();
  if (said === "")
    return err({ kind: "empty", message: "The model returned no text." });
  const found = [said, said.slice(said.indexOf("{"), said.lastIndexOf("}") + 1)]
    .map(parsed)
    .find(isObject);
  return found
    ? ok(found)
    : err({
        kind: "malformed",
        message: "The reply isn't the JSON object that was asked for.",
      });
}

export function readMove(
  reply: Pick<Completion, "text" | "finishReason">,
): Result<PlayerMove, ReplyProblem> {
  return objectIn(reply).andThen((found) => {
    const wrong = MOVE_FIELDS.filter((key) => typeof found[key] !== "string");
    const move: PlayerMove = {
      intent: asText(found.intent),
      action: asText(found.action),
      spokenOrInternal: asText(found.spokenOrInternal),
      reasoning: asText(found.reasoning),
      wouldChangeMindIf: asText(found.wouldChangeMindIf),
    };
    if (wrong.length > 0)
      return err({
        kind: "malformed" as const,
        message: `The reply has no ${wrong.join(", ")}.`,
      });
    return move.intent === "" && move.action === ""
      ? err({
          kind: "empty" as const,
          message: "The reply has neither an intent nor an action.",
        })
      : ok(move);
  });
}

/** The Director's reply, with its links checked against `source`. */
export function readDirection(
  reply: Pick<Completion, "text" | "finishReason">,
  source: StoryView,
  sceneId: string | null,
): Result<DirectorDraft, ReplyProblem> {
  const story = activeStory(source);
  return objectIn(reply).andThen((found) => {
    const dropped: DroppedPart[] = [];
    const drop = (path: string, value: unknown, reason: string) => {
      const said =
        typeof value === "string" ? value : (JSON.stringify(value) ?? "");
      dropped.push({ path, said: said.slice(0, 200), reason });
    };
    const list = (from: JsonObject, key: string, at: string): JsonValue[] => {
      const value = from[key];
      if (value === undefined || value === null) return [];
      if (Array.isArray(value)) return value;
      drop(at, value, "it isn't a list");
      return [];
    };
    const refsAt = (
      from: JsonObject,
      key: string,
      at: string,
      kind?: Ref["kind"],
    ): Ref[] => {
      const refs = new Map<string, Ref>();
      for (const [i, value] of list(from, key, `${at}.${key}`).entries()) {
        const where = `${at}.${key}[${i}]`;
        const ref =
          typeof value === "string" ? parseRef(value.trim()) : err("");
        if (ref.isErr()) {
          drop(where, value, "it isn't a ref");
          continue;
        }
        const target = resolveRef(story, ref.value);
        if (!refExists(story, target))
          drop(where, value, "there is no such record");
        else if (kind !== undefined && target.kind !== kind)
          drop(
            where,
            value,
            `it isn't ${kind === "event" ? "an" : "a"} ${kind}`,
          );
        else if (target.kind === "rule")
          drop(where, value, "a beat can't link to a rule");
        else refs.set(formatRef(target), target);
      }
      return [...refs.values()];
    };
    const taken = new Set(
      sceneId === null
        ? []
        : beatsOfScene(canonicalStory(source), sceneId).map(({ id }) => id),
    );
    const beats: ProposedBeat[] = [];
    for (const [i, value] of list(found, "beats", "beats").entries()) {
      const at = `beats[${i}]`;
      if (!isObject(value)) {
        drop(at, value, "it isn't an object");
        continue;
      }
      const name = asText(value.name);
      if (name === "") {
        drop(at, value, "it has no name");
        continue;
      }
      if (beats.length === MOST_BEATS) {
        drop(at, name, `${MOST_BEATS} beats is the most`);
        continue;
      }
      const link = (how: BeatLinkKind) => refsAt(value, how, at);
      beats.push({
        id: freeId(idLike(name) || "beat", taken),
        name,
        summary: asText(value.summary),
        purpose: asText(value.purpose),
        learns: asText(value.learns),
        holdsBack: asText(value.holdsBack),
        flashback: value.flashback === true,
        depicts: refsAt(value, "depicts", at, "event").map(({ id }) => id),
        pressures: refsAt(value, "pressures", at, "drive").map(({ id }) => id),
        reveals: link("reveals"),
        implies: link("implies"),
        withholds: link("withholds"),
        plants: link("plants"),
        paysOff: link("paysOff"),
        reliesOn: link("reliesOn"),
      });
    }
    const retcons: DirectorDraft["retcons"][number][] = [];
    for (const [i, value] of list(
      found,
      "retconSuggestions",
      "retconSuggestions",
    ).entries()) {
      const at = `retconSuggestions[${i}]`;
      const change = isObject(value) ? asText(value.change) : "";
      if (!isObject(value) || change === "")
        drop(at, value, "it doesn't say what to change");
      else if (retcons.length === MOST_RETCONS)
        drop(at, change, `${MOST_RETCONS} suggestions is the most`);
      else
        retcons.push({
          change,
          why: asText(value.why),
          edit: isObject(value.edit) ? value.edit : null,
        });
    }
    const summary = asText(found.summary);
    return summary === "" && beats.length === 0 && retcons.length === 0
      ? err({
          kind: "malformed" as const,
          message:
            "The reply has no summary, no beats and no changes to suggest.",
        })
      : ok({ summary, sceneId, beats, retcons, dropped });
  });
}

/** `base`, or that with a number, whichever `taken` lacks; it is taken then. */
function freeId(base: string, taken: Set<string>): string {
  let id = base;
  for (let n = 2; taken.has(id); n++) id = `${base}-${n}`;
  taken.add(id);
  return id;
}

// ------------------------------------------------------------------ Applying

/**
 * The commands that add the proposal's beats to a scene, after those it has,
 * for one batch (`executeStoryPlan`). They are planned as the co-author's
 * `write` plans them. `source` is the story as it is now: a beat whose ID has
 * been taken since gets another, and a link to a record that has gone since is
 * an issue, so nothing is added without the writer hearing why.
 */
export function proposalCommands(
  source: StoryView,
  proposal: Pick<SimulationProposal, "beats">,
  sceneId: string,
): Result<StoryCommand[], Issue[]> {
  const story = canonicalStory(source);
  const taken = new Set(beatsOfScene(story, sceneId).map(({ id }) => id));
  const beats = proposal.beats.map((beat) => {
    return {
      ref: {
        kind: "beat" as const,
        sceneId,
        id: freeId(beat.id, taken),
      },
      name: beat.name,
      summary: beat.summary,
      purpose: beat.purpose,
      learns: beat.learns,
      holdsBack: beat.holdsBack,
      flashback: beat.flashback,
      depicts: [...beat.depicts],
      pressures: [...beat.pressures],
      ...Object.fromEntries(
        BEAT_LINK_KINDS.map((how) => [how, [...beat[how]]]),
      ),
    };
  });
  return planWrite(story, { beats }).map(({ commands }) => commands);
}

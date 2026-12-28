/**
 * What a simulation says, as a writer reads it. The co-author reads the same
 * findings with refs in them (`counterfactualLines`).
 */
import type { SimulationRun } from "~/agent/simulate";
import type { AnchorEffect, Counterfactual } from "~/story/counterfactual";
import { formatRef } from "~/story/refs";
import type { DroppedPart } from "~/story/simulation";
import type { Ref, Story } from "~/story/story";
import { refLabel } from "~/story/touches";
import { canonicalStory } from "~/story/trash";
import { plural } from "./inspector-parts";
import { after } from "./simulation-plan";

export type CallProblem = NonNullable<
  NonNullable<SimulationRun["director"]>["problem"]
>;

/** What an edit would do, one line for each thing. */
export interface EditEffects {
  readonly breaks: readonly string[];
  readonly resolves: readonly string[];
  readonly moves: readonly string[];
  readonly unknown: readonly string[];
}

export const EFFECT_NAMES = {
  breaks: "Adds a problem",
  resolves: "Resolves",
  moves: "Moves",
  unknown: "Not known",
} as const satisfies Record<keyof EditEffects, string>;

const ANCHORED: Readonly<Record<AnchorEffect, string>> = {
  removed: "goes away",
  released: "is no longer fixed",
  fixed: "becomes fixed",
  record: "reads differently",
  time: "changes its time",
  order: "changes its order with other events",
  causes: "changes what it causes or comes from",
  participants: "changes who takes part",
  changes: "changes what turns at it",
  shown: "changes the scenes that show it",
};

const list = (words: readonly string[]) =>
  words.length < 2
    ? words.join("")
    : `${words.slice(0, -1).join(", ")} and ${words.at(-1)}`;

export function editEffects(story: Story, diff: Counterfactual): EditEffects {
  // Commands refuse a story with its trash left out, as a page has it.
  const next = after(canonicalStory(story), diff.commands).unwrapOr(story);
  /** As it is called after the edit, or was before if the edit removes it. */
  const name = (ref: Ref) => {
    const now = refLabel(next, ref);
    return `“${now === "" || now === ref.id || now === formatRef(ref) ? refLabel(story, ref) : now}”`;
  };
  const where = ({ scene, beat }: { scene: Ref; beat?: Ref }) =>
    beat ? `${name(beat)} in ${name(scene)}` : name(scene);
  const { pacingDelta: pacing } = diff;
  return {
    breaks: [
      ...diff.addedContradictions.map(({ message }) => message),
      ...diff.addedRuleFindings.map(
        ({ ruleName, message }) => `${ruleName}: ${message}`,
      ),
      ...pacing.added.map(({ message }) => `Pacing: ${message}`),
    ],
    resolves: [
      ...diff.resolvedContradictions.map(({ message }) => message),
      ...diff.resolvedRuleFindings.map(
        ({ ruleName, message }) => `${ruleName}: ${message}`,
      ),
      ...pacing.gone.map(({ message }) => `Pacing: ${message}`),
    ],
    moves: [
      ...diff.affectedCanonAnchors.map(
        ({ event, effects }) =>
          `The fixed event ${name(event)} ${list(effects.map(({ how }) => ANCHORED[how]))}.`,
      ),
      ...diff.shiftedDisclosures.map(({ ref, how, before, after }) => {
        const [does, never] =
          how === "opens"
            ? ["is first asked", "is no longer asked"]
            : how === "answers"
              ? ["is answered", "is no longer answered"]
              : ["first reaches the reader", "no longer reaches the reader"];
        if (after === null) return `${name(ref)} ${never}.`;
        const now = `${name(ref)} ${does} in ${where(after)}`;
        return before === null
          ? `${now}.`
          : where(before) === where(after)
            ? `${now}, which moves.`
            : `${now}, not in ${where(before)}.`;
      }),
      ...pacing.scenes.map(({ scene, before, after }) =>
        before === null
          ? `${name(scene)} is a new scene.`
          : after === null
            ? `${name(scene)} goes away.`
            : `${name(scene)} turns other things than it did.`,
      ),
      ...diff.decisions.map(({ question, after, leftOpen }) =>
        leftOpen
          ? `${name(question)} is left open for the reader.`
          : after === null
            ? `${name(question)} is open again.`
            : `${name(question)} is settled: ${name(after)}.`,
      ),
      ...diff.changedRuleFindings.map(
        ({ after: { ruleName, message } }) =>
          `${ruleName} still objects: ${message}`,
      ),
    ],
    unknown: [
      ...new Set([
        ...diff.skippedRules.map(({ ruleName }) => ruleName),
        ...diff.ruleErrors.map(({ ruleName }) => ruleName),
      ]),
    ].map((rule) => `What the rule “${rule}” would find.`),
  };
}

const FIELDS: Readonly<Record<string, string>> = {
  depicts: "what happens in it",
  pressures: "what it tests",
  reveals: "what it reveals",
  implies: "what it hints at",
  withholds: "what it holds back",
  plants: "what it sets up",
  paysOff: "what it pays off",
  reliesOn: "what it relies on",
};

/** Where in the Director's answer something was: "Beat 2, what it reveals". */
export function partName({ path }: DroppedPart): string {
  const [, list, index, field] =
    /^(beats|retconSuggestions)(?:\[(\d+)\])?(?:\.(\w+))?/.exec(path) ?? [];
  if (!list) return path;
  const what = list === "beats" ? "Beat" : "Change upstream";
  const which = index === undefined ? `${what}s` : `${what} ${+index + 1}`;
  return field ? `${which}, ${FIELDS[field] ?? field}` : which;
}

/** What a run that has ended came to, in a line. */
export function outcomeOf({
  players,
  proposal,
  stopped,
  written,
}: {
  readonly players: SimulationRun["players"];
  readonly proposal: SimulationRun["proposal"];
  readonly stopped: boolean;
  /** Whether its beats went into the scene. */
  readonly written: boolean;
}): string {
  const moves = players.filter(({ outcome }) => outcome.ok).length;
  const came = `${plural(moves, "move")} came back`;
  if (stopped)
    return written
      ? "Stopped."
      : moves === 0
        ? "Stopped before any move came back. Nothing was written."
        : `Stopped. ${came}, and nothing was written.`;
  if (written) return "";
  if (moves === 0) return "No character gave a move, so nothing was written.";
  return proposal
    ? "The Director gave no beats, so nothing was written."
    : `${came}, but the Director gave nothing to write.`;
}

/**
 * World cards as generation sees them: an entry's facts rendered at the story
 * position of the document being written (docs/rebuild/story-time.md, "What
 * generation sees").
 *
 * At a scene, a card has up to three fact sections:
 * - `Facts (known to the reader):` facts that hold at the scene and were
 *   revealed before it, so the prose can state them openly;
 * - `Known to the author, not yet revealed to the reader:` facts that hold at
 *   the scene but no earlier scene has shown;
 * - `Uncertain at this point in the story (do not state as fact):` facts whose
 *   value at the scene isn't settled, with every value they might have.
 * Facts with no value at the scene (never set, cleared, a relation that has
 * ended) are left out. Values the reader was shown earlier but that no longer
 * hold are not rendered.
 *
 * A document that isn't a scene in the outline has no story position, so its
 * cards show what holds at the start of the story, flagging every fact that
 * changes later rather than guessing which value applies. There is no reader
 * position either, so nothing is marked revealed or unrevealed.
 */

import type { FactAt, SceneContext } from "../time/holds";
import { cardHeader } from "../world/card";
import type { Entry, Fact, FieldValue } from "../world/facts";
import { KIND_DEFINITIONS, templateDefinition } from "../world/kinds";
import { relationDefinition, relationLabel } from "../world/relations";

/** Where the document being written sits in the story. */
export type StoryPosition =
  | { kind: "scene"; context: SceneContext }
  /** A scene in the unified story bible (not in the legacy outline/timeline). */
  | { kind: "bible_scene"; scene: string }
  /** Not a scene in the outline or story bible: no story position. */
  | { kind: "none" };

/**
 * Current World Wiki details for an entry backed by the unified story bible:
 * its kind label, notes, bible facts split by reader knowledge at this scene,
 * active drives (for actors), and bounded active prose from its article
 * document. Legacy world entries have no `wiki` property and render unchanged.
 */
export interface WikiCardData {
  readonly ref: string;
  readonly kindLabel: string;
  readonly summary?: string;
  readonly notes: string;
  /** Plain world facts about this article not withheld at this scene. */
  readonly facts: readonly string[];
  /** Facts explicitly revealed by an earlier scene in telling order. */
  readonly revealedFacts: readonly string[];
  /** Facts withheld from the reader at or before this scene. */
  readonly withheldFacts: readonly string[];
  readonly drives: readonly string[];
  /** Bounded active prose from the article's Plate document (no writer notes). */
  readonly prose: string;
  /** True when the current scene explicitly links this article in the bible. */
  readonly linkedToScene: boolean;
}

/** A world entry as generation sees it: legacy facts plus optional Wiki data. */
export type ContextEntry = Entry & { readonly wiki?: WikiCardData };

type Section = "facts" | "author_only" | "uncertain";

const HEADINGS: Record<Section, string> = {
  facts: "Facts (known to the reader):",
  author_only: "Known to the author, not yet revealed to the reader:",
  uncertain: "Uncertain at this point in the story (do not state as fact):",
};

const NONE_HEADING = "Facts (at the start of the story):";

/**
 * Renders `entry`'s card at `position`. `world` is every entry; a relation to
 * an entry not in it (its document is gone) is left off the card.
 */
export function renderCardAt(
  entry: ContextEntry,
  position: StoryPosition,
  world: readonly ContextEntry[],
): string {
  const titles = new Map(world.map((e) => [e.documentId, e.title]));
  const lines = entry.wiki ? wikiHeader(entry, entry.wiki) : cardHeader(entry);
  if (position.kind === "scene") {
    const { context } = position;
    const sections: [Section, readonly FactAt[]][] = [
      ["facts", context.revealed],
      ["author_only", context.unrevealed],
      ["uncertain", context.uncertain],
    ];
    for (const [section, facts] of sections) {
      const rendered = facts.flatMap((at) => {
        const line = sceneLine(entry.documentId, at, section, titles);
        return line === null ? [] : [line];
      });
      if (rendered.length > 0) lines.push(HEADINGS[section], ...rendered);
    }
  } else {
    const legacyFacts = factsAtStart(entry, world, titles);
    if (legacyFacts.length > 0) {
      lines.push(
        position.kind === "none" ? NONE_HEADING : "Facts:",
        ...legacyFacts,
      );
    }
  }
  if (entry.wiki) appendWikiDetails(lines, entry.wiki);
  return lines.join("\n");
}

function wikiHeader(entry: ContextEntry, wiki: WikiCardData): string[] {
  const kind = wiki.kindLabel || KIND_DEFINITIONS[entry.kind].label;
  const template =
    entry.template === null ? undefined : templateDefinition(entry.template);
  const lines = [
    `${entry.title} (${template ? `${kind}: ${template.label}` : kind})`,
  ];
  if (entry.aliases.length > 0) {
    lines.push(`Aliases: ${entry.aliases.join("; ")}`);
  }
  if (entry.tags.length > 0) lines.push(`Tags: ${entry.tags.join(", ")}`);
  return lines;
}

function appendWikiDetails(lines: string[], wiki: WikiCardData): void {
  if (wiki.summary) lines.push(`Summary: ${wiki.summary}`);
  if (wiki.notes !== "") lines.push(`Notes: ${wiki.notes}`);
  if (wiki.revealedFacts.length > 0) {
    lines.push(
      HEADINGS.facts,
      ...wiki.revealedFacts.map((fact) => `- ${fact}`),
    );
  }
  if (wiki.facts.length > 0) {
    lines.push("Facts:", ...wiki.facts.map((fact) => `- ${fact}`));
  }
  if (wiki.withheldFacts.length > 0) {
    lines.push(
      HEADINGS.author_only,
      ...wiki.withheldFacts.map((fact) => `- ${fact}`),
    );
  }
  if (wiki.drives.length > 0) {
    lines.push("Drives:", ...wiki.drives.map((drive) => `- ${drive}`));
  }
  if (wiki.prose !== "") {
    lines.push("Article:", wiki.prose);
  }
}

/**
 * The line `at` contributes to `owner`'s card, or null if it is not one of
 * `owner`'s facts. A symmetric relation is stored once, on the entry that
 * added it, so it also shows on the other end's card.
 */
function sceneLine(
  owner: string,
  at: FactAt,
  section: Section,
  titles: ReadonlyMap<string, string>,
): string | null {
  const { fact, state } = at;
  if (fact.kind === "field") {
    if (at.entry !== owner) return null;
    if (state.status === "holds") return `- ${fact.name}: ${state.value}`;
    if (state.status === "absent") return null;
    const values = state.candidates.map((c) =>
      c.value === null ? "not set" : String(c.value),
    );
    return `- ${fact.name}: ${values.join(" or ")}`;
  }
  const other =
    at.entry === owner
      ? fact.target
      : fact.target === owner && relationDefinition(fact.type).symmetric
        ? at.entry
        : null;
  const title = other === null ? undefined : titles.get(other);
  if (title === undefined || state.status === "absent") return null;
  const line = `- ${relationLabel(fact.type)} ${title}`;
  const mayEnd =
    section === "uncertain" &&
    state.status === "uncertain" &&
    state.candidates.some((c) => c.value === null);
  return mayEnd ? `${line} (may or may not hold)` : line;
}

/**
 * Fact lines for a document with no story position, in the order a scene's
 * card uses: own fields, own relations, then symmetric relations stored on
 * other entries.
 */
function factsAtStart(
  entry: Entry,
  world: readonly Entry[],
  titles: ReadonlyMap<string, string>,
): string[] {
  const lines: string[] = [];
  for (const [name, fact] of Object.entries(entry.fields)) {
    const changes = changesNote(fact);
    if (fact.base !== null) {
      lines.push(`- ${name}: ${fact.base.value}${changes}`);
    } else if (changes !== "") {
      lines.push(`- ${name}: not set at the start${changes}`);
    }
  }
  const relation = (label: string, holds: Fact<true>) => {
    const changes = changesNote(holds);
    if (holds.base !== null) lines.push(`- ${label}${changes}`);
    else if (changes !== "") {
      lines.push(`- ${label}: does not hold at the start${changes}`);
    }
  };
  for (const { type, target, holds } of entry.relations) {
    const title = titles.get(target);
    if (title !== undefined) relation(`${relationLabel(type)} ${title}`, holds);
  }
  for (const other of world) {
    for (const { type, target, holds } of other.relations) {
      if (target === entry.documentId && relationDefinition(type).symmetric) {
        relation(`${relationLabel(type)} ${other.title}`, holds);
      }
    }
  }
  return lines;
}

function changesNote(fact: Fact<FieldValue | true>): string {
  return fact.changes.length > 0 ? " (changes later in the story)" : "";
}

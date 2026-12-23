import type { ArticleKind } from "~/story/wiki";

/**
 * The colour a kind of article has wherever one is marked, as a reference to
 * its token in `styles.css`. There are more kinds than hues that can be told
 * apart, so the rarer ones share the hue of the kind they are closest to: a
 * kind's name is always nearby, and never the colour alone.
 */
const HUES = {
  person: "person",
  organization: "organization",
  place: "place",
  culture: "culture",
  species: "culture",
  magic_system: "magic",
  natural_law: "magic",
  object: "object",
  technology: "object",
  note: "history",
} as const satisfies Record<ArticleKind, string>;

export const kindHue = (kind: ArticleKind): string =>
  `var(--kind-${HUES[kind]})`;

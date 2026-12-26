/** These records are readable by the co-author, but aren't general-purpose
 * Ref targets. Compound keys mirror storage, including the baseline tag. */
import {
  ENTITY_STATE_KEY,
  type EntityState,
  ETUDE_LINK_KEY,
  type EtudeLink,
} from "./story";

export const WORLD_KINDS = [
  "relationship",
  "entity-state",
  "etude",
  "etude-link",
] as const;
export type WorldKind = (typeof WORLD_KINDS)[number];
export type WorldTarget = { kind: WorldKind; id: string };
export const isWorldKind = (kind: string): kind is WorldKind =>
  WORLD_KINDS.some((k) => k === kind);
const encoded = (parts: string[]) => parts.map(encodeURIComponent).join("/");
export const stateId = (
  s: Pick<EntityState, "subject" | "attribute" | "event">,
) => encoded(ENTITY_STATE_KEY(s));
export const linkId = (link: EtudeLink) => encoded(ETUDE_LINK_KEY(link));

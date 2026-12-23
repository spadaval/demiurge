/**
 * The beat forms a writer has open in Outline, a new one's and one being
 * changed. They are kept as the document's pending work, as an alternative
 * is, so that leaving the page never loses what is typed in them.
 */
import type { DocumentWork } from "./document-work";
import { makeBeatId } from "./passages-controller";
import type { Beat, BeatInput } from "./passages-model";

export interface BeatDraft extends Required<BeatInput> {
  /** Whether a new one takes the selected prose. */
  readonly anchor: boolean;
}
export interface BeatWork {
  readonly adding: BeatDraft | null;
  readonly editing: {
    readonly id: string;
    readonly from: BeatDraft;
    readonly draft: BeatDraft;
  } | null;
}
export const NO_BEATS: BeatWork = { adding: null, editing: null };

export const beatDraft = (beat?: Beat, anchor = false): BeatDraft => ({
  id: beat?.id ?? makeBeatId(),
  name: beat?.name ?? "",
  summary: beat?.summary ?? "",
  purpose: beat?.purpose ?? "",
  learns: beat?.learns ?? "",
  holdsBack: beat?.holdsBack ?? "",
  anchor,
});
const FIELDS = ["name", "summary", "purpose", "learns", "holdsBack"] as const;
export const beatEditDirty = ({ editing }: BeatWork): boolean =>
  editing !== null &&
  FIELDS.some((field) => editing.draft[field] !== editing.from[field]);
const dirty = (work: BeatWork): boolean =>
  beatEditDirty(work) ||
  (work.adding !== null && FIELDS.some((f) => work.adding?.[f] !== ""));

export const beatSlot = (work: DocumentWork, documentId: string) =>
  work.slot<BeatWork>(documentId, "beat", {
    title: "Beat",
    panel: "outline",
    initial: () => NO_BEATS,
    pending: dirty,
  });

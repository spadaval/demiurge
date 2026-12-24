/**
 * What a writer is typing into a scene's beats: a new one, a change to one,
 * or a note for its next draft. It is kept as the document's pending work,
 * so that leaving the page never loses it.
 */
import type { DocumentWork } from "./document-work";
import { makeBeatId } from "./passages-controller";
import type { Beat, BeatInput } from "./passages-model";

export type BeatDraft = Required<BeatInput>;

export interface BeatWork {
  readonly adding: {
    readonly draft: BeatDraft;
    /** The beat it goes before, or null for the end. */
    readonly before: string | null;
    /** The paragraphs already written for it. */
    readonly blocks: readonly string[];
    /** Its save was refused. */
    readonly problem?: string;
  } | null;
  readonly editing: {
    readonly id: string;
    readonly from: BeatDraft;
    readonly draft: BeatDraft;
    readonly problem?: string;
  } | null;
  readonly note: { readonly beatId: string; readonly text: string } | null;
}
export const NO_BEATS: BeatWork = { adding: null, editing: null, note: null };

export const beatDraft = (beat?: Beat): BeatDraft => ({
  id: beat?.id ?? makeBeatId(),
  name: beat?.name ?? "",
  summary: beat?.summary ?? "",
  purpose: beat?.purpose ?? "",
  learns: beat?.learns ?? "",
  holdsBack: beat?.holdsBack ?? "",
});
const FIELDS = ["name", "summary", "purpose", "learns", "holdsBack"] as const;
export const beatChanged = ({
  from,
  draft,
}: {
  readonly from: BeatDraft;
  readonly draft: BeatDraft;
}): boolean => FIELDS.some((field) => draft[field] !== from[field]);

/** Only what was typed: the rest may have been written elsewhere since. */
export const beatPatch = ({
  from,
  draft,
}: {
  readonly from: BeatDraft;
  readonly draft: BeatDraft;
}): Partial<Omit<BeatDraft, "id">> =>
  Object.fromEntries(
    FIELDS.filter((field) => draft[field] !== from[field]).map((field) => [
      field,
      draft[field],
    ]),
  );

export const beatSlot = (work: DocumentWork, documentId: string) =>
  work.slot<BeatWork>(documentId, "beat", {
    title: "Beat",
    panel: "beats",
    initial: () => NO_BEATS,
    pending: ({ adding, editing, note }) =>
      (editing !== null && beatChanged(editing)) ||
      (adding !== null && FIELDS.some((f) => adding.draft[f] !== "")) ||
      (note !== null && note.text.trim() !== ""),
  });

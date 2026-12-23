/**
 * The alternative a writer has open in Outline: a new one, which isn't stored
 * until it is saved, or a stored one being changed. It is kept as the
 * document's pending work rather than in the panel, so that closing the tools,
 * switching between them or leaving the page never loses its words.
 */
import { nanoid, type Value } from "platejs";
import type { DocumentWork } from "./document-work";
import type { AlternativeDraft } from "./passages-controller";
import type { BranchVersion } from "./passages-model";

export interface OpenAlternative {
  /** Tells one opening from the next, whatever each was opened on. */
  readonly id: string;
  readonly at:
    | { readonly kind: "new"; readonly draft: AlternativeDraft }
    | {
        readonly kind: "version";
        readonly branchId: string;
        readonly versionId: string;
      };
  /** The version as it was when it was opened. */
  readonly opened: BranchVersion;
  /** The version as this editor last left it, by which others' changes show. */
  readonly known: BranchVersion;
  readonly label: string;
  /** What the editor holds; null until something is typed. */
  readonly value: Value | null;
  /** Whether it differs from what was opened. */
  readonly dirty: boolean;
  /** Being saved, and so not to be typed in or saved again. */
  readonly saving: boolean;
}

export const openAlternative = (
  at: OpenAlternative["at"],
  opened: BranchVersion,
): OpenAlternative => ({
  id: nanoid(),
  at,
  opened,
  known: opened,
  label: opened.label,
  value: null,
  dirty: false,
  saving: false,
});

/** The passage whose versions it belongs to; null for a new passage. */
export const alternativeBranch = ({ at }: OpenAlternative): string | null =>
  at.kind === "version"
    ? at.branchId
    : at.draft.target.kind === "branch"
      ? at.draft.target.branchId
      : null;

export const alternativeSlot = (work: DocumentWork, documentId: string) =>
  work.slot<OpenAlternative | null>(documentId, "outline", {
    title: "Alternative",
    initial: () => null,
    pending: (open) => open?.dirty ?? false,
  });

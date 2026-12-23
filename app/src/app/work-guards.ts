import type { AppServices } from "./hooks";
import { pendingPageFields } from "./page-field";
import { createPendingEdits } from "./pending-edits";
import { nextEdited } from "./talk";

/** Session controls and operations, never the existence of saved proposals.
 * The review service holds `open` while its controls are attached, releasing
 * on close. It holds or tracks `operations` for the entire stage/accept/decline
 * operation, starting before its first asynchronous read and releasing on
 * every exit. Closing a review must also invalidate its callbacks. */
export function createReviewWork() {
  return { open: createPendingEdits(), operations: createPendingEdits() };
}

type Work = Pick<
  AppServices,
  | "generation"
  | "talk"
  | "trees"
  | "bible"
  | "trash"
  | "manuscript"
  | "reviewWork"
  | "documentWork"
>;

/** Includes request assembly, before a provider starts streaming. */
export function generating({
  generation,
  talk,
  trees,
}: Pick<Work, "generation" | "talk" | "trees">) {
  return generation.isBusy() || talk.running.get().size > 0 || trees.isBusy();
}

/** Live checks are shared by Versions and departure. */
export function inFlightWork(services: Work): string | null {
  if (services.documentWork.busy())
    return "Finish or stop pending document work";
  if (generating(services)) return "Finish or stop generation";
  if (services.manuscript.creation.get().pending)
    return "Finish opening the scene";
  if (services.trash.removing.get().size || services.trash.restoring.get().size)
    return "A Trash operation is still saving. Try again once it finishes.";
  if (
    services.bible.edits.pending() ||
    services.talk.hasPendingEdits() ||
    services.trees.isSaving()
  )
    return "An edit is still saving. Try again once it finishes.";
  if (services.reviewWork.operations.pending())
    return "A story proposal is still running. Try again once it finishes.";
  return null;
}

export function preventDeparture(
  services: AppServices,
  destination:
    | "switching versions"
    | "changing the whole world"
    | "leaving this world",
): string | null {
  if (generating(services))
    return `Finish or stop generation before ${destination}.`;
  // A field owns its pending save. Keep its return destination visible
  // instead of hiding it behind the generic Bible edit reason.
  const pending = pendingPageFields(services);
  if (pending) {
    const saving =
      services.bible.edits.pending() || services.talk.hasPendingEdits();
    return `${saving ? "An edit is still saving. " : ""}Save or discard unfinished ${pending} before ${destination}.`;
  }
  const work = inFlightWork(services);
  if (work) return work.endsWith(".") ? work : `${work} before ${destination}.`;
  if (services.documentWork.pending())
    return `Finish or discard pending document work from World home before ${destination}.`;
  if (services.reviewWork.open.pending())
    return `Close the story review before ${destination}. Its saved proposal will remain available.`;
  if ([...services.talk.nextTurns.get().values()].some(nextEdited))
    return `Send or discard the edited Talk request before ${destination}.`;
  const tree = services.trees.unfinished();
  if (tree) return `${tree} before ${destination}.`;
  if (services.titleDrafts.hasPending())
    return `Save or finish the edited title before ${destination}.`;
  if (
    [...services.talk.unsent.get().values()].some(
      (draft) => draft.text || draft.title || draft.renaming,
    )
  )
    return `Send or clear unsent ${destination === "leaving this world" ? "Talk" : "discussion"} drafts before ${destination}.`;
  return null;
}

/** Browser close/reload uses the same live guard as Versions and departure. */
export function protectBrowserUnload(
  services: AppServices,
  target: EventTarget = window,
): () => void {
  const check = (event: Event) => {
    if (
      !services.workspace.hasUnsavedChanges() &&
      !preventDeparture(services, "leaving this world")
    )
      return;
    void services.workspace.flushAll();
    event.preventDefault();
  };
  target.addEventListener("beforeunload", check);
  return () => target.removeEventListener("beforeunload", check);
}

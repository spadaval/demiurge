import type { AppServices } from "./hooks";
import { pendingPageFields } from "./page-field";
import { createPendingEdits } from "./pending-edits";
import { unfinishedTalk } from "./talk";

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
  | "simulations"
>;

/** Includes request assembly, before a provider starts streaming. */
export function generating({
  generation,
  talk,
  trees,
  simulations,
}: Pick<Work, "generation" | "talk" | "trees" | "simulations">) {
  return (
    generation.isBusy() ||
    talk.running.get().size > 0 ||
    trees.isBusy() ||
    simulations.isBusy()
  );
}

/** Live checks are shared by Worldlines and departure. */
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
    | "switching worldlines"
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
  const talk = [...unfinishedTalk(services.talk).values()];
  if (talk.some(({ isEdited }) => isEdited))
    return `Send or discard your edits to what the co-author is sent before ${destination}.`;
  const tree = services.trees.unfinished();
  if (tree) return `${tree} before ${destination}.`;
  if (services.titleDrafts.hasPending())
    return `Save or finish the edited title before ${destination}.`;
  if (talk.length > 0)
    return `Send or clear your unsent messages to the co-author before ${destination}.`;
  return null;
}

/**
 * What another device's changes have to wait for: anything here that would
 * later save over them without having seen them, or that is in the middle of
 * reading and writing. Open documents aren't, since they are saved and held.
 * A message not sent yet isn't either: it only adds to what is there.
 */
export function holdsOffSync(services: AppServices): string | null {
  if (generating(services))
    return "They go in once the text being written is finished or stopped.";
  const pending = pendingPageFields(services);
  if (pending) return `Save or discard unfinished ${pending} to let them in.`;
  if (services.documentWork.all.get().some(({ tool }) => tool === "beat"))
    return "Save or discard the beat being edited to let them in.";
  const work = inFlightWork(services);
  if (work) return work.endsWith(".") ? work : `${work} to let them in.`;
  if (services.titleDrafts.hasPending())
    return "Save or discard the edited title to let them in.";
  if (services.articleDrafts.hasUnsavedChanges())
    return "The article's first text is still being saved.";
  if (services.reviewWork.open.pending())
    return "Close the story review to let them in.";
  const tree = services.trees.unfinished();
  if (tree) return `${tree} to let them in.`;
  if (
    [...services.talk.unsent.get().values()].some(
      ({ renaming, title }) => renaming && title,
    )
  )
    return "Save or cancel the conversation's new name to let them in.";
  return null;
}

/** Browser close/reload uses the same live guard as Worldlines and departure. */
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

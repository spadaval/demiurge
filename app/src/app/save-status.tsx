import { Check, CircleAlert, CircleDot, LockKeyhole } from "lucide-react";
import type { DocumentSession, SaveStatus } from "~/workspace/document-session";
import { describeSaveStatus } from "./environment";
import { useStore } from "./hooks";

/** A status the writer must act on: shown as an alert under the title. */
export const isProblem = (status: SaveStatus) =>
  status.kind === "invalid" || status.kind === "failed";

const said = (status: SaveStatus) =>
  isProblem(status) ? "Not saved" : describeSaveStatus(status);

/** Whether the document is saved, as one small mark; in words when it isn't. */
export function SaveIcon({ session }: { session: DocumentSession }) {
  const status = useStore(session.status);
  const Icon = isProblem(status)
    ? CircleAlert
    : status.kind === "read_only"
      ? LockKeyhole
      : status.kind === "saved"
        ? Check
        : CircleDot;
  const quiet = status.kind !== "read_only" && !isProblem(status);
  return (
    <output
      className="save-status save-icon"
      data-status={isProblem(status) ? "problem" : status.kind}
      title={said(status)}
    >
      <Icon size={16} aria-hidden="true" />
      <span className={quiet ? "visually-hidden" : undefined}>
        {said(status)}
      </span>
    </output>
  );
}

/** The same in words, where a page has a line for it. */
export function SaveStatusLine({ session }: { session: DocumentSession }) {
  const status = useStore(session.status);
  return (
    <output
      className={
        isProblem(status) ? "save-status save-status-problem" : "save-status"
      }
    >
      {said(status)}
    </output>
  );
}

/** What went wrong and what happens next, under the title, when a save fails. */
export function SaveProblem({ session }: { session: DocumentSession }) {
  const status = useStore(session.status);
  if (!isProblem(status)) return null;
  return (
    <p className="save-problem" role="alert">
      {describeSaveStatus(status)}
    </p>
  );
}

/**
 * What an action on a thing says back: a toast with Undo, the question a
 * deletion asks, and a quiet line for screen readers. Drawn over everything,
 * so it shows whether or not the sidebar does.
 */
import { X } from "lucide-react";
import { type ReactNode, useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useServices, useStore } from "./hooks";
import type { ObjectQuestion } from "./objects";
import { TrashConfirm } from "./trash-page";

export function ObjectsHost() {
  const { objects } = useServices();
  const question = useStore(objects.question);
  const notice = useStore(objects.notice);
  const undoable = useStore(objects.undos)
    .filter((u) => u.shown)
    .at(-1);
  const said = useStore(objects.said);
  return createPortal(
    <>
      <output className="visually-hidden">{said}</output>
      <div className="toasts" aria-live="polite">
        {notice && (
          <Toast
            text={notice.text}
            error={notice.error ?? false}
            dismiss={() => objects.notice.set(null)}
          />
        )}
        {undoable && (
          <Toast
            key={undoable.id}
            text={undoable.text}
            undo={() => void objects.undo(undoable.id)}
            dismiss={() => objects.dismissUndo(undoable.id)}
          />
        )}
      </div>
      {question && (
        <Question
          question={question}
          close={() => objects.question.set(null)}
        />
      )}
    </>,
    document.body,
  );
}

function Toast({
  text,
  error = false,
  undo,
  dismiss,
}: {
  text: string;
  error?: boolean;
  undo?: () => void;
  dismiss: () => void;
}) {
  return (
    <div className="toast" role={error ? "alert" : undefined}>
      <p>{text}</p>
      {undo && (
        <button
          type="button"
          className="button button-small button-ghost"
          onClick={undo}
        >
          Undo
        </button>
      )}
      <button
        type="button"
        className="icon-button"
        aria-label="Dismiss"
        title="Dismiss"
        onClick={dismiss}
      >
        <X size={16} aria-hidden="true" />
      </button>
    </div>
  );
}

function Question({
  question,
  close,
}: {
  question: ObjectQuestion;
  close: () => void;
}) {
  if (question.kind === "blocked")
    return (
      <Modal title="Not moved to Trash yet" close={close}>
        <TrashConfirm
          target={question.target}
          name={question.name}
          refused={question.problem}
          onCancel={close}
          onRemoved={close}
        />
      </Modal>
    );
  return (
    <Modal title={`Delete “${question.name}”?`} close={close}>
      <p className="question-text">{question.consequence}</p>
      <div className="question-actions">
        <button type="button" className="button button-ghost" onClick={close}>
          Cancel
        </button>
        <button
          type="button"
          className="button button-danger-solid"
          // The one answer this dialog waits for, and Undo takes it back.
          data-answer
          onClick={() => {
            close();
            question.confirm();
          }}
        >
          Delete {question.noun}
        </button>
      </div>
    </Modal>
  );
}

/** A small modal that hands focus back to the row it was asked from. */
function Modal({
  title,
  close,
  children,
}: {
  title: string;
  close: () => void;
  children: ReactNode;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  // Read as it renders: what is inside may take focus before the effect.
  const [opener] = useState(() => document.activeElement);
  useEffect(() => {
    const element = dialog.current;
    element?.showModal();
    element?.querySelector<HTMLElement>("[data-answer]")?.focus();
    return () => {
      element?.close();
      if (opener instanceof HTMLElement && opener.isConnected) opener.focus();
    };
  }, [opener]);
  return (
    <dialog
      ref={dialog}
      className="dialog question"
      aria-labelledby={titleId}
      onCancel={(event) => {
        event.preventDefault();
        close();
      }}
    >
      <header className="dialog-head">
        <h2 className="dialog-title" id={titleId}>
          {title}
        </h2>
      </header>
      <div className="dialog-body">{children}</div>
    </dialog>
  );
}

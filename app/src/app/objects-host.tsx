/**
 * What an action on a thing says back: a toast with Undo, the question a
 * deletion asks, and a quiet line for screen readers. Drawn over everything,
 * so it shows whether or not the sidebar does. It also looks after focus:
 * an action or its Undo can take away the control it was asked from.
 */
import { X } from "lucide-react";
import {
  type ReactNode,
  type Ref,
  useEffect,
  useId,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";
import { useServices, useStore } from "./hooks";
import { closeModal, modalEscape } from "./modal";
import {
  type ObjectQuestion,
  type ObjectTarget,
  objectKey,
  type Undoable,
} from "./objects";
import { TrashConfirm } from "./trash-page";

/** How long a move's toast stands. The keyboard's Undo outlasts it. */
const BRIEF_MS = 8000;

export function ObjectsHost() {
  const { objects } = useServices();
  const question = useStore(objects.question);
  const notice = useStore(objects.notice);
  const undoable = useStore(objects.undos)
    .filter((u) => u.shown)
    .at(-1);
  const said = useStore(objects.said);
  useLanding(undoable?.id);
  return createPortal(
    <>
      <output className="visually-hidden">{said}</output>
      <div className="toasts" aria-live="polite">
        {notice && (
          <Toast
            text={notice.text}
            error={notice.error}
            dismiss={() => objects.notice.set(null)}
          />
        )}
        {undoable && <UndoToast key={undoable.id} undoable={undoable} />}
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

const isLost = (element: Element | null) =>
  !element || element === document.body || !element.isConnected;

function takesFocus(element: Element | null | undefined): boolean {
  if (!(element instanceof HTMLElement)) return false;
  element.focus();
  return document.activeElement === element;
}

/** What shows a thing in part of the window: its row, or its row's link. */
function rowIn(region: ParentNode, target: ObjectTarget): Element | null {
  const key = CSS.escape(objectKey(target));
  return (
    region.querySelector(`[data-row="${key}"]`) ??
    region.querySelector(`[data-object="${key}"] a`)
  );
}

/**
 * Keeps focus somewhere once an action is done: on the row of what it was
 * done to, in the sidebar or the pane the writer was last in, or else where
 * they last were. An action that left focus alone is left alone too.
 */
function useLanding(toast: string | undefined) {
  const { objects } = useServices();
  const landed = useStore(objects.landed);
  /** Where the writer last was, outside what this file draws. */
  const last = useRef<{ element: Element; region: Element | null } | null>(
    null,
  );
  useEffect(() => {
    const onFocus = ({ target }: FocusEvent) => {
      if (
        target instanceof Element &&
        !target.closest(".toasts, .menu, dialog")
      )
        last.current = {
          element: target,
          region: target.closest("#sidebar, [data-pane-id]"),
        };
    };
    document.addEventListener("focusin", onFocus);
    return () => document.removeEventListener("focusin", onFocus);
  }, []);
  const back = useRef((target: ObjectTarget | null) => {
    const pane = document.querySelector('.pane[data-focused="true"]');
    const was = last.current;
    const region = was?.region?.isConnected ? was.region : pane;
    if (target && region && takesFocus(rowIn(region, target))) return;
    if (was && !isLost(was.element) && takesFocus(was.element)) return;
    if (!takesFocus(region)) takesFocus(pane);
  });
  useEffect(() => {
    if (!landed) return;
    objects.landed.set(null);
    const active = document.activeElement;
    // From a key in a row, the row it is about may be another one.
    if (
      isLost(active) ||
      active?.closest(".toasts") ||
      (active?.closest("[data-row], [data-object]") && !active.closest("input"))
    )
      back.current(landed);
  }, [landed, objects]);
  // A toast that leaves by itself, or is dismissed, can leave with focus.
  // biome-ignore lint/correctness/useExhaustiveDependencies: when the toast changes
  useEffect(() => {
    const inToast = { current: false };
    const onFocus = ({ target }: FocusEvent) => {
      inToast.current =
        target instanceof Element && target.closest(".toasts") !== null;
    };
    onFocus({ target: document.activeElement } as unknown as FocusEvent);
    document.addEventListener("focusin", onFocus);
    return () => {
      document.removeEventListener("focusin", onFocus);
      if (inToast.current && isLost(document.activeElement)) back.current(null);
    };
  }, [toast]);
}

/** One line about what just happened, at most one thing to do, and a way out. */
function Toast({
  ref,
  text,
  error = false,
  dismiss,
  onHold,
  children,
}: {
  ref?: Ref<HTMLDivElement>;
  text: string;
  error?: boolean | undefined;
  dismiss: () => void;
  /** Told when the pointer or focus comes in, and when both have gone. */
  onHold?: (held: boolean) => void;
  children?: ReactNode;
}) {
  const by = useRef({ pointer: false, focus: false });
  const hold = (change: Partial<typeof by.current>) => {
    Object.assign(by.current, change);
    onHold?.(by.current.pointer || by.current.focus);
  };
  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: it only waits while someone is on it
    <div
      ref={ref}
      className="toast"
      role={error ? "alert" : undefined}
      tabIndex={-1}
      // A tap leaves no pointer behind to wait for.
      onPointerEnter={(event) =>
        hold({ pointer: event.pointerType !== "touch" })
      }
      onPointerLeave={() => hold({ pointer: false })}
      onFocus={() => hold({ focus: true })}
      onBlur={(event) =>
        hold({ focus: event.currentTarget.contains(event.relatedTarget) })
      }
    >
      <p>{text}</p>
      {children}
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

/**
 * The last change that can be undone. It takes focus when the change left
 * focus nowhere, as when the page that asked for it closed.
 */
function UndoToast({ undoable }: { undoable: Undoable }) {
  const { objects, workspace } = useServices();
  const { id, text, brief, undoing, problem, final, moved } = undoable;
  const toast = useRef<HTMLDivElement>(null);
  const [held, setHeld] = useState(false);
  const leaves = brief && !held && !undoing && problem === null;
  // biome-ignore lint/correctness/useExhaustiveDependencies: a further move starts the time again
  useEffect(() => {
    if (!leaves) return;
    const timer = setTimeout(() => objects.dismissUndo(id), BRIEF_MS);
    return () => clearTimeout(timer);
  }, [leaves, id, objects, moved]);
  useEffect(() => {
    if ((!brief || final) && isLost(document.activeElement))
      toast.current?.focus();
  }, [brief, final]);
  return (
    <Toast
      ref={toast}
      text={problem === null ? text : `Not undone. ${problem}`}
      error={problem !== null}
      dismiss={() => objects.dismissUndo(id)}
      onHold={setHeld}
    >
      {!workspace.readOnly && !final && (
        <button
          type="button"
          className="button button-small button-ghost"
          // Not disabled while it runs: that would drop keyboard focus.
          aria-disabled={undoing || undefined}
          onClick={() => {
            if (!undoing) void objects.undo(id);
          }}
        >
          {undoing ? "Undoing…" : problem === null ? "Undo" : "Try again"}
        </button>
      )}
    </Toast>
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
      <p className="confirm-text">{question.consequence}</p>
      <div className="confirm-actions">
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
      closeModal(element);
      if (opener instanceof HTMLElement && opener.isConnected) opener.focus();
    };
  }, [opener]);
  return (
    <dialog
      ref={dialog}
      className="dialog confirm"
      aria-labelledby={titleId}
      {...modalEscape(close)}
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

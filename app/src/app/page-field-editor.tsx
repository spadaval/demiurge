import { type RefObject, useEffect, useId, useRef } from "react";
import { useStore } from "./hooks";
import type { PageField } from "./page-field";

/** The same guarded, explicit-save field on World and collection sheets. */
export function PageFieldEditor({
  draft,
  label,
  value,
  readOnly,
  save,
  placeholder,
  title = false,
  allowEmptyTitle = false,
  rows = 3,
  choices,
  inputRef,
}: {
  draft: PageField;
  label: string;
  value: string;
  readOnly: boolean;
  save(): Promise<void>;
  placeholder?: string;
  title?: boolean;
  allowEmptyTitle?: boolean;
  rows?: number;
  choices?: readonly { value: string; label: string }[];
  inputRef?: RefObject<HTMLInputElement | null>;
}) {
  const state = useStore(draft.state);
  const id = useId();
  const form = useRef<HTMLFormElement>(null);
  useEffect(() => {
    if (state.dirty || state.problem) {
      const details = form.current?.closest("details");
      if (details) details.open = true;
    }
  }, [state.dirty, state.problem]);
  const text = state.text ?? value;
  const focus = () =>
    form.current
      ?.querySelector<HTMLElement>("input, textarea, select")
      ?.focus();
  const input = {
    id,
    value: text,
    placeholder,
    "aria-describedby": state.problem ? `${id}-problem` : undefined,
    onChange: (
      event: React.ChangeEvent<
        HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement
      >,
    ) => draft.type(event.target.value),
  };
  return (
    <form
      ref={form}
      className={`home-field${title ? " home-name" : ""}`}
      onSubmit={(event) => {
        event.preventDefault();
        focus();
        void save();
      }}
    >
      <label className={title ? "visually-hidden" : undefined} htmlFor={id}>
        {label}
      </label>
      {title ? (
        <h1 className="home-title">
          <input
            {...input}
            ref={inputRef}
            readOnly={readOnly}
            aria-label={label}
          />
        </h1>
      ) : choices ? (
        <select {...input} disabled={readOnly}>
          {choices.map((c) => (
            <option key={c.value} value={c.value}>
              {c.label}
            </option>
          ))}
        </select>
      ) : (
        <textarea {...input} readOnly={readOnly} rows={rows} />
      )}
      {(state.dirty || state.saving) && !readOnly && (
        <div className="home-field-actions">
          <button
            type="submit"
            className="button"
            disabled={
              state.saving || (title && !allowEmptyTitle && !text.trim())
            }
          >
            {state.saving ? "Saving…" : `Save ${label.toLowerCase()}`}
          </button>
          <button
            type="button"
            className="button"
            disabled={state.saving}
            onClick={() => {
              focus();
              draft.discard();
            }}
          >
            Discard {label.toLowerCase()}
          </button>
        </div>
      )}
      {state.problem && (
        <p id={`${id}-problem`} className="save-problem" role="alert">
          Not saved. {state.problem} Your input is kept here; save again or
          discard it.
        </p>
      )}
    </form>
  );
}

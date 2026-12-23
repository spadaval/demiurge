import {
  type KeyboardEvent,
  type RefObject,
  useEffect,
  useId,
  useRef,
} from "react";
import { useStore } from "./hooks";
import { isMac } from "./menu";
import type { PageField } from "./page-field";

/**
 * A guarded, explicitly saved field that reads as part of its page. A title
 * and a passage (a summary, a synopsis) are plain text until used, with the
 * placeholder as their prompt; `property` is a row of a `.properties` grid,
 * its name beside its value. Save and Discard appear with the first edit.
 */
export function PageFieldEditor({
  draft,
  label,
  value,
  readOnly,
  save,
  placeholder,
  title = false,
  display = false,
  property = false,
  allowEmptyTitle = false,
  oneLine = title,
  suggestions,
  numeric = false,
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
  /** A title at the size of a front page. */
  display?: boolean;
  property?: boolean;
  allowEmptyTitle?: boolean;
  /** Wraps, but holds no line breaks: Enter saves. */
  oneLine?: boolean;
  /** Offered while typing; any other text is as good. */
  suggestions?: readonly string[];
  numeric?: boolean;
  choices?: readonly { value: string; label: string }[];
  inputRef?: RefObject<HTMLTextAreaElement | null>;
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
    "aria-describedby": state.problem ? `${id}-problem` : undefined,
    onChange: (
      event: React.ChangeEvent<
        HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement
      >,
    ) =>
      draft.type(
        oneLine
          ? event.target.value.replace(/\s*\n\s*/g, " ")
          : event.target.value,
      ),
  };
  const written = {
    ...input,
    // A reader has nothing to be prompted for.
    placeholder: readOnly ? undefined : placeholder,
    readOnly,
    "aria-label": title ? label : undefined,
  };
  const onKeyDown = (event: KeyboardEvent) => {
    if (
      event.key !== "Enter" ||
      event.nativeEvent.isComposing ||
      !(oneLine || event.metaKey || event.ctrlKey)
    )
      return;
    event.preventDefault();
    form.current?.requestSubmit();
  };
  const area = (
    <textarea
      {...written}
      ref={inputRef}
      className="bare-field"
      rows={1}
      onKeyDown={onKeyDown}
    />
  );
  const name = label.toLowerCase();
  return (
    <form
      ref={form}
      className="page-field"
      data-kind={title ? "title" : property ? "property" : "passage"}
      data-blank={(readOnly && !text && !title) || undefined}
      onSubmit={(event) => {
        event.preventDefault();
        focus();
        void save();
      }}
    >
      <label className={property ? undefined : "visually-hidden"} htmlFor={id}>
        {label}
      </label>
      <div className="page-field-value">
        {title ? (
          <h1 className={display ? "page-title home-title" : "page-title"}>
            {area}
          </h1>
        ) : choices ? (
          <select {...input} disabled={readOnly}>
            {choices.map((c) => (
              <option key={c.value} value={c.value}>
                {c.label}
              </option>
            ))}
          </select>
        ) : suggestions || numeric ? (
          <>
            <input
              {...written}
              className="bare-field"
              autoComplete="off"
              inputMode={numeric ? "numeric" : undefined}
              list={suggestions ? `${id}-list` : undefined}
            />
            {suggestions && (
              <datalist id={`${id}-list`}>
                {suggestions.map((s) => (
                  <option key={s} value={s} />
                ))}
              </datalist>
            )}
          </>
        ) : (
          area
        )}
        {(state.dirty || state.saving) && !readOnly && (
          <div className="page-field-actions">
            <button
              type="submit"
              className="button button-small"
              title={isMac ? "⌘↵" : "Ctrl+Enter"}
              disabled={
                state.saving || (title && !allowEmptyTitle && !text.trim())
              }
            >
              {state.saving ? (
                "Saving…"
              ) : (
                <span>
                  Save<span className="visually-hidden"> {name}</span>
                </span>
              )}
            </button>
            <button
              type="button"
              className="button button-ghost button-small"
              disabled={state.saving}
              onClick={() => {
                focus();
                draft.discard();
              }}
            >
              <span>
                Discard<span className="visually-hidden"> {name}</span>
              </span>
            </button>
          </div>
        )}
        {state.problem && (
          <p id={`${id}-problem`} className="save-problem" role="alert">
            Not saved. {state.problem} Your text is still here.
          </p>
        )}
      </div>
    </form>
  );
}

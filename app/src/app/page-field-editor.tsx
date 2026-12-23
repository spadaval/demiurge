import {
  type KeyboardEvent,
  type RefObject,
  useEffect,
  useId,
  useRef,
  useState,
} from "react";
import { useStore } from "./hooks";
import { isMac } from "./menu";
import type { PageField } from "./page-field";
import { useTitleKeys } from "./title-keys";

/**
 * A guarded, explicitly saved field that reads as part of its page. A title
 * and a passage (a summary, a synopsis) are plain text until used, with the
 * placeholder as their prompt; `property` is a row of a `.properties` grid,
 * its name beside its value. Save and Discard appear with the first edit. A
 * title is saved as every name is (title-keys.ts), so it has them only while
 * it can't be.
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
  const keys = useTitleKeys({
    text: state.text,
    stored: value,
    saving: () => state.saving,
    type: draft.type,
    discard: draft.discard,
    save: () => void save(),
  });
  const [focused, setFocused] = useState(false);
  const onKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    if (title) return keys.onKeyDown(event);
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
      {...(title && !readOnly
        ? {
            onChange: (event: React.ChangeEvent<HTMLTextAreaElement>) =>
              draft.type(event.target.value.replace(/\s*\n\s*/g, " ")),
            onFocus: () => {
              setFocused(true);
              keys.onFocus();
            },
            onBlur: () => {
              setFocused(false);
              keys.onBlur();
            },
          }
        : {})}
      aria-invalid={state.problem !== null || undefined}
    />
  );
  const name = label.toLowerCase();
  const settles = title
    ? state.problem !== null || (state.dirty && !state.saving && !focused)
    : state.dirty || state.saving;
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
        {settles && !readOnly && (
          // biome-ignore lint/a11y/noStaticElementInteractions: a press here keeps focus in the field, which would save on its way out
          <div
            className="page-field-actions"
            onMouseDown={(event) => event.preventDefault()}
          >
            <button
              type="submit"
              className="button button-small"
              title={isMac ? "⌘↵" : "Ctrl+Enter"}
              disabled={state.saving || (title && !text.trim())}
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
            {title ? "Not renamed." : "Not saved."} {state.problem}
            {title ? "" : " Your text is still here."}
          </p>
        )}
      </div>
    </form>
  );
}

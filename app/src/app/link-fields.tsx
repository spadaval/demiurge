/**
 * What a record is linked with, where it is changed: a field with its links by
 * name, the `×` that takes one out, and the form its `+` opens. The event
 * editor and the Etudes page are built from these.
 */
import { X } from "lucide-react";
import { type ReactNode, useState } from "react";
import { formatRef } from "~/story/refs";
import type { Ref } from "~/story/story";
import { useBibleEdits } from "./bible-edit";
import type { Choices } from "./event-model";
import { focusOnOpen } from "./focus-keeper";
import { type OpenForm, useFormDraft } from "./form-drafts";
import { RecordRef } from "./inspector-parts";
import { AddButton } from "./tool-panel";
import "./link-fields.css";

/** One field: its name, what it holds, and the form that adds to it. */
export function Field({
  label,
  add,
  form,
  children,
}: {
  label: string;
  /** The `+` that adds to it. */
  add?: { readonly label: string; readonly run: () => void } | undefined;
  form?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="record-field">
      <dt>{label}</dt>
      <dd>
        <div className="link-field">
          <div>{children}</div>
          {add && <AddButton add={add} />}
        </div>
      </dd>
      {form && <dd className="link-form">{form}</dd>}
    </div>
  );
}

/** What takes a link out: what the `×` says, and what it does. */
interface Removal {
  readonly label: string;
  readonly run: () => void;
}

/** Links by name, each with the `×` that takes it out. */
export function Links({
  refs,
  remove,
}: {
  refs: readonly Ref[];
  remove: (ref: Ref) => Removal;
}) {
  return (
    <LinkList
      links={refs.map((ref) => ({
        key: formatRef(ref),
        name: <RecordRef subject={ref} />,
        remove: remove(ref),
      }))}
    />
  );
}

/** The same, for links to what has no page of its own. */
export function LinkList({
  links,
}: {
  links: readonly {
    readonly key: string;
    readonly name: ReactNode;
    readonly remove: Removal;
  }[];
}) {
  const { writable } = useBibleEdits();
  return (
    <ul className="link-list">
      {links.map(({ key, name, remove }) => (
        <li key={key}>
          <span>{name}</span>
          {writable && (
            <button
              type="button"
              className="icon-button"
              aria-label={remove.label}
              title="Remove"
              onClick={remove.run}
            >
              <X size={16} aria-hidden="true" />
            </button>
          )}
        </li>
      ))}
    </ul>
  );
}

interface Picked {
  readonly choice: string;
  readonly text: string;
}

/**
 * One thing to add: chosen from a list, with words of its own where it has
 * any. What must be there comes first.
 */
export function PickForm({
  form,
  name,
  pick,
  text,
  add,
}: {
  form: OpenForm;
  /** What it does, read out, and what Home calls it while unfinished. */
  name: string;
  pick: {
    readonly label: string;
    readonly groups: readonly Choices[];
    /** What choosing nobody is called, where that is a choice. */
    readonly optional?: string;
  };
  text?: {
    readonly label: string;
    readonly placeholder: string;
    readonly needed?: boolean;
  };
  /** Resolves true once it is saved. */
  add: (picked: Picked) => Promise<boolean>;
}) {
  const [draft, setDraft] = useFormDraft<Picked>(
    form,
    { choice: "", text: "" },
    {
      name,
      text: ({ text }) => text,
      dirty: ({ choice, text }) => choice !== "" || text !== "",
    },
  );
  const [saving, setSaving] = useState(false);
  const { groups } = pick;
  // What was chosen can have gone, or been added elsewhere, since.
  const choice = groups.some(({ choices }) =>
    choices.some(({ value }) => value === draft.choice),
  )
    ? draft.choice
    : "";
  const written = draft.text.trim();
  const ready =
    (choice !== "" || pick.optional !== undefined) &&
    (written !== "" || !text?.needed);
  const words = text && (
    <label className="field pick-text">
      {text.label}
      <textarea
        rows={1}
        placeholder={text.placeholder}
        value={draft.text}
        ref={text.needed ? focusOnOpen : null}
        readOnly={saving}
        onChange={(e) => setDraft({ ...draft, text: e.target.value })}
        onKeyDown={(e) => {
          if (e.key !== "Enter" || e.shiftKey || e.nativeEvent.isComposing)
            return;
          e.preventDefault();
          e.currentTarget.form?.requestSubmit();
        }}
      />
    </label>
  );
  const options = (list: Choices["choices"]) =>
    list.map(({ value, name }) => (
      <option key={value} value={value}>
        {name}
      </option>
    ));
  return (
    <form
      className="pick-form"
      aria-label={name}
      onSubmit={(e) => {
        e.preventDefault();
        if (!ready || saving) return;
        setSaving(true);
        void add({ choice, text: written }).then((saved) => {
          setSaving(false);
          if (saved) form.close();
        });
      }}
      onKeyDown={(e) => {
        if (e.key !== "Escape" || e.nativeEvent.isComposing) return;
        e.preventDefault();
        e.stopPropagation();
        form.close();
      }}
    >
      {text?.needed && words}
      <label className="field">
        {pick.label}
        <select
          value={choice}
          ref={text?.needed ? null : focusOnOpen}
          onChange={(e) => setDraft({ ...draft, choice: e.target.value })}
        >
          <option value="">{pick.optional ?? "Choose one"}</option>
          {groups.length > 1
            ? groups.map(({ title, choices }) => (
                <optgroup key={title} label={title}>
                  {options(choices)}
                </optgroup>
              ))
            : groups.flatMap(({ choices }) => options(choices))}
        </select>
      </label>
      {!text?.needed && words}
      <div className="actions">
        <button type="submit" className="button" disabled={!ready || saving}>
          Add
        </button>
        <button
          type="button"
          className="button button-ghost"
          onClick={form.close}
        >
          Cancel
        </button>
      </div>
    </form>
  );
}

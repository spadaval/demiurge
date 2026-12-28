/**
 * A rule's code: plain text in the code face. It saves as every long field on
 * a record's page does, as the writer leaves it (`RecordText`), with what code
 * needs: Enter makes a line, Tab indents, and Escape leaves the field with
 * its words kept, because there is no undoing a page of code thrown away.
 */
import {
  type KeyboardEvent,
  type Ref as ReactRef,
  useEffect,
  useImperativeHandle,
  useRef,
} from "react";
import { useServices, useStore } from "./hooks";
import { useKeptField } from "./inspector-edits";
import { RULE_FIELDS, ruleRef } from "./rule-edits";

const INDENT = "  ";

/** Types into the field, so the browser's own Ctrl+Z takes it back. */
function type(field: HTMLTextAreaElement, text: string) {
  const typed =
    typeof document.execCommand === "function" &&
    (text === ""
      ? document.execCommand("delete")
      : document.execCommand("insertText", false, text));
  if (typed) return;
  field.setRangeText(text, field.selectionStart, field.selectionEnd, "end");
  field.dispatchEvent(new Event("input", { bubbles: true }));
}

/** Indents or outdents the lines the selection touches. */
function indent(field: HTMLTextAreaElement, out: boolean): boolean {
  const { value, selectionStart: from, selectionEnd: to } = field;
  if (!out && from === to) {
    type(field, INDENT);
    return true;
  }
  const start = value.lastIndexOf("\n", from - 1) + 1;
  // A selection that ends at a line's start doesn't hold that line.
  const last = to > from && value[to - 1] === "\n" ? to - 1 : to;
  const next = value.indexOf("\n", last);
  const end = next === -1 ? value.length : next;
  const lines = value.slice(start, end);
  const moved = out
    ? lines.replace(/^ {1,2}|^\t/gm, "")
    : lines.replace(/^(?=.)/gm, INDENT);
  if (moved === lines) return false;
  const first = moved.split("\n", 1)[0]?.length ?? 0;
  const before = lines.split("\n", 1)[0]?.length ?? 0;
  field.setSelectionRange(start, end);
  type(field, moved);
  if (from === to) {
    const at = Math.max(start, from + first - before);
    field.setSelectionRange(at, at);
  } else field.setSelectionRange(start, start + moved.length);
  return true;
}

export interface CodeField {
  /** Puts the caret on a line, from 1, and the line in sight. */
  readonly goTo: (line: number) => void;
}

export function RuleCode({
  id,
  value,
  ref,
  onRun,
  onLeave,
}: {
  id: string;
  value: string;
  ref: ReactRef<CodeField>;
  onRun: () => void;
  /** Where focus goes from Escape. */
  onLeave: () => void;
}) {
  const { records, ruleEdits, workspace } = useServices();
  const subject = ruleRef(id);
  const draft = records.of(subject, "code", RULE_FIELDS.code);
  const state = useStore(draft.state);
  const save = () => void ruleEdits.save(id, "code");
  useKeptField(subject, "code", save);
  const field = useRef<HTMLTextAreaElement>(null);
  const text = state.text ?? value;
  useImperativeHandle(ref, () => ({
    goTo(line) {
      const at = field.current;
      if (!at) return;
      const lines = at.value.split("\n");
      const start = lines
        .slice(0, line - 1)
        .reduce((n, each) => n + each.length + 1, 0);
      at.focus();
      at.setSelectionRange(start, start + (lines[line - 1]?.length ?? 0));
      // Lines wrap, so this is near it rather than on it.
      at.scrollTop =
        (at.scrollHeight * (line - 1)) / lines.length - at.clientHeight / 3;
    },
  }));
  const seen = useRef(() => {
    if (document.activeElement === field.current)
      field.current?.scrollIntoView({ block: "nearest" });
  }).current;
  /** A press selects where it began, so nothing moves until it is over. */
  const pressed = useRef(false);
  // A keyboard on the screen takes half the page as it opens.
  useEffect(() => {
    window.addEventListener("resize", seen);
    return () => window.removeEventListener("resize", seen);
  }, [seen]);
  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.nativeEvent.isComposing) return;
    const at = event.currentTarget;
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      onLeave();
    } else if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) {
      event.preventDefault();
      onRun();
    } else if (event.key === "Enter" && !event.shiftKey && !event.altKey) {
      event.preventDefault();
      const before = at.value.slice(0, at.selectionStart);
      const line = before.slice(before.lastIndexOf("\n") + 1);
      type(
        at,
        `\n${/^\s*/.exec(line)?.[0] ?? ""}${/[{([]\s*$/.test(line) ? INDENT : ""}`,
      );
    } else if (
      event.key === "Tab" &&
      !(event.ctrlKey || event.metaKey || event.altKey) &&
      // With nothing to take out, Shift+Tab leaves as anywhere else.
      indent(at, event.shiftKey)
    )
      event.preventDefault();
  };
  const problem = `rule-code-${id}`;
  return (
    <>
      <textarea
        ref={field}
        className="rule-code"
        aria-label={RULE_FIELDS.code}
        aria-describedby={state.problem ? problem : undefined}
        aria-invalid={state.problem ? true : undefined}
        readOnly={workspace.readOnly}
        spellCheck={false}
        autoCapitalize="off"
        autoComplete="off"
        autoCorrect="off"
        value={text}
        onChange={(event) => draft.type(event.target.value)}
        onPointerDown={() => {
          pressed.current = true;
        }}
        onFocus={() => {
          if (!pressed.current) seen();
        }}
        onClick={() => {
          pressed.current = false;
          seen();
        }}
        onBlur={() => {
          pressed.current = false;
          save();
        }}
        onKeyDown={workspace.readOnly ? undefined : onKeyDown}
      />
      {state.problem !== null && (
        <p id={problem} className="record-problem" role="alert">
          Not saved. {state.problem}{" "}
          <button type="button" className="text-action" onClick={save}>
            Try again
          </button>
        </p>
      )}
    </>
  );
}

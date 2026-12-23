/**
 * A name edited where it stands: Enter or leaving the field saves, Escape
 * puts it back. A refusal keeps the field open and says why.
 */
import { useEffect, useRef, useState } from "react";

export function InlineRename({
  name,
  label,
  onSave,
  onClose,
}: {
  name: string;
  /** What is being named, for a screen reader: "Name of Chapter IV". */
  label: string;
  /** Saves the trimmed name; resolves to a problem to show, or null. */
  onSave: (name: string) => Promise<string | null>;
  onClose: () => void;
}) {
  const [text, setText] = useState(name);
  const [problem, setProblem] = useState<string | null>(null);
  const field = useRef<HTMLInputElement>(null);
  // Enter saves and then the field goes, which blurs it: save only once.
  const settled = useRef(false);
  useEffect(() => {
    field.current?.focus();
    field.current?.select();
  }, []);
  const save = async () => {
    if (settled.current) return;
    settled.current = true;
    const next = text.trim();
    if (next === "" || next === name) return onClose();
    const refused = await onSave(next);
    if (refused === null) return onClose();
    settled.current = false;
    setProblem(refused);
    field.current?.focus();
  };
  return (
    <>
      <input
        ref={field}
        className="inline-rename"
        aria-label={label}
        aria-invalid={problem !== null}
        title={problem ?? undefined}
        value={text}
        onChange={(event) => {
          setText(event.target.value);
          setProblem(null);
        }}
        onBlur={() => void save()}
        onClick={(event) => event.stopPropagation()}
        onKeyDown={(event) => {
          event.stopPropagation();
          if (event.key === "Enter" && !event.nativeEvent.isComposing) {
            event.preventDefault();
            void save();
          }
          if (event.key === "Escape") {
            event.preventDefault();
            settled.current = true;
            onClose();
          }
        }}
      />
      {problem !== null && (
        <span className="visually-hidden" role="alert">
          {problem}
        </span>
      )}
    </>
  );
}

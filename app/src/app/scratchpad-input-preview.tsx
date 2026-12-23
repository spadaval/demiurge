import "./scratchpad-process.css";

/** Exactly what leaves the Scratchpad, before it does. */
export function ScratchpadInputPreview({ text }: { text: string }) {
  return (
    <div className="scratchpad-input-preview">
      <blockquote className="excerpt">{text}</blockquote>
      <p>
        The request is saved with this world. Once sent, it can’t be recalled.
      </p>
    </div>
  );
}

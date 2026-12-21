import "./scratchpad-process.css";

/** Shared disclosure preview for Process and explicit Scratchpad discussions. */
export function ScratchpadInputPreview({ text }: { text: string }) {
  return (
    <div className="scratchpad-input-preview">
      <p>Chosen text:</p>
      <blockquote className="excerpt">{text}</blockquote>
      <p>
        Saved requests travel with the world. Stop cannot recall requests
        already sent.
      </p>
    </div>
  );
}

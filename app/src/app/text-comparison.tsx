import { type ReactNode, useId, useMemo, useState } from "react";
import {
  type ComparedText,
  compareText,
  visibleWhitespace,
} from "./compare-text";
import "./text-comparison.css";

export function TextComparison({
  before,
  after,
  beforeLabel = "Before",
  afterLabel = "After",
  stale = false,
  brief = false,
  children,
}: {
  /** null means unavailable, never an inferred empty source. */
  before: string | null;
  after: string;
  beforeLabel?: string;
  afterLabel?: string;
  stale?: boolean;
  /** Several stand in one list: only the texts, and the marks in words. */
  brief?: boolean;
  /** What to do about it, right under the text. */
  children?: ReactNode;
}) {
  const id = useId();
  const [whitespace, setWhitespace] = useState(false);
  const comparison = useMemo(
    () => (before === null ? null : compareText(before, after)),
    [before, after],
  );
  function version(parts: ComparedText[], added: boolean) {
    if (parts.length === 0) return <em>Empty text</em>;
    return parts.map((part, index) => {
      const text = whitespace ? visibleWhitespace(part.text) : part.text;
      if (!part.changed)
        return <span key={`${index}:${part.text.slice(0, 16)}`}>{text}</span>;
      const Mark = added ? "ins" : "del";
      return <Mark key={`${index}:${part.text.slice(0, 16)}`}>{text}</Mark>;
    });
  }
  const descriptions = comparison?.fallback ? (
    <p>
      The entire Before version is removed and the entire After version is
      added.
    </p>
  ) : (
    <ul>
      {(["before", "after"] as const).flatMap((side) =>
        (comparison?.[side] ?? []).map(
          (part, index) =>
            part.changed && (
              <li key={`${side}:${index}:${part.text.slice(0, 16)}`}>
                <strong>{side === "before" ? "Removed: " : "Added: "}</strong>
                <span>
                  {whitespace ? visibleWhitespace(part.text) : part.text}
                </span>
              </li>
            ),
        ),
      )}
    </ul>
  );
  return (
    <section className="text-comparison" aria-labelledby={id}>
      <p id={id} className="visually-hidden">
        Removed text is struck through. Added text is double underlined.
      </p>
      {stale && (
        <p className="comparison-notice">
          Stale source. These are the captured versions; review again before
          using the change.
        </p>
      )}
      {before === null && (
        <p className="comparison-notice">
          Source unavailable. Changes cannot be compared.
        </p>
      )}
      {comparison?.fallback && (
        <p className="comparison-notice">
          {comparison.fallback === "size"
            ? "Detailed comparison omitted for a large change."
            : "This browser cannot compare individual words."}{" "}
          The complete before and after versions are marked as a replacement.
        </p>
      )}
      {before === after && (
        <p className="comparison-notice">No text changes.</p>
      )}
      <div className="comparison-versions">
        <div className="comparison-side">
          <p className="comparison-label">{beforeLabel}</p>
          <section className="comparison-text" aria-label={beforeLabel}>
            {before === null ? (
              <em>Unavailable</em>
            ) : (
              version(comparison?.before ?? [], false)
            )}
          </section>
        </div>
        <div className="comparison-side">
          <p className="comparison-label">{afterLabel}</p>
          <section className="comparison-text" aria-label={afterLabel}>
            {version(
              comparison?.after ??
                (after ? [{ text: after, changed: false }] : []),
              true,
            )}
          </section>
        </div>
      </div>
      {children}
      {!brief && (
        <label className="comparison-whitespace">
          <input
            type="checkbox"
            checked={whitespace}
            onChange={(e) => setWhitespace(e.target.checked)}
          />
          Show whitespace
        </label>
      )}
      {whitespace && (
        <p className="comparison-key">
          · = space; [TAB], [CR], [LF] and [U+…] name whitespace characters.
          Line breaks remain visible.
        </p>
      )}
      {comparison &&
        before !== after &&
        (brief ? (
          <div className="visually-hidden">{descriptions}</div>
        ) : (
          <details className="comparison-descriptions">
            <summary>Read additions and removals</summary>
            {descriptions}
          </details>
        ))}
    </section>
  );
}

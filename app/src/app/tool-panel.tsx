import { Plus } from "lucide-react";
import { type ReactNode, useId } from "react";

/** A document tool's name and, at its right, what else it can do. */
export function ToolTitle({
  children,
  actions,
}: {
  children: string;
  actions?: ReactNode;
}) {
  return (
    <header className="tool-title">
      <h2>{children}</h2>
      {actions}
    </header>
  );
}

/** What a titled part of a panel or a page is given, whatever it looks like. */
export interface PartFrame {
  readonly title: string;
  readonly count?: number;
  /** The `+` that adds to it. */
  readonly add?: PartAdd | undefined;
  readonly children?: ReactNode;
}

export interface PartAdd {
  readonly label: string;
  /** What the pointer is told, when that isn't the label. */
  readonly hint?: string;
  readonly disabled?: boolean;
  readonly run: () => void;
}

export function AddButton({ add }: { add: PartAdd }) {
  return (
    <button
      type="button"
      className="icon-button"
      aria-label={add.label}
      title={add.hint ?? add.label}
      disabled={add.disabled}
      // The words selected in the text stay the ones it works on.
      onMouseDown={(event) => event.preventDefault()}
      onClick={add.run}
    >
      <Plus size={16} aria-hidden="true" />
    </button>
  );
}

/** One titled part of a document tool. */
export function ToolSection({ title, count, add, children }: PartFrame) {
  return (
    <section className="tool-section" aria-label={title}>
      <div className="tool-head">
        <h3>{title}</h3>
        {count !== undefined && count > 0 && (
          <span className="count">{count}</span>
        )}
        {add && <AddButton add={add} />}
      </div>
      {children}
    </section>
  );
}

/** One thing the story holds about a page's subject, and the `+` that adds to
 * it. */
export function Part({ title, add, children }: PartFrame) {
  const id = useId();
  return (
    <section className="dossier-part" aria-labelledby={id}>
      <h2 id={id} className="section-title">
        {title}
        {add && <AddButton add={add} />}
      </h2>
      {children}
    </section>
  );
}

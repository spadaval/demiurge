/**
 * The ledger rows the Discussions pages list topics in. The World's own pages
 * have rows of their own (`./inspector-parts.tsx`).
 */
import { type ReactNode, useId } from "react";

export function LedgerGroup({
  label,
  count,
  children,
}: {
  label: string;
  count?: number;
  children: ReactNode;
}) {
  const id = useId();
  return (
    <section className="ledger-group" aria-labelledby={id}>
      <div className="ledger-label">
        <h2 id={id}>{label}</h2>
        {count !== undefined && <span className="count">{count}</span>}
      </div>
      <ol className="ledger-rows">{children}</ol>
    </section>
  );
}

export function LedgerRow({
  lead,
  lines,
  meta,
}: {
  lead: ReactNode;
  lines?: readonly ReactNode[];
  meta?: ReactNode;
}) {
  return (
    <li className="ledger-row">
      <div className="ledger-body">
        <p className="ledger-lead">{lead}</p>
        {lines
          ?.filter((line) => line !== null && line !== false)
          .map((line, i) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: lines are fixed per row
            <p key={i} className="ledger-line">
              {line}
            </p>
          ))}
      </div>
      {meta !== undefined && <span className="ledger-meta">{meta}</span>}
    </li>
  );
}

export function Empty({ children }: { children: ReactNode }) {
  return <p className="ledger-empty">{children}</p>;
}

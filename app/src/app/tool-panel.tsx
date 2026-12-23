import type { ReactNode } from "react";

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

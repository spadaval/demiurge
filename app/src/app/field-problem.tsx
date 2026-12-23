/** Why what a field holds wasn't saved, said right under it. */
export function FieldProblem({
  id,
  children,
}: {
  id: string;
  children: string;
}) {
  return (
    <p id={id} className="field-problem" role="alert">
      Not saved. {children}
    </p>
  );
}

/** What each field's problem is, by the field's name; none is no problem. */
export type FieldProblems = Readonly<Record<string, string | undefined>>;

/** Marks a field as refused and points it at its `FieldProblem`. */
export const refused = (id: string, problem: string | undefined) =>
  problem === undefined
    ? {}
    : ({ "aria-invalid": true, "aria-describedby": id } as const);

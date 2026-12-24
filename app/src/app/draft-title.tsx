/**
 * The name of a scene, a draft or an article, over its prose. What is typed,
 * a rename on its way and a refused one are kept in its `TitleDraft`, so the
 * field that mounts on coming back carries on with them.
 */
import type { ResultAsync } from "neverthrow";
import { type RefObject, useEffect, useId, useRef } from "react";
import type { DocumentEditor } from "~/editor/document-editor";
import type { CommandError } from "~/workspace/workspace";
import { describeCommandError } from "./environment";
import { useServices, useStore } from "./hooks";
import { toProse } from "./prose-focus";
import type { Renamed, TitleDraft } from "./title-drafts";
import { useTitleKeys } from "./title-keys";

export function DraftTitle({
  ref,
  draft,
  name,
  className,
  readOnly,
  rename,
  prose,
}: {
  ref: RefObject<HTMLTextAreaElement | null>;
  draft: TitleDraft;
  name: string;
  className: string;
  readOnly: boolean;
  rename: (title: string) => ResultAsync<Renamed, CommandError>;
  /** What Enter goes on to. */
  prose: () => DocumentEditor | undefined;
}) {
  const { bible } = useServices();
  const { text, problem } = useStore(draft.state);
  const problemId = useId();
  // Each read of the bible, even one showing the same name.
  const reading = useStore(bible.state);
  useEffect(() => draft.observe(reading), [draft, reading]);
  const keys = useTitleKeys({
    text,
    stored: name,
    saving: () => draft.saving,
    type: draft.type,
    discard: draft.discard,
    save: () => draft.commit(rename),
    next: () => {
      if (!readOnly && toProse(prose())) return true;
      ref.current?.blur();
      return false;
    },
  });
  // Back or a closed tab takes this field away before the browser blurs it.
  const leave = useRef(keys.onBlur);
  leave.current = keys.onBlur;
  useEffect(() => () => leave.current(), []);
  return (
    <>
      {/* One line to write, but a long name is shown whole. */}
      <textarea
        rows={1}
        ref={ref}
        className={className}
        aria-label="Title"
        aria-invalid={problem !== null || undefined}
        aria-describedby={problem === null ? undefined : problemId}
        value={text ?? name}
        readOnly={readOnly}
        onChange={(event) =>
          draft.type(event.target.value.replace(/\s*\n\s*/g, " "))
        }
        onFocus={keys.onFocus}
        onBlur={keys.onBlur}
        onKeyDown={keys.onKeyDown}
      />
      {problem !== null && (
        <p className="save-problem" id={problemId} role="alert">
          Not renamed. {describeCommandError(problem)}
        </p>
      )}
    </>
  );
}

import { BookMarked, ClipboardCheck, ListTree, PenLine } from "lucide-react";
import { useCallback, useEffect, useId, useState } from "react";
import type { DocumentSession } from "~/workspace/document-session";
import { Bookkeeping } from "./bookkeeping";
import { HistoryLinks } from "./history-links";
import { useServices, useStore } from "./hooks";
import { Passages } from "./passages";
import { Sources } from "./sources";
import { WritingTools } from "./writing-tools";

const tools = [
  "Outline & versions",
  "Write & revise",
  "Links & citations",
  "Bookkeeping",
] as const;

export function DocumentTools({
  session,
  readOnly = false,
}: {
  session: DocumentSession | null;
  /** The document can't be written now, so only its history is offered. */
  readOnly?: boolean;
}) {
  const id = useId();
  const { documentWork } = useServices();
  const panels = useStore(documentWork.panels);
  const pending = useStore(documentWork.all);
  const requested = useStore(documentWork.requested);
  const active = session ? (panels.get(session.documentId) ?? null) : null;
  const setActive = useCallback(
    (value: number | null) => {
      if (session)
        documentWork.panels.set(
          new Map(documentWork.panels.get()).set(session.documentId, value),
        );
    },
    [documentWork, session],
  );
  useEffect(() => {
    if (session && requested?.documentId === session.documentId) {
      const tool = requested.tool === "writing" ? 1 : 3;
      setActive(tool);
      documentWork.requested.set(null);
    }
  }, [session, requested, setActive, documentWork]);
  const [visited, setVisited] = useState<number[]>([]);
  if (readOnly || session?.readOnly)
    return session ? (
      <div className="document-tools">
        <div className="document-toolbar">
          <HistoryLinks session={session} />
        </div>
      </div>
    ) : null;
  return (
    <div className="document-tools">
      <div className="document-toolbar">
        {tools.map((title, i) => {
          const Icon =
            [ListTree, PenLine, BookMarked, ClipboardCheck][i] ?? ListTree;
          return (
            <button
              type="button"
              key={title}
              disabled={session === null}
              aria-expanded={active === i}
              aria-controls={session ? id + i : undefined}
              onClick={() => {
                setActive(i === active ? null : i);
                if (!visited.includes(i)) setVisited([...visited, i]);
              }}
            >
              <Icon size={15} aria-hidden="true" />
              {title}
              {pending.some(
                (p) =>
                  p.documentId === session?.documentId &&
                  p.tool ===
                    (i === 1 ? "writing" : i === 3 ? "bookkeeping" : ""),
              ) && <span> · Pending</span>}
            </button>
          );
        })}
        {session && <HistoryLinks session={session} />}
      </div>
      {session &&
        [
          <Passages key="outline" session={session} />,
          <WritingTools key="write" session={session} active={active === 1} />,
          <Sources key="links" session={session} />,
          <Review key="review" session={session} />,
        ].map((tool, i) => (
          <div key={tool.key} id={id + i} hidden={active !== i}>
            {session && (visited.includes(i) || active === i) && tool}
          </div>
        ))}
    </div>
  );
}

function Review({ session }: { session: DocumentSession }) {
  const { models } = useServices();
  const profile = useStore(models.agent);
  return (
    <Bookkeeping
      session={session}
      profile={profile}
      {...(models.fetch ? { fetch: models.fetch } : {})}
    />
  );
}

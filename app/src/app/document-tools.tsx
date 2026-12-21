import { BookMarked, ClipboardCheck, ListTree, PenLine } from "lucide-react";
import { useId, useState } from "react";
import type { DocumentSession } from "~/workspace/document-session";
import { Bookkeeping } from "./bookkeeping";
import { useServices, useStore } from "./hooks";
import { Passages } from "./passages";
import { getPassagesController } from "./passages-controller";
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
}: {
  session: DocumentSession | null;
}) {
  const id = useId();
  const [active, setActive] = useState<number | null>(null);
  const [visited, setVisited] = useState<number[]>([]);
  if (session?.readOnly) return null;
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
            </button>
          );
        })}
      </div>
      {session &&
        [
          <Passages key="outline" session={session} />,
          <WritingTools key="write" session={session} />,
          <Sources key="links" session={session} />,
          <Review key="review" session={session} />,
        ].map((tool, i) => (
          <div key={tool.key} id={id + i} hidden={active !== i}>
            {session && visited.includes(i) && tool}
          </div>
        ))}
    </div>
  );
}

function Review({ session }: { session: DocumentSession }) {
  const { models } = useServices();
  const profile = useStore(models.agent);
  const { branches } = useStore(getPassagesController(session).state);
  return (
    <Bookkeeping
      session={session}
      profile={profile}
      {...(models.fetch ? { fetch: models.fetch } : {})}
      activeKey={branches.map((b) => b.activeVersionId).join("/")}
    />
  );
}

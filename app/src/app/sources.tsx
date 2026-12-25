/**
 * What a document is tied to: a scene's articles, the articles its text names,
 * and what it cites. An article shows these on its own page
 * (`./article-page.tsx`).
 */
import { Link } from "@tanstack/react-router";
import { Unlink } from "lucide-react";
import { type ReactNode, useMemo, useState } from "react";
import type { ArticleRef, StoryCommand } from "~/story/commands";
import { sceneOfDocument } from "~/story/scenes";
import type { Scene, Story } from "~/story/story";
import type { DocumentSession } from "~/workspace/document-session";
import { Citations, Problem, useEditorSnapshot } from "./citations";
import { describeRefusal } from "./environment";
import { useServices, useStore } from "./hooks";
import { MenuButton, type MenuItem, useMenu } from "./menu";
import {
  ARTICLE_LINK_LABELS,
  type ArticleLinkKind,
  availableLinkKinds,
  defaultLinkKind,
  detectProseSuggestions,
  linkArticleCommand,
  listWikiArticles,
  sceneArticleLinks,
  unlinkArticleCommands,
} from "./sources-model";
import { ToolSection, ToolTitle } from "./tool-panel";
import "./sources.css";

export function Sources({ session }: { session: DocumentSession }) {
  const { bible } = useServices();
  const bibleState = useStore(bible.state);
  const story = bibleState.kind === "ready" ? bibleState.story : null;
  const scene = useMemo(
    () => (story ? sceneOfDocument(story, session.documentId) : undefined),
    [story, session.documentId],
  );
  return (
    <section className="sources tool" aria-label="Links">
      <ToolTitle>Links</ToolTitle>
      {scene !== undefined && story !== null && (
        <WorldLinks session={session} story={story} scene={scene} />
      )}
      <Citations session={session} frame={ToolSection} />
    </section>
  );
}

/** The articles a document names and isn't linked to, but for `known`. */
export function useMentions(
  session: DocumentSession,
  story: Story,
  known: ReadonlySet<string>,
) {
  const { legacyAliases } = useServices();
  const { prose } = useEditorSnapshot(session);
  return useMemo(
    () =>
      detectProseSuggestions(
        story,
        session.documentId,
        prose,
        legacyAliases,
        known,
      ),
    [story, session.documentId, prose, legacyAliases, known],
  );
}

/** The articles a scene is linked to, and those its text only names. */
function WorldLinks({
  session,
  story,
  scene,
}: {
  session: DocumentSession;
  story: Story;
  scene: Scene;
}) {
  const { bible, legacyAliases, workspace } = useServices();
  const writable = !session.readOnly && !workspace.readOnly;
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const allArticles = useMemo(
    () => listWikiArticles(story, legacyAliases),
    [story, legacyAliases],
  );
  const linked = useMemo(() => sceneArticleLinks(story, scene), [story, scene]);
  const linkedKeys = useMemo(
    () => new Set(linked.map((link) => link.key)),
    [linked],
  );
  const mentions = useMentions(session, story, linkedKeys);

  const run = async (commands: readonly StoryCommand[]): Promise<boolean> => {
    setBusy(true);
    setProblem(null);
    try {
      for (const command of commands) {
        const result = await bible.edit(command);
        if (result.isErr()) {
          setProblem(`Could not save link. ${describeRefusal(result.error)}`);
          return false;
        }
        if (!result.value.ok) {
          setProblem(result.value.error.message);
          return false;
        }
      }
      return true;
    } finally {
      setBusy(false);
    }
  };

  const [adding, setAdding] = useState(false);
  const [pickedKey, setPickedKey] = useState("");
  const [pickedKind, setPickedKind] = useState<ArticleLinkKind>("actor");
  const chosen = allArticles.find((a) => a.key === pickedKey) ?? allArticles[0];
  const kinds = chosen ? availableLinkKinds(chosen.ref.kind) : [];
  const kind: ArticleLinkKind =
    chosen && !kinds.includes(pickedKind)
      ? defaultLinkKind(chosen.ref.kind)
      : pickedKind;
  const pick = (key: string) => {
    const next = allArticles.find((a) => a.key === key);
    setPickedKey(key);
    if (next) setPickedKind(defaultLinkKind(next.ref.kind));
  };
  const link = async (ref: ArticleRef, how: ArticleLinkKind) => {
    const command = linkArticleCommand(story, scene, ref, how);
    if (command !== null && (await run([command]))) setAdding(false);
  };

  const menu = useMenu();
  const row = (
    key: string,
    name: string,
    meta: ReactNode,
    unlink?: () => void,
    action?: ReactNode,
  ) => {
    /** What it offers, from its "⋯" or a right-click. */
    const items =
      unlink && writable
        ? (): MenuItem[] => [
            { label: "Unlink", icon: Unlink, disabled: busy, run: unlink },
          ]
        : null;
    return (
      <li
        key={key}
        className="tool-row"
        {...(items ? menu.context(name, items) : {})}
      >
        <span className="tool-row-main sources-row-main">
          <Link to="/world" search={{ at: key }}>
            {name}
          </Link>
          <small>{meta}</small>
        </span>
        {action}
        {items && <MenuButton label={`Actions for ${name}`} items={items} />}
      </li>
    );
  };

  return (
    <ToolSection
      title="World"
      count={linked.length}
      add={
        writable && allArticles.length > 0 && !adding
          ? {
              label: "Link an article",
              disabled: busy,
              run: () => {
                const first =
                  allArticles.find((a) => !linkedKeys.has(a.key)) ??
                  allArticles[0];
                if (first) pick(first.key);
                setAdding(true);
              },
            }
          : undefined
      }
    >
      {problem !== null && (
        <Problem text={problem} dismiss={() => setProblem(null)} />
      )}
      {adding && chosen && (
        <form
          className="tool-form"
          onSubmit={(event) => {
            event.preventDefault();
            void link(chosen.ref, kind);
          }}
        >
          <select
            aria-label="Article"
            value={chosen.key}
            onChange={(event) => pick(event.target.value)}
          >
            {allArticles.map((item) => (
              <option key={item.key} value={item.key}>
                {item.name} ({item.kindLabel})
              </option>
            ))}
          </select>
          <select
            aria-label="Link kind"
            value={kind}
            onChange={(event) =>
              setPickedKind(event.target.value as ArticleLinkKind)
            }
          >
            {kinds.map((how) => (
              <option key={how} value={how}>
                {ARTICLE_LINK_LABELS[how]}
              </option>
            ))}
          </select>
          <div className="actions">
            <button
              type="submit"
              className="button button-primary button-small"
              disabled={busy}
            >
              Link
            </button>
            <button
              type="button"
              className="button button-ghost button-small"
              onClick={() => setAdding(false)}
            >
              Cancel
            </button>
          </div>
        </form>
      )}
      {linked.length > 0 ? (
        <ul className="tool-list">
          {linked.map((item) =>
            row(
              item.key,
              item.name,
              <>
                {item.kindLabel} ·{" "}
                {item.kinds.map((k) => ARTICLE_LINK_LABELS[k]).join(", ")}
                {item.sceneCount > 1 && ` · ${item.sceneCount} scenes`}
              </>,
              () => void run(unlinkArticleCommands(story, scene, item.ref)),
            ),
          )}
        </ul>
      ) : (
        !adding && <p className="tool-empty">No links yet.</p>
      )}
      {mentions.length > 0 && (
        <section aria-label="Mentioned in the text">
          <h4 className="tool-subhead">Mentioned in the text</h4>
          <ul className="tool-list">
            {mentions.map((item) =>
              row(
                item.key,
                item.name,
                <>
                  {item.kindLabel}
                  {item.viaAlias ? ` · as “${item.matchedName}”` : ""}
                </>,
                undefined,
                writable && (
                  <button
                    type="button"
                    className="button button-ghost button-small"
                    disabled={busy}
                    aria-label={`Link ${item.name}`}
                    onClick={() =>
                      void link(item.ref, defaultLinkKind(item.ref.kind))
                    }
                  >
                    Link
                  </button>
                ),
              ),
            )}
          </ul>
        </section>
      )}
      {menu.node}
    </ToolSection>
  );
}

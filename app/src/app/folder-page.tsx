import { Link } from "@tanstack/react-router";
import { useEffect, useRef } from "react";
import type { WikiTreeFolder } from "~/story/wiki";
import { wikiTree } from "~/story/wiki";
import { paneOf } from "~/workspace/tabs";
import { useServices, useStore } from "./hooks";
import { PageFieldEditor } from "./page-field-editor";
import { ARTICLE_KINDS, flatFolders, suggestedKind } from "./wiki-tree";

function findFolder(
  nodes: WikiTreeFolder[],
  id: string,
): WikiTreeFolder | undefined {
  for (const node of nodes) {
    if (node.folder.id === id) return node;
    const child = findFolder(node.folders, id);
    if (child) return child;
  }
}

export function FolderPage({
  id,
  paneId,
}: {
  id: string;
  paneId: string | undefined;
}) {
  const { bible, folders, sidebar, workspace } = useServices();
  const state = useStore(bible.state);
  const problem = useStore(bible.error);
  const creating = useStore(folders.creation);
  const edits = [
    ["Folder name", useStore(folders.field(id, "name").state)],
    ["Description", useStore(folders.field(id, "description").state)],
    ["Default article kind", useStore(folders.field(id, "defaultKind").state)],
  ] as const;
  const focus = useStore(folders.titleFocus);
  const panes = useStore(workspace.tabs);
  const title = useRef<HTMLInputElement>(null);
  const story = state.kind === "ready" ? state.story : null;
  const tree = story ? wikiTree(story) : null;
  const node = tree ? findFolder(tree.folders, id) : undefined;
  useEffect(() => {
    const ownPane = paneId ?? paneOf(panes).id;
    if (
      node &&
      focus?.id === id &&
      focus.paneId === ownPane &&
      panes.activePaneId === ownPane &&
      title.current
    ) {
      title.current.focus();
      title.current.select();
      folders.titleFocus.set(null);
    }
  }, [node, focus, paneId, panes, folders, id]);
  if (!node || !story || !tree)
    return (
      <article className="collection-page" aria-label="Folder">
        <h1>
          {state.kind === "loading"
            ? "Reading folder…"
            : "This folder is unavailable."}
        </h1>
        {problem && (
          <p role="alert">
            {problem}{" "}
            <button
              type="button"
              className="button"
              onClick={() => void bible.refresh()}
            >
              Try again
            </button>
          </p>
        )}
        {folders.pending(id) && (
          <>
            <p>
              Copy any unfinished text you want to keep before discarding these
              edits.
            </p>
            {edits.map(
              ([label, edit]) =>
                edit.text !== null && (
                  <label key={label}>
                    {label}
                    <textarea readOnly value={edit.text} />
                  </label>
                ),
            )}
            <button
              disabled={edits.some(([, edit]) => edit.saving)}
              type="button"
              className="button"
              onClick={() => folders.discard(id)}
            >
              Discard folder edits
            </button>
          </>
        )}
        <Link className="button" to="/overview">
          Return to World home
        </Link>
      </article>
    );
  const { folder, folders: children, articles } = node;
  const path = flatFolders(tree.folders).find((f) => f.folder.id === id);
  const parentId = path?.ancestors.at(-1);
  const parent = story.folders.find((f) => f.id === parentId);
  const suggestion = suggestedKind(story, flatFolders(tree.folders), id);
  const field = (key: "name" | "description" | "defaultKind") => ({
    draft: folders.field(id, key),
    value: folder[key] ?? "",
    readOnly: workspace.readOnly,
    save: () => folders.save(id, key),
  });
  return (
    <article className="collection-page" aria-label="Wiki folder">
      <nav className="collection-breadcrumbs" aria-label="Folder path">
        <Link to="/overview">World home</Link>
        {path?.ancestors.map((ancestor) => (
          <Link key={ancestor} to="/folder" search={{ id: ancestor }}>
            {story.folders.find((f) => f.id === ancestor)?.name}
          </Link>
        ))}
      </nav>
      <p className="home-eyebrow">Wiki folder</p>
      <PageFieldEditor
        {...field("name")}
        title
        label="Folder name"
        inputRef={title}
      />
      <PageFieldEditor
        {...field("description")}
        label="Description"
        placeholder="What belongs in this folder?"
      />
      <PageFieldEditor
        {...field("defaultKind")}
        label="Default article kind"
        choices={[
          { value: "", label: "Inherit from parent or starter folder" },
          ...ARTICLE_KINDS.map((k) => ({ value: k.kind, label: k.label })),
        ]}
      />
      <p className="home-caption">
        New articles start as{" "}
        {ARTICLE_KINDS.find((k) => k.kind === suggestion)?.label.toLowerCase()}.
        Existing articles keep their type.
      </p>
      {!workspace.readOnly && (
        <div className="collection-actions">
          <button
            type="button"
            className="button"
            onClick={() => sidebar.requestNewArticle(id)}
          >
            New article
          </button>
          <button
            type="button"
            className="button"
            disabled={creating.pending}
            onClick={() => void folders.create(id, paneId)}
          >
            New folder
          </button>
          <button
            type="button"
            className="button"
            onClick={() => sidebar.requestFolderAction(id, "move")}
          >
            Move folder
          </button>
          <button
            type="button"
            className="button"
            onClick={() => sidebar.requestFolderAction(id, "delete")}
          >
            Delete folder
          </button>
        </div>
      )}
      <div className="collection-actions">
        <button
          type="button"
          className="button"
          onClick={() => sidebar.requestFolderAction(id, "reveal")}
        >
          Reveal in Wiki
        </button>
        {parent && (
          <Link className="button" to="/folder" search={{ id: parent.id }}>
            Up to {parent.name}
          </Link>
        )}
      </div>
      {creating.problem && (
        <p role="alert" className="save-problem">
          Folder not created. {creating.problem} Try New folder again.
        </p>
      )}
      {problem ? (
        <p role="alert" className="save-problem">
          {problem} Contents are unavailable until the world can be read.{" "}
          <button
            type="button"
            className="button"
            onClick={() => void bible.refresh()}
          >
            Try again
          </button>
        </p>
      ) : (
        <section aria-label="Folder contents">
          <h2>In this folder</h2>
          {children.length + articles.length === 0 ? (
            <p className="home-caption">
              This folder is empty. Add a child folder or an article to begin.
            </p>
          ) : (
            <ul className="collection-list">
              {children.map((child) => (
                <li key={`folder:${child.folder.id}`}>
                  <Link to="/folder" search={{ id: child.folder.id }}>
                    <span>{child.folder.name}</span>
                    <small>Folder</small>
                    {child.folder.description && (
                      <p>{child.folder.description}</p>
                    )}
                  </Link>
                </li>
              ))}
              {articles.map((article) => (
                <li key={`${article.kind}:${article.record.id}`}>
                  <Link
                    to="/world"
                    search={{ at: `${article.kind}:${article.record.id}` }}
                  >
                    <span>{article.record.name || "Untitled"}</span>
                    <small>
                      {article.kind === "object"
                        ? "Object"
                        : article.record.kind.replaceAll("_", " ")}
                    </small>
                    {article.record.summary && <p>{article.record.summary}</p>}
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}
    </article>
  );
}

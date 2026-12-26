import { Link } from "@tanstack/react-router";
import { Fragment, useEffect, useMemo, useRef } from "react";
import { articleSceneCounts } from "~/story/queries";
import { formatRef } from "~/story/refs";
import type { Story } from "~/story/story";
import { activeStory } from "~/story/trash";
import { type WikiArticle, type WikiTreeFolder, wikiTree } from "~/story/wiki";
import { ArticleCreationProblem } from "./article-create";
import { useServices, useStore } from "./hooks";
import { plural } from "./inspector-parts";
import { MenuButton, type MenuItem, SEPARATOR } from "./menu";
import { peopleTab, SharedMotivations } from "./motivations";
import { useNewItems, useObjectMenu } from "./object-menus";
import { AddRow, ObjectRow } from "./object-row";
import { PageFieldEditor } from "./page-field-editor";
import { StorySheet } from "./story-sheet";
import { folderTab, worldTab } from "./tab-routes";
import { KindIcon, thingIcons } from "./view-icons";
import { ARTICLE_KINDS, flatFolders, suggestedKind } from "./wiki-model";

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

/** How many names a folder's row gives of what is in it. */
const NAMED = 4;

/** What a folder is for, or else who and what is in it. */
function folderNote({ folder, folders, articles }: WikiTreeFolder): string {
  if (folder.description?.trim()) return folder.description;
  const names = [
    ...folders.map((each) => each.folder.name),
    ...articles.map((each) => each.record.name || "Untitled"),
  ];
  const more = names.length - NAMED;
  return more > 0
    ? `${names.slice(0, NAMED).join(", ")} and ${more} more`
    : names.join(", ");
}

/** What an article is about, or else what the person it is about wants. */
const articleNote = (story: Story, { kind, record }: WikiArticle): string =>
  record.summary?.trim() ||
  (kind === "actor"
    ? story.drives
        .filter((d) => d.actorId === record.id)
        .map((d) => d.want)
        .join(" · ")
    : "");

export function FolderPage({ id }: { id: string }) {
  const { bible, folders, workspace } = useServices();
  const state = useStore(bible.state);
  const problem = useStore(bible.error);
  const creating = useStore(folders.creation);
  const edits = [
    ["Folder name", useStore(folders.field(id, "name").state)],
    ["Description", useStore(folders.field(id, "description").state)],
    ["Default article kind", useStore(folders.field(id, "defaultKind").state)],
  ] as const;
  const menuOf = useObjectMenu();
  const newItems = useNewItems();
  const focus = useStore(folders.titleFocus);
  const title = useRef<HTMLTextAreaElement>(null);
  const story = state.kind === "ready" ? state.story : null;
  const tree = story ? wikiTree(story) : null;
  // The page renders on every key typed in its name or description, and the
  // story is the same one until something is saved.
  const active = useMemo(() => story && activeStory(story), [story]);
  const sceneCounts = useMemo(
    () => active && articleSceneCounts(active),
    [active],
  );
  const node = tree ? findFolder(tree.folders, id) : undefined;
  useEffect(() => {
    if (node && focus === id && title.current) {
      title.current.focus();
      title.current.select();
      folders.titleFocus.set(null);
    }
  }, [node, focus, folders, id]);
  const kindEdit = edits[2][1];
  const retry = problem && (
    <p role="alert" className="save-problem">
      {problem} The contents can’t be shown until the world is read.{" "}
      <button
        type="button"
        className="text-action"
        onClick={() => void bible.refresh()}
      >
        Try again
      </button>
    </p>
  );
  if (!node || !story || !tree || !active || !sceneCounts)
    return (
      <article
        className="page-sheet collection-page"
        aria-label="Folder"
        aria-busy={state.kind === "loading"}
      >
        <header className="page-head">
          <h1 className="page-title">
            {state.kind === "loading" ? "" : "This folder is unavailable."}
          </h1>
        </header>
        {retry}
        {folders.pending(id) && (
          <div className="page-kept">
            <p>Copy any unfinished text you want to keep, then discard it.</p>
            {edits.map(
              ([label, edit]) =>
                edit.text !== null && (
                  <label key={label} className="field">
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
          </div>
        )}
        {state.kind !== "loading" && (
          <Link className="ref" to="/overview">
            World home
          </Link>
        )}
      </article>
    );
  const { folder, folders: children, articles } = node;
  const flat = flatFolders(tree.folders);
  const path = flat.find((f) => f.folder.id === id);
  const suggestion = suggestedKind(story, flat, id);
  const field = (key: "name" | "description" | "defaultKind") => ({
    draft: folders.field(id, key),
    value: folder[key] ?? "",
    readOnly: workspace.readOnly,
    save: () => folders.save(id, key),
  });
  const setKind = (kind: string) => {
    folders.field(id, "defaultKind").type(kind);
    void folders.save(id, "defaultKind");
  };
  const total = children.length + articles.length;
  const actions = () =>
    menuOf(
      { kind: "folder", id },
      { at: "page", more: workspace.readOnly ? [] : [kindMenu] },
    );
  const kindMenu: MenuItem = {
    kind: "more",
    label: "Default article kind",
    icon: thingIcons.article,
    items: [
      {
        label: "Chosen by the folder above",
        checked: folder.defaultKind === undefined,
        run: () => setKind(""),
      },
      SEPARATOR,
      ...ARTICLE_KINDS.map(({ kind, label }) => ({
        label,
        checked: folder.defaultKind === kind,
        run: () => setKind(kind),
      })),
    ],
  };
  return (
    <article
      className="page-sheet page-sheet-wide collection-page"
      aria-label="Wiki folder"
    >
      <header className="page-head">
        <PageFieldEditor
          {...field("name")}
          title
          label="Folder name"
          inputRef={title}
        />
        {actions().length > 0 && (
          <MenuButton label={`Actions for ${folder.name}`} items={actions} />
        )}
        <div className="page-meta">
          {path && path.ancestors.length > 0 && (
            <nav aria-label="Folder path">
              {path.ancestors.map((ancestor) => (
                <Fragment key={ancestor}>
                  <Link to="/folder" search={{ id: ancestor }}>
                    {story.folders.find((f) => f.id === ancestor)?.name}
                  </Link>
                  {" / "}
                </Fragment>
              ))}
            </nav>
          )}
          <span>
            {[
              children.length > 0 &&
                `${children.length} ${children.length === 1 ? "folder" : "folders"}`,
              `${articles.length} ${articles.length === 1 ? "article" : "articles"}`,
            ]
              .filter(Boolean)
              .join(" · ")}
          </span>
        </div>
      </header>
      <PageFieldEditor
        {...field("description")}
        label="Description"
        placeholder="What belongs in this folder?"
      />
      {/* Chosen from the menu, and here only while it isn't saved. */}
      {(kindEdit.dirty || kindEdit.saving || kindEdit.problem) && (
        <div className="properties">
          <PageFieldEditor
            {...field("defaultKind")}
            property
            label="Default article kind"
            choices={[
              { value: "", label: "Chosen by the folder above" },
              ...ARTICLE_KINDS.map((k) => ({ value: k.kind, label: k.label })),
            ]}
          />
        </div>
      )}
      <ArticleCreationProblem />
      {creating.problem && (
        <p role="alert" className="save-problem">
          Folder not created. {creating.problem}{" "}
          <button
            type="button"
            className="text-action"
            onClick={() => void folders.create(id)}
          >
            Try again
          </button>
        </p>
      )}
      {retry || (
        <section aria-label="Folder contents">
          <h2 className="section-title">Contents</h2>
          {total === 0 ? (
            <p className="empty">Nothing is filed here yet.</p>
          ) : (
            <ul className="rows contents folder-index">
              {children.map((child) => {
                const inside = child.folders.length + child.articles.length;
                return (
                  <li key={`folder:${child.folder.id}`}>
                    <ObjectRow
                      tab={folderTab(child.folder.id)}
                      target={{ kind: "folder", id: child.folder.id }}
                      lead={<thingIcons.folder size={16} aria-hidden="true" />}
                      name={child.folder.name}
                      note={folderNote(child)}
                      detail={`${inside} ${inside === 1 ? "item" : "items"}`}
                    />
                  </li>
                );
              })}
              {articles.map((article) => {
                const kind =
                  article.kind === "object" ? "object" : article.record.kind;
                const ref = { kind: article.kind, id: article.record.id };
                const scenes = sceneCounts.get(formatRef(ref)) ?? 0;
                return (
                  <li key={`${article.kind}:${article.record.id}`}>
                    <ObjectRow
                      tab={worldTab(`${ref.kind}:${ref.id}`)}
                      target={{ kind: "article", ref }}
                      lead={<KindIcon kind={kind} />}
                      name={article.record.name || "Untitled"}
                      note={articleNote(active, article)}
                      detail={
                        <>
                          {/* A folder of people needn't say "Person" on every
                              row. */}
                          {kind !== suggestion && (
                            <span>
                              {
                                ARTICLE_KINDS.find((k) => k.kind === kind)
                                  ?.label
                              }
                            </span>
                          )}
                          {scenes > 0 && <span>{plural(scenes, "scene")}</span>}
                        </>
                      }
                    />
                  </li>
                );
              })}
            </ul>
          )}
          {!workspace.readOnly && (
            <AddRow
              place={folder.name}
              text="New article or folder"
              items={() => newItems({ kind: "folder", id })}
            />
          )}
        </section>
      )}
      {!retry && peopleTab(story) === folderTab(id) && (
        <StorySheet story={active} sheet={folderTab(id)}>
          <SharedMotivations />
        </StorySheet>
      )}
    </article>
  );
}

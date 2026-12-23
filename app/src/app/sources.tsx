import { Link } from "@tanstack/react-router";
import { Columns2, Pencil, Plus, Trash2, Unlink, X } from "lucide-react";
import {
  type MouseEvent as ReactMouseEvent,
  type ReactNode,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { textBlocks } from "~/editor/layer-plugin";
import type { ArticleRef, StoryCommand } from "~/story/commands";
import type { SceneBacklinkKind } from "~/story/queries";
import { formatRef } from "~/story/refs";
import { numberedScene, storyNumbers } from "~/story/scene-numbers";
import { sceneOfDocument } from "~/story/scenes";
import { articleOfDocument } from "~/story/store";
import type { Story } from "~/story/story";
import {
  type PassageAnchor,
  passageSpans,
  type TextBlock,
} from "~/talk/passage";
import type { DocumentSession } from "~/workspace/document-session";
import { selectedPassage } from "./anchored-talk";
import { useOpenBeside } from "./beside";
import type { DocumentWork } from "./document-work";
import { describeRefusal, describeStorageError } from "./environment";
import { useServices, useStore } from "./hooks";
import {
  MenuButton,
  type MenuItem,
  menuItems,
  SEPARATOR,
  useMenu,
} from "./menu";
import { Segmented } from "./segmented";
import {
  ARTICLE_LINK_LABELS,
  type ArticleLinkKind,
  activeEditorProse,
  articleSceneBacklinks,
  availableLinkKinds,
  CITATION_STANCE_LABELS,
  CITATION_STANCES,
  type Citation,
  type CitationSource,
  type CitationStance,
  defaultLinkKind,
  deleteDocumentCitation,
  detectProseSuggestions,
  linkArticleCommand,
  listDocumentCitations,
  listInternalSources,
  listWikiArticles,
  newCitationId,
  normalizeCitationUrl,
  resolveInternalSource,
  saveDocumentCitation,
  sceneArticleLinks,
  selectPassageInEditor,
  subscribeEditor,
  unlinkArticleCommands,
} from "./sources-model";
import { worldTab } from "./tab-routes";
import { ToolTitle } from "./tool-panel";
import "./sources.css";

const BACKLINK_LABELS: Record<SceneBacklinkKind, string> = {
  actor: "in scene",
  viewpoint: "viewpoint",
  depicts: "depicts",
  pressures: "pressures",
  reveals: "reveals",
  implies: "implies",
  withholds: "withholds",
  plants: "plants",
  paysOff: "pays off",
};

interface EditorSnapshot {
  readonly prose: string;
  readonly selection: PassageAnchor | null;
  readonly blocks: readonly TextBlock[];
}

function samePassage(
  a: PassageAnchor | null,
  b: PassageAnchor | null,
): boolean {
  return (
    a === b ||
    (a !== null &&
      b !== null &&
      a.blockId === b.blockId &&
      a.quote === b.quote &&
      a.occurrence === b.occurrence &&
      a.through === b.through)
  );
}

function sameBlocks(a: readonly TextBlock[], b: readonly TextBlock[]): boolean {
  return (
    a.length === b.length &&
    a.every((block, i) => block.id === b[i]?.id && block.text === b[i]?.text)
  );
}

function readSnapshot(session: DocumentSession): EditorSnapshot {
  return {
    prose: activeEditorProse(session.editor),
    selection: selectedPassage(session.editor),
    blocks: textBlocks(session.editor.children),
  };
}

type SourceMode = "url" | "internal" | "none";

interface CitationDraft {
  readonly id: string | null;
  readonly createdAt: number | null;
  readonly passage: PassageAnchor;
  readonly title: string;
  readonly sourceMode: SourceMode;
  readonly url: string;
  readonly internalRef: string;
  readonly locator: string;
  readonly stance: CitationStance;
}

/** The citation being written, kept while its page is away. */
const citationSlot = (work: DocumentWork, documentId: string) =>
  work.slot<{
    readonly opened: CitationDraft;
    readonly draft: CitationDraft;
  } | null>(documentId, "links", {
    title: "Citation",
    initial: () => null,
    pending: (open) =>
      open !== null &&
      JSON.stringify(open.draft) !== JSON.stringify(open.opened),
  });

/**
 * Compact apparatus for a document sheet (scene or World Wiki
 * article): manual scene ↔ Wiki linking with live backlinks, prose-detected
 * link suggestions (matching article names and aliases), and passage-attached
 * citations persisted via `StorageAdapter.annotations`.
 */
export function Sources({ session }: { session: DocumentSession }) {
  const { bible, workspace, legacyAliases } = useServices();
  const bibleState = useStore(bible.state);
  const documents = useStore(workspace.documents);
  const openBeside = useOpenBeside();

  const story = bibleState.kind === "ready" ? bibleState.story : null;
  const writable = !session.readOnly && !workspace.readOnly;
  const documentId = session.documentId;

  const [snapshot, setSnapshot] = useState<EditorSnapshot>(() =>
    readSnapshot(session),
  );
  useEffect(() => {
    setSnapshot(readSnapshot(session));
    return subscribeEditor(session.editor, () => {
      const next = readSnapshot(session);
      setSnapshot((prev) =>
        prev.prose === next.prose &&
        samePassage(prev.selection, next.selection) &&
        sameBlocks(prev.blocks, next.blocks)
          ? prev
          : next,
      );
    });
  }, [session]);

  const [citations, setCitations] = useState<Citation[]>([]);
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const loadCitations = useCallback(async () => {
    const result = await listDocumentCitations(bible.storage, documentId);
    if (result.isOk()) {
      setCitations(result.value);
    } else {
      setProblem(
        `Could not read citations. ${describeStorageError(result.error)}`,
      );
    }
  }, [bible.storage, documentId]);

  useEffect(() => {
    let active = true;
    setProblem(null);
    void listDocumentCitations(bible.storage, documentId).then((result) => {
      if (!active) return;
      if (result.isOk()) setCitations(result.value);
      else {
        setProblem(
          `Could not read citations. ${describeStorageError(result.error)}`,
        );
      }
    });
    return () => {
      active = false;
    };
  }, [bible.storage, documentId]);

  const scene = useMemo(
    () => (story ? sceneOfDocument(story, documentId) : undefined),
    [story, documentId],
  );
  const article = useMemo(
    () => (story ? articleOfDocument(story, documentId) : undefined),
    [story, documentId],
  );

  const allArticles = useMemo(
    () => (story ? listWikiArticles(story, legacyAliases) : []),
    [story, legacyAliases],
  );
  const internalSources = useMemo(
    () => (story ? listInternalSources(story, legacyAliases) : []),
    [story, legacyAliases],
  );

  const linkedArticles = useMemo(
    () => (story && scene ? sceneArticleLinks(story, scene) : []),
    [story, scene],
  );
  const linkedArticleKeys = useMemo(
    () => new Set(linkedArticles.map((link) => link.key)),
    [linkedArticles],
  );
  const backlinks = useMemo(
    () => (story && article ? articleSceneBacklinks(story, article.ref) : []),
    [story, article],
  );

  const proseSuggestions = useMemo(() => {
    if (story === null) return [];
    const exclude = new Set<string>(linkedArticleKeys);
    if (article) exclude.add(formatRef(article.ref));
    return detectProseSuggestions(
      story,
      documentId,
      snapshot.prose,
      legacyAliases,
      exclude,
    );
  }, [
    story,
    documentId,
    snapshot.prose,
    legacyAliases,
    linkedArticleKeys,
    article,
  ]);

  const runCommands = useCallback(
    async (commands: readonly StoryCommand[]): Promise<boolean> => {
      if (commands.length === 0) return true;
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
    },
    [bible],
  );

  // ── Manual scene → article link picker ──
  const [addingArticle, setAddingArticle] = useState(false);
  const [pickArticleKey, setPickArticleKey] = useState("");
  const [pickLinkKind, setPickLinkKind] = useState<ArticleLinkKind>("actor");

  const chosenArticle =
    allArticles.find((a) => a.key === pickArticleKey) ?? allArticles[0];
  const validArticleKinds = chosenArticle
    ? availableLinkKinds(chosenArticle.ref.kind)
    : [];
  const effectiveArticleKind: ArticleLinkKind =
    chosenArticle && validArticleKinds.includes(pickLinkKind)
      ? pickLinkKind
      : chosenArticle
        ? defaultLinkKind(chosenArticle.ref.kind)
        : "reveals";

  const handleLinkArticle = async (ref: ArticleRef, how: ArticleLinkKind) => {
    if (!story || !scene) return;
    const command = linkArticleCommand(story, scene, ref, how);
    if (command === null) return;
    const ok = await runCommands([command]);
    if (ok) setAddingArticle(false);
  };

  const handleUnlinkArticle = async (ref: ArticleRef) => {
    if (!story || !scene) return;
    const commands = unlinkArticleCommands(story, scene, ref);
    await runCommands(commands);
  };

  // ── Manual article → scene link picker ──
  const [addingScene, setAddingScene] = useState(false);
  const [pickSceneId, setPickSceneId] = useState("");
  const [pickSceneLinkKind, setPickSceneLinkKind] =
    useState<ArticleLinkKind>("actor");

  const scenes = story?.scenes ?? [];
  const numbers = story && storyNumbers(story).scenes;
  const chosenScene = scenes.find((s) => s.id === pickSceneId) ?? scenes[0];
  const articleKinds = article ? availableLinkKinds(article.ref.kind) : [];
  const effectiveSceneLinkKind: ArticleLinkKind =
    article && articleKinds.includes(pickSceneLinkKind)
      ? pickSceneLinkKind
      : article
        ? defaultLinkKind(article.ref.kind)
        : "reveals";

  const handleLinkToScene = async () => {
    if (!story || !article || !chosenScene) return;
    const command = linkArticleCommand(
      story,
      chosenScene,
      article.ref,
      effectiveSceneLinkKind,
    );
    if (command === null) {
      setAddingScene(false);
      return;
    }
    const ok = await runCommands([command]);
    if (ok) setAddingScene(false);
  };

  const handleUnlinkFromScene = async (sceneId: string) => {
    if (!story || !article) return;
    const target = story.scenes.find((s) => s.id === sceneId);
    if (!target) return;
    const commands = unlinkArticleCommands(story, target, article.ref);
    await runCommands(commands);
  };

  // ── Citation composer ──
  const { documentWork } = useServices();
  const slot = citationSlot(documentWork, documentId);
  const kept = slot.state;
  const draft = useStore(kept)?.draft ?? null;
  const setDraft = (next: CitationDraft | null) => {
    const now = kept.get();
    kept.set(next && { opened: now?.opened ?? next, draft: next });
  };
  const [draftError, setDraftError] = useState<string | null>(null);

  function startCitation(input: CitationDraft) {
    kept.set({ opened: input, draft: input });
    setDraftError(null);
  }

  const openNewCitation = () => {
    const passage = snapshot.selection;
    if (passage === null) return;
    startCitation({
      id: null,
      createdAt: null,
      passage,
      title: "",
      sourceMode: "url",
      url: "",
      internalRef: internalSources[0]?.key ?? "",
      locator: "",
      stance: "support",
    });
  };

  const openEditCitation = (citation: Citation) => {
    if (draft?.id === citation.id) return;
    if (slot.pending()) {
      setProblem("Save or cancel the citation you’re writing first.");
      return;
    }
    startCitation({
      id: citation.id,
      createdAt: citation.createdAt,
      passage: citation.passage,
      title: citation.title,
      sourceMode:
        citation.source === null
          ? "none"
          : citation.source.kind === "url"
            ? "url"
            : "internal",
      url: citation.source?.kind === "url" ? citation.source.url : "",
      internalRef:
        citation.source?.kind === "internal"
          ? citation.source.ref
          : (internalSources[0]?.key ?? ""),
      locator: citation.locator,
      stance: citation.stance,
    });
  };

  const handleSaveCitation = async () => {
    if (draft === null) return;
    let source: CitationSource | null = null;
    if (draft.sourceMode === "url") {
      const normalized = normalizeCitationUrl(draft.url);
      if (normalized === null) {
        setDraftError("Enter a valid http:// or https:// URL.");
        return;
      }
      source = { kind: "url", url: normalized };
    } else if (draft.sourceMode === "internal") {
      if (draft.internalRef.trim() === "") {
        setDraftError("Choose an article or scene.");
        return;
      }
      source = { kind: "internal", ref: draft.internalRef };
    }
    const fallbackTitle =
      source?.kind === "internal" && story
        ? (resolveInternalSource(story, source.ref)?.label ?? "")
        : "";
    const title = draft.title.trim() || fallbackTitle;
    if (title === "") {
      setDraftError("Enter a title for the citation.");
      return;
    }

    const now = Date.now();
    const record: Citation = {
      id: draft.id ?? newCitationId(),
      documentId,
      title,
      source,
      locator: draft.locator.trim(),
      stance: draft.stance,
      passage: draft.passage,
      createdAt: draft.createdAt ?? now,
      updatedAt: now,
    };

    setBusy(true);
    setDraftError(null);
    setProblem(null);
    try {
      const saved = await bible.edits.track(
        saveDocumentCitation(bible.storage, record),
      );
      if (saved.isErr()) {
        setProblem(
          `Could not save citation. ${describeStorageError(saved.error)}`,
        );
        return;
      }
      // Typed in while it saved, it stays, as a change to what is stored.
      if (kept.get()?.draft === draft) setDraft(null);
      else {
        const now = kept.get();
        if (now)
          setDraft({
            ...now.draft,
            id: record.id,
            createdAt: record.createdAt,
          });
      }
      await loadCitations();
    } finally {
      setBusy(false);
    }
  };

  // The selection toolbar's Cite opens this panel and asks for it.
  const requested = useStore(documentWork.requested);
  const form = useRef<HTMLFormElement>(null);
  const citeNow = useRef(openNewCitation);
  citeNow.current = openNewCitation;
  const asked =
    requested?.documentId === documentId &&
    requested.tool === "links" &&
    requested.action === "cite";
  useEffect(() => {
    if (!asked) return;
    documentWork.requested.set(null);
    // An unsaved citation is never replaced by a new one.
    if (!citationSlot(documentWork, documentId).pending()) citeNow.current();
    // Left in the prose, the next words typed would replace the passage.
    requestAnimationFrame(() =>
      form.current?.querySelector<HTMLElement>('input[name="title"]')?.focus(),
    );
  }, [asked, documentWork, documentId]);

  const [removed, setRemoved] = useState<Citation | null>(null);
  const restoreCitation = async (citation: Citation) => {
    setBusy(true);
    setProblem(null);
    try {
      const saved = await bible.edits.track(
        saveDocumentCitation(bible.storage, citation),
      );
      if (saved.isErr())
        return setProblem(
          `Could not restore citation. ${describeStorageError(saved.error)}`,
        );
      setRemoved(null);
      await loadCitations();
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteCitation = async (citation: Citation) => {
    const citationId = citation.id;
    setBusy(true);
    setProblem(null);
    setRemoved(null);
    try {
      const deleted = await bible.edits.track(
        deleteDocumentCitation(bible.storage, citationId),
      );
      if (deleted.isErr()) {
        setProblem(
          `Could not remove citation. ${describeStorageError(deleted.error)}`,
        );
        return;
      }
      if (draft?.id === citationId) setDraft(null);
      setRemoved(citation);
      await loadCitations();
    } finally {
      setBusy(false);
    }
  };

  const menu = useMenu();
  const follow =
    (tab: string) => (event: ReactMouseEvent<HTMLAnchorElement>) => {
      if (!event.metaKey && !event.ctrlKey) return;
      event.preventDefault();
      openBeside(tab);
    };
  /** What a linked thing's row offers, from its "⋯" or a right-click. */
  const linkMenu = (tab: string, unlink?: () => void): MenuItem[] =>
    menuItems(
      {
        label: "Open to the side",
        icon: Columns2,
        run: () => openBeside(tab),
      },
      SEPARATOR,
      !!unlink &&
        writable && {
          label: "Unlink",
          icon: Unlink,
          disabled: busy,
          run: unlink,
        },
    );
  const row = (
    key: string,
    name: string,
    link: ReactNode,
    meta: ReactNode,
    items: () => MenuItem[],
    action?: ReactNode,
  ) => (
    <li key={key} className="tool-row" {...menu.context(name, items)}>
      <span className="tool-row-main sources-row-main">
        {link}
        <small>{meta}</small>
      </span>
      {action}
      <MenuButton label={`Actions for ${name}`} items={items} />
    </li>
  );
  const suggested = proseSuggestions.length > 0 && (
    <section aria-label="Mentioned in the text">
      <h4 className="tool-subhead">Mentioned in the text</h4>
      <ul className="tool-list">
        {proseSuggestions.map((item) =>
          row(
            item.key,
            item.name,
            <Link
              to="/world"
              search={{ at: item.key }}
              onClick={follow(worldTab(item.key))}
            >
              {item.name}
            </Link>,
            <>
              {item.kindLabel}
              {item.viaAlias ? ` · as “${item.matchedName}”` : ""}
            </>,
            () => linkMenu(worldTab(item.key)),
            writable && scene !== undefined && (
              <button
                type="button"
                className="button button-ghost button-small"
                disabled={busy}
                aria-label={`Link ${item.name}`}
                onClick={() =>
                  void handleLinkArticle(
                    item.ref,
                    defaultLinkKind(item.ref.kind),
                  )
                }
              >
                Link
              </button>
            ),
          ),
        )}
      </ul>
    </section>
  );

  return (
    <section className="sources tool" aria-label="Links">
      <ToolTitle>Links</ToolTitle>
      {problem !== null && (
        <div className="tool-problem" role="alert">
          <span>{problem}</span>
          <button
            type="button"
            className="text-action"
            onClick={() => setProblem(null)}
          >
            Dismiss
          </button>
        </div>
      )}

      {scene !== undefined && story !== null && (
        <section className="tool-section" aria-label="World links">
          <div className="tool-head">
            <h3>World</h3>
            {linkedArticles.length > 0 && (
              <span className="count">{linkedArticles.length}</span>
            )}
            {writable && allArticles.length > 0 && !addingArticle && (
              <button
                type="button"
                className="icon-button"
                aria-label="Link an article"
                title="Link an article"
                disabled={busy}
                onClick={() => {
                  const first =
                    allArticles.find((a) => !linkedArticleKeys.has(a.key)) ??
                    allArticles[0];
                  if (first) {
                    setPickArticleKey(first.key);
                    setPickLinkKind(defaultLinkKind(first.ref.kind));
                  }
                  setAddingArticle(true);
                }}
              >
                <Plus size={16} aria-hidden="true" />
              </button>
            )}
          </div>

          {addingArticle && chosenArticle && (
            <form
              className="tool-form"
              onSubmit={(event) => {
                event.preventDefault();
                void handleLinkArticle(chosenArticle.ref, effectiveArticleKind);
              }}
            >
              <select
                aria-label="Article"
                value={chosenArticle.key}
                onChange={(event) => {
                  const next = allArticles.find(
                    (a) => a.key === event.target.value,
                  );
                  setPickArticleKey(event.target.value);
                  if (next) setPickLinkKind(defaultLinkKind(next.ref.kind));
                }}
              >
                {allArticles.map((item) => (
                  <option key={item.key} value={item.key}>
                    {item.name} ({item.kindLabel})
                  </option>
                ))}
              </select>
              <select
                aria-label="Link kind"
                value={effectiveArticleKind}
                onChange={(event) =>
                  setPickLinkKind(event.target.value as ArticleLinkKind)
                }
              >
                {validArticleKinds.map((kind) => (
                  <option key={kind} value={kind}>
                    {ARTICLE_LINK_LABELS[kind]}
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
                  onClick={() => setAddingArticle(false)}
                >
                  Cancel
                </button>
              </div>
            </form>
          )}

          {linkedArticles.length > 0 ? (
            <ul className="tool-list">
              {linkedArticles.map((link) =>
                row(
                  link.key,
                  link.name,
                  <Link
                    to="/world"
                    search={{ at: link.key }}
                    onClick={follow(worldTab(link.key))}
                  >
                    {link.name}
                  </Link>,
                  <>
                    {link.kindLabel} ·{" "}
                    {link.kinds.map((k) => ARTICLE_LINK_LABELS[k]).join(", ")}
                    {link.sceneCount > 1 && ` · ${link.sceneCount} scenes`}
                  </>,
                  () =>
                    linkMenu(
                      worldTab(link.key),
                      () => void handleUnlinkArticle(link.ref),
                    ),
                ),
              )}
            </ul>
          ) : (
            !addingArticle && <p className="tool-empty">No links yet.</p>
          )}
          {suggested}
        </section>
      )}

      {article !== undefined && scene === undefined && story !== null && (
        <section className="tool-section" aria-label="Linked scenes">
          <div className="tool-head">
            <h3>Scenes</h3>
            {backlinks.length > 0 && (
              <span className="count">{backlinks.length}</span>
            )}
            {writable && scenes.length > 0 && !addingScene && (
              <button
                type="button"
                className="icon-button"
                aria-label="Link a scene"
                title="Link a scene"
                disabled={busy}
                onClick={() => {
                  const linkedIds = new Set(backlinks.map((b) => b.id));
                  const first =
                    scenes.find((s) => !linkedIds.has(s.id)) ?? scenes[0];
                  if (first) setPickSceneId(first.id);
                  setPickSceneLinkKind(defaultLinkKind(article.ref.kind));
                  setAddingScene(true);
                }}
              >
                <Plus size={16} aria-hidden="true" />
              </button>
            )}
          </div>

          {addingScene && chosenScene && (
            <form
              className="tool-form"
              onSubmit={(event) => {
                event.preventDefault();
                void handleLinkToScene();
              }}
            >
              <select
                aria-label="Scene"
                value={chosenScene.id}
                onChange={(event) => setPickSceneId(event.target.value)}
              >
                {scenes.map((item) => (
                  <option key={item.id} value={item.id}>
                    {numberedScene(story, item)}
                  </option>
                ))}
              </select>
              <select
                aria-label="Link kind"
                value={effectiveSceneLinkKind}
                onChange={(event) =>
                  setPickSceneLinkKind(event.target.value as ArticleLinkKind)
                }
              >
                {articleKinds.map((kind) => (
                  <option key={kind} value={kind}>
                    {ARTICLE_LINK_LABELS[kind]}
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
                  onClick={() => setAddingScene(false)}
                >
                  Cancel
                </button>
              </div>
            </form>
          )}

          {backlinks.length > 0 ? (
            <ul className="tool-list">
              {backlinks.map((item) => {
                const refKey = formatRef({ kind: "scene", id: item.id });
                const documentId = documents.some(
                  (doc) => doc.id === item.documentId,
                )
                  ? item.documentId
                  : undefined;
                const tab = documentId ?? worldTab(refKey);
                const title = (
                  <>
                    <span className="count">{numbers?.get(item.id)}</span>{" "}
                    {item.title}
                  </>
                );
                return row(
                  item.id,
                  item.title,
                  documentId !== undefined ? (
                    <Link
                      to="/doc/$documentId"
                      params={{ documentId }}
                      onClick={follow(tab)}
                    >
                      {title}
                    </Link>
                  ) : (
                    <Link
                      to="/world"
                      search={{ at: refKey }}
                      onClick={follow(tab)}
                    >
                      {title}
                    </Link>
                  ),
                  item.links.map((k) => BACKLINK_LABELS[k]).join(", "),
                  () =>
                    linkMenu(tab, () => void handleUnlinkFromScene(item.id)),
                );
              })}
            </ul>
          ) : (
            !addingScene && <p className="tool-empty">No scenes linked yet.</p>
          )}
          {suggested}
        </section>
      )}

      <section className="tool-section" aria-label="Citations">
        <div className="tool-head">
          <h3>Citations</h3>
          {citations.length > 0 && (
            <span className="count">{citations.length}</span>
          )}
          {writable && draft === null && (
            <button
              type="button"
              className="icon-button"
              aria-label="Cite selection"
              title={
                snapshot.selection === null
                  ? "Select text to cite"
                  : "Cite selection"
              }
              disabled={busy || snapshot.selection === null}
              onMouseDown={(event) => event.preventDefault()}
              onClick={openNewCitation}
            >
              <Plus size={16} aria-hidden="true" />
            </button>
          )}
        </div>

        {draft !== null && (
          <form
            ref={form}
            className="tool-form"
            data-work="links"
            aria-label={draft.id === null ? "Add citation" : "Edit citation"}
            onSubmit={(event) => {
              event.preventDefault();
              void handleSaveCitation();
            }}
          >
            <blockquote className="excerpt">
              {excerpt(draft.passage.quote)}
            </blockquote>

            <label className="field">
              Source
              <input
                type="text"
                name="title"
                placeholder="Its title"
                value={draft.title}
                onChange={(event) =>
                  setDraft({ ...draft, title: event.target.value })
                }
              />
            </label>

            <fieldset className="field">
              <legend>Used as</legend>
              <Segmented
                options={CITATION_STANCES.map((stance) => ({
                  value: stance,
                  label: CITATION_STANCE_LABELS[stance],
                }))}
                value={draft.stance}
                onChange={(stance) => setDraft({ ...draft, stance })}
              />
            </fieldset>

            <fieldset className="field">
              <legend>Found</legend>
              <Segmented
                options={[
                  { value: "url", label: "Online" },
                  {
                    value: "internal",
                    label: "In this world",
                    disabled: internalSources.length === 0,
                  },
                  { value: "none", label: "Elsewhere" },
                ]}
                value={draft.sourceMode}
                onChange={(sourceMode) =>
                  setDraft({
                    ...draft,
                    sourceMode,
                    internalRef:
                      draft.internalRef || (internalSources[0]?.key ?? ""),
                  })
                }
              />
            </fieldset>

            {draft.sourceMode === "url" && (
              <label className="field">
                Address
                <input
                  type="url"
                  name="url"
                  placeholder="https://…"
                  value={draft.url}
                  onChange={(event) =>
                    setDraft({ ...draft, url: event.target.value })
                  }
                />
              </label>
            )}

            {draft.sourceMode === "internal" && (
              <label className="field">
                Article or scene
                <select
                  name="internal"
                  value={draft.internalRef}
                  onChange={(event) => {
                    const nextRef = event.target.value;
                    const match = internalSources.find(
                      (option) => option.key === nextRef,
                    );
                    setDraft({
                      ...draft,
                      internalRef: nextRef,
                      title:
                        draft.title.trim() === "" && match
                          ? match.label
                          : draft.title,
                    });
                  }}
                >
                  {(["Wiki", "Scenes"] as const).map((group) => {
                    const options = internalSources.filter(
                      (opt) => opt.group === group,
                    );
                    if (options.length === 0) return null;
                    return (
                      <optgroup key={group} label={group}>
                        {options.map((opt) => (
                          <option key={opt.key} value={opt.key}>
                            {opt.label} ({opt.kindLabel})
                          </option>
                        ))}
                      </optgroup>
                    );
                  })}
                </select>
              </label>
            )}

            <label className="field">
              Page or quote
              <input
                type="text"
                name="locator"
                value={draft.locator}
                onChange={(event) =>
                  setDraft({ ...draft, locator: event.target.value })
                }
              />
            </label>

            {draftError !== null && (
              <p className="tool-problem" role="alert">
                {draftError}
              </p>
            )}

            <div className="actions">
              <button
                type="submit"
                className="button button-primary button-small"
                disabled={busy}
              >
                Save citation
              </button>
              <button
                type="button"
                className="button button-ghost button-small"
                onClick={() => {
                  setDraft(null);
                  setDraftError(null);
                }}
              >
                Cancel
              </button>
            </div>
          </form>
        )}

        {citations.length === 0 && draft === null && (
          <p className="tool-empty">
            No citations yet. Select text to cite a source for it.
          </p>
        )}
        {citations.length > 0 && (
          <ul className="tool-list sources-citations">
            {citations.map((citation) => {
              const located =
                passageSpans(snapshot.blocks, citation.passage) !== null;
              const items = (): MenuItem[] => [
                {
                  label: "Edit",
                  icon: Pencil,
                  disabled: busy,
                  run: () => openEditCitation(citation),
                },
                SEPARATOR,
                {
                  label: "Remove",
                  icon: Trash2,
                  danger: true,
                  disabled: busy,
                  run: () => void handleDeleteCitation(citation),
                },
              ];
              return (
                <li
                  key={citation.id}
                  {...(writable ? menu.context(citation.title, items) : {})}
                >
                  <div className="tool-row">
                    <span className="tool-row-main sources-row-main">
                      <CitationSourceLink
                        citation={citation}
                        story={story}
                        documents={documents}
                        onOpenBeside={openBeside}
                      />
                      <small>
                        {CITATION_STANCE_LABELS[citation.stance]}
                        {citation.locator !== "" && ` · ${citation.locator}`}
                      </small>
                    </span>
                    {writable && (
                      <MenuButton
                        label={`Actions for ${citation.title}`}
                        items={items}
                      />
                    )}
                  </div>
                  <button
                    type="button"
                    className="sources-passage"
                    disabled={!located}
                    title={located ? "Go to the passage" : undefined}
                    onClick={() => {
                      selectPassageInEditor(session.editor, citation.passage);
                    }}
                  >
                    “{excerpt(citation.passage.quote)}”
                  </button>
                  {!located && (
                    <small className="sources-changed">
                      This passage has changed.
                    </small>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </section>

      {removed && (
        <output className="tool-undo">
          <span>Removed “{removed.title}”.</span>
          <button
            type="button"
            className="text-action"
            disabled={busy}
            onClick={() => void restoreCitation(removed)}
          >
            Undo
          </button>
          <button
            type="button"
            className="icon-button"
            aria-label="Dismiss"
            onClick={() => setRemoved(null)}
          >
            <X size={14} aria-hidden="true" />
          </button>
        </output>
      )}
      {menu.node}
    </section>
  );
}

function CitationSourceLink({
  citation,
  story,
  documents,
  onOpenBeside,
}: {
  citation: Citation;
  story: Story | null;
  documents: readonly { readonly id: string }[];
  onOpenBeside: (tab: string, same?: boolean) => void;
}) {
  const { source, title } = citation;
  if (source === null) {
    return <span className="sources-cite-title">{title}</span>;
  }
  if (source.kind === "url") {
    let host = "";
    try {
      host = new URL(source.url).host;
    } catch {
      host = "";
    }
    return (
      <span className="sources-cite-source">
        <a
          href={source.url}
          target="_blank"
          rel="noopener noreferrer"
          className="ref"
        >
          {title}
        </a>
        {host !== "" && <span>{host}</span>}
      </span>
    );
  }
  const resolved = story ? resolveInternalSource(story, source.ref) : null;
  if (resolved === null) {
    return (
      <span className="sources-cite-source">
        <span className="sources-cite-title">{title}</span>
        <span className="ref-removed">{source.ref} (removed)</span>
      </span>
    );
  }
  const refKey = formatRef(resolved.ref);
  const hasDoc =
    resolved.documentId !== undefined &&
    documents.some((doc) => doc.id === resolved.documentId);
  const showTargetName =
    resolved.label.trim().toLowerCase() !== title.trim().toLowerCase();

  return (
    <span className="sources-cite-source">
      {hasDoc && resolved.documentId !== undefined ? (
        <Link
          to="/doc/$documentId"
          params={{ documentId: resolved.documentId }}
          className="ref"
          onClick={(event) => {
            if (event.metaKey || event.ctrlKey) {
              event.preventDefault();
              onOpenBeside(resolved.documentId as string);
            }
          }}
        >
          {title}
        </Link>
      ) : (
        <Link
          to="/world"
          search={{ at: refKey }}
          className="ref"
          onClick={(event) => {
            if (event.metaKey || event.ctrlKey) {
              event.preventDefault();
              onOpenBeside(worldTab(refKey));
            }
          }}
        >
          {title}
        </Link>
      )}
      {showTargetName && <span>{resolved.label}</span>}
    </span>
  );
}

function excerpt(quote: string, max = 140): string {
  const flat = quote.replace(/\s+/g, " ").trim();
  if (flat.length <= max) return flat;
  return `${flat.slice(0, max - 1).trimEnd()}…`;
}

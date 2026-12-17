import { Link } from "@tanstack/react-router";
import { useCallback, useEffect, useMemo, useState } from "react";
import { textBlocks } from "~/editor/layer-plugin";
import type { ArticleRef, StoryCommand } from "~/story/commands";
import type { SceneBacklinkKind } from "~/story/queries";
import { formatRef } from "~/story/refs";
import { sceneOfDocument } from "~/story/scenes";
import { articleOfDocument } from "~/story/store";
import type { Story } from "~/story/story";
import {
  type PassageAnchor,
  passageSpans,
  type TextBlock,
} from "~/talk/passage";
import type { DocumentSession } from "~/workspace/document-session";
import { useReloadGuard } from "~/workspace/reload-guard";
import { selectedPassage } from "./anchored-talk";
import { useOpenBeside } from "./beside";
import { describeStorageError } from "./environment";
import { useServices, useStore } from "./hooks";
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

/**
 * Compact Night Edition apparatus for a document sheet (scene or World Wiki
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
            setProblem(
              result.error.kind === "failure" ||
                result.error.kind === "read_only" ||
                result.error.kind === "not_found"
                ? `Could not save link. ${describeStorageError(result.error)}`
                : `Could not save link: ${result.error.message}`,
            );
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
  const [draft, setDraft] = useState<CitationDraft | null>(null);
  const [draftError, setDraftError] = useState<string | null>(null);

  const [original, setOriginal] = useState<CitationDraft | null>(null);
  function startCitation(input: CitationDraft) {
    setOriginal(input);
    setDraft(input);
    setDraftError(null);
  }
  useReloadGuard(() =>
    draft && JSON.stringify(draft) !== JSON.stringify(original)
      ? "Save or cancel the citation in Links & citations before reloading."
      : null,
  );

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
        setDraftError("Choose a Wiki article or scene.");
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
      setDraft(null);
      await loadCitations();
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteCitation = async (citationId: string) => {
    setBusy(true);
    setProblem(null);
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
      await loadCitations();
    } finally {
      setBusy(false);
    }
  };

  const openDocumentOrRecord = (
    docId: string | undefined,
    refKey: string,
    beside: boolean,
  ) => {
    const hasDoc =
      docId !== undefined && documents.some((doc) => doc.id === docId);
    const tab = hasDoc ? docId : worldTab(refKey);
    openBeside(tab, !beside);
  };

  return (
    <section className="sources" aria-label="World links and citations">
      {problem !== null && (
        <div className="save-problem sources-problem" role="alert">
          <span>{problem}</span>
          <button
            type="button"
            className="sources-action"
            onClick={() => setProblem(null)}
          >
            Dismiss
          </button>
        </div>
      )}

      {scene !== undefined && story !== null && (
        <section className="sources-group" aria-label="World links">
          <div className="sources-head">
            <h2 className="sources-label">
              World links
              {linkedArticles.length > 0 && (
                <span className="sources-count num">
                  {linkedArticles.length}
                </span>
              )}
            </h2>
            {writable && allArticles.length > 0 && !addingArticle && (
              <button
                type="button"
                className="sources-action"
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
                + Link article
              </button>
            )}
          </div>

          {addingArticle && chosenArticle && (
            <form
              className="sources-inline-form"
              onSubmit={(event) => {
                event.preventDefault();
                void handleLinkArticle(chosenArticle.ref, effectiveArticleKind);
              }}
            >
              <select
                className="sources-select"
                aria-label="Wiki article"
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
                className="sources-select sources-select-kind"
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
              <button
                type="submit"
                className="button sources-btn"
                disabled={busy}
              >
                Link
              </button>
              <button
                type="button"
                className="sources-action"
                onClick={() => setAddingArticle(false)}
              >
                Cancel
              </button>
            </form>
          )}

          {linkedArticles.length > 0 && (
            <ul className="sources-list">
              {linkedArticles.map((link) => (
                <li key={link.key} className="sources-row">
                  <div className="sources-row-main">
                    <Link
                      to="/world"
                      search={{ at: link.key }}
                      className="ref"
                      onClick={(event) => {
                        if (event.metaKey || event.ctrlKey) {
                          event.preventDefault();
                          openBeside(worldTab(link.key));
                        }
                      }}
                    >
                      {link.name}
                    </Link>
                    <span className="sources-meta">
                      {link.kindLabel} ·{" "}
                      {link.kinds.map((k) => ARTICLE_LINK_LABELS[k]).join(", ")}
                      {link.sceneCount > 1 && (
                        <>
                          {" · "}
                          <span className="num">{link.sceneCount}</span> scenes
                        </>
                      )}
                    </span>
                  </div>
                  {writable && (
                    <button
                      type="button"
                      className="sources-action"
                      disabled={busy}
                      aria-label={`Unlink ${link.name}`}
                      onClick={() => void handleUnlinkArticle(link.ref)}
                    >
                      Unlink
                    </button>
                  )}
                </li>
              ))}
            </ul>
          )}

          {proseSuggestions.length > 0 && (
            <section
              className="sources-suggestions"
              aria-label="Suggested links"
            >
              <p className="sources-sublabel">Suggested from prose</p>
              <ul className="sources-list">
                {proseSuggestions.map((item) => (
                  <li key={item.key} className="sources-row">
                    <div className="sources-row-main">
                      <Link
                        to="/world"
                        search={{ at: item.key }}
                        className="ref"
                        onClick={(event) => {
                          if (event.metaKey || event.ctrlKey) {
                            event.preventDefault();
                            openBeside(worldTab(item.key));
                          }
                        }}
                      >
                        {item.name}
                      </Link>
                      <span className="sources-meta">
                        {item.kindLabel}
                        {item.viaAlias ? ` · via “${item.matchedName}”` : ""}
                      </span>
                    </div>
                    {writable && (
                      <button
                        type="button"
                        className="sources-action"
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
                    )}
                  </li>
                ))}
              </ul>
            </section>
          )}
        </section>
      )}

      {article !== undefined && scene === undefined && story !== null && (
        <section className="sources-group" aria-label="Linked scenes">
          <div className="sources-head">
            <h2 className="sources-label">
              Linked scenes
              {backlinks.length > 0 && (
                <span className="sources-count num">{backlinks.length}</span>
              )}
            </h2>
            {writable && scenes.length > 0 && !addingScene && (
              <button
                type="button"
                className="sources-action"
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
                + Link scene
              </button>
            )}
          </div>

          {addingScene && chosenScene && (
            <form
              className="sources-inline-form"
              onSubmit={(event) => {
                event.preventDefault();
                void handleLinkToScene();
              }}
            >
              <select
                className="sources-select"
                aria-label="Scene"
                value={chosenScene.id}
                onChange={(event) => setPickSceneId(event.target.value)}
              >
                {scenes.map((item, idx) => (
                  <option key={item.id} value={item.id}>
                    {idx + 1} {item.title.trim() || item.id}
                  </option>
                ))}
              </select>
              <select
                className="sources-select sources-select-kind"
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
              <button
                type="submit"
                className="button sources-btn"
                disabled={busy}
              >
                Link
              </button>
              <button
                type="button"
                className="sources-action"
                onClick={() => setAddingScene(false)}
              >
                Cancel
              </button>
            </form>
          )}

          {backlinks.length > 0 && (
            <ul className="sources-list">
              {backlinks.map((item) => {
                const refKey = formatRef({ kind: "scene", id: item.id });
                const hasDoc =
                  item.documentId !== undefined &&
                  documents.some((doc) => doc.id === item.documentId);
                return (
                  <li key={item.id} className="sources-row">
                    <div className="sources-row-main">
                      {hasDoc && item.documentId !== undefined ? (
                        <Link
                          to="/doc/$documentId"
                          params={{ documentId: item.documentId }}
                          className="ref"
                          onClick={(event) => {
                            if (event.metaKey || event.ctrlKey) {
                              event.preventDefault();
                              openDocumentOrRecord(
                                item.documentId,
                                refKey,
                                true,
                              );
                            }
                          }}
                        >
                          <span className="num">{item.index + 1}</span>{" "}
                          {item.title}
                        </Link>
                      ) : (
                        <Link
                          to="/world"
                          search={{ at: refKey }}
                          className="ref"
                          onClick={(event) => {
                            if (event.metaKey || event.ctrlKey) {
                              event.preventDefault();
                              openBeside(worldTab(refKey));
                            }
                          }}
                        >
                          <span className="num">{item.index + 1}</span>{" "}
                          {item.title}
                        </Link>
                      )}
                      <span className="sources-meta">
                        {item.links.map((k) => BACKLINK_LABELS[k]).join(", ")}
                      </span>
                    </div>
                    {writable && (
                      <button
                        type="button"
                        className="sources-action"
                        disabled={busy}
                        aria-label={`Unlink ${item.title}`}
                        onClick={() => void handleUnlinkFromScene(item.id)}
                      >
                        Unlink
                      </button>
                    )}
                  </li>
                );
              })}
            </ul>
          )}

          {proseSuggestions.length > 0 && (
            <section
              className="sources-suggestions"
              aria-label="Mentioned in prose"
            >
              <p className="sources-sublabel">Mentioned in prose</p>
              <ul className="sources-list">
                {proseSuggestions.map((item) => (
                  <li key={item.key} className="sources-row">
                    <div className="sources-row-main">
                      <Link
                        to="/world"
                        search={{ at: item.key }}
                        className="ref"
                        onClick={(event) => {
                          if (event.metaKey || event.ctrlKey) {
                            event.preventDefault();
                            openBeside(worldTab(item.key));
                          }
                        }}
                      >
                        {item.name}
                      </Link>
                      <span className="sources-meta">
                        {item.kindLabel}
                        {item.viaAlias ? ` · via “${item.matchedName}”` : ""}
                      </span>
                    </div>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </section>
      )}

      <section className="sources-group" aria-label="Citations">
        <div className="sources-head">
          <h2 className="sources-label">
            Citations
            {citations.length > 0 && (
              <span className="sources-count num">{citations.length}</span>
            )}
          </h2>
          {writable && draft === null && (
            <div className="sources-cite-trigger">
              {snapshot.selection === null && (
                <span className="sources-hint">Select text to cite</span>
              )}
              <button
                type="button"
                className="sources-action"
                disabled={busy || snapshot.selection === null}
                onMouseDown={(event) => event.preventDefault()}
                onClick={openNewCitation}
              >
                + Cite selection
              </button>
            </div>
          )}
        </div>

        {draft !== null && (
          <form
            className="sources-cite-form"
            aria-label={draft.id === null ? "Add citation" : "Edit citation"}
            onSubmit={(event) => {
              event.preventDefault();
              void handleSaveCitation();
            }}
          >
            <blockquote className="sources-excerpt">
              {excerpt(draft.passage.quote)}
            </blockquote>

            <div className="sources-form-row">
              <input
                type="text"
                className="sources-input"
                aria-label="Citation title"
                placeholder="Source title"
                value={draft.title}
                onChange={(event) =>
                  setDraft({ ...draft, title: event.target.value })
                }
              />
            </div>

            <div className="sources-form-controls">
              <fieldset
                className="sources-segment"
                aria-label="Citation stance"
              >
                {CITATION_STANCES.map((stance) => (
                  <button
                    key={stance}
                    type="button"
                    aria-pressed={draft.stance === stance}
                    onClick={() => setDraft({ ...draft, stance })}
                  >
                    {CITATION_STANCE_LABELS[stance]}
                  </button>
                ))}
              </fieldset>

              <fieldset className="sources-segment" aria-label="Source kind">
                {(
                  [
                    ["url", "URL"],
                    ["internal", "World"],
                    ["none", "Note"],
                  ] as const
                ).map(([mode, label]) => (
                  <button
                    key={mode}
                    type="button"
                    aria-pressed={draft.sourceMode === mode}
                    disabled={
                      mode === "internal" && internalSources.length === 0
                    }
                    onClick={() =>
                      setDraft({
                        ...draft,
                        sourceMode: mode,
                        internalRef:
                          draft.internalRef || (internalSources[0]?.key ?? ""),
                      })
                    }
                  >
                    {label}
                  </button>
                ))}
              </fieldset>
            </div>

            {draft.sourceMode === "url" && (
              <div className="sources-form-row">
                <input
                  type="url"
                  className="sources-input"
                  aria-label="Citation URL"
                  placeholder="https://…"
                  value={draft.url}
                  onChange={(event) =>
                    setDraft({ ...draft, url: event.target.value })
                  }
                />
              </div>
            )}

            {draft.sourceMode === "internal" && (
              <div className="sources-form-row">
                <select
                  className="sources-select"
                  aria-label="Internal source"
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
              </div>
            )}

            <div className="sources-form-row">
              <input
                type="text"
                className="sources-input"
                aria-label="Quote or locator"
                placeholder="Quote or locator (page, chapter, excerpt…)"
                value={draft.locator}
                onChange={(event) =>
                  setDraft({ ...draft, locator: event.target.value })
                }
              />
            </div>

            {draftError !== null && (
              <p className="save-problem sources-problem" role="alert">
                {draftError}
              </p>
            )}

            <div className="sources-form-actions">
              <button
                type="submit"
                className="button button-primary sources-btn"
                disabled={busy}
              >
                Save citation
              </button>
              <button
                type="button"
                className="sources-action"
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

        {citations.length > 0 && (
          <ul className="sources-list sources-citations">
            {citations.map((citation) => {
              const located =
                passageSpans(snapshot.blocks, citation.passage) !== null;
              return (
                <li key={citation.id} className="sources-cite-item">
                  <div className="sources-cite-head">
                    <span className="sources-stance">
                      {CITATION_STANCE_LABELS[citation.stance]}
                    </span>
                    <CitationSourceLink
                      citation={citation}
                      story={story}
                      documents={documents}
                      onOpenBeside={openBeside}
                    />
                    {writable && (
                      <span className="sources-cite-actions">
                        <button
                          type="button"
                          className="sources-action"
                          disabled={busy}
                          aria-label={`Edit citation ${citation.title}`}
                          onClick={() => openEditCitation(citation)}
                        >
                          Edit
                        </button>
                        <button
                          type="button"
                          className="sources-action"
                          disabled={busy}
                          aria-label={`Remove citation ${citation.title}`}
                          onClick={() => void handleDeleteCitation(citation.id)}
                        >
                          Remove
                        </button>
                      </span>
                    )}
                  </div>
                  {citation.locator !== "" && (
                    <p className="sources-locator">{citation.locator}</p>
                  )}
                  <div className="sources-passage-row">
                    <button
                      type="button"
                      className="sources-passage-btn"
                      disabled={!located}
                      title={
                        located
                          ? "Jump to cited passage"
                          : "Cited passage text has changed"
                      }
                      onClick={() => {
                        selectPassageInEditor(session.editor, citation.passage);
                      }}
                    >
                      “{excerpt(citation.passage.quote)}”
                    </button>
                    {!located && (
                      <span className="sources-meta">passage changed</span>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </section>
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
        {host !== "" && <span className="sources-meta">{host}</span>}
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
      {showTargetName && <span className="sources-meta">{resolved.label}</span>}
    </span>
  );
}

function excerpt(quote: string, max = 140): string {
  const flat = quote.replace(/\s+/g, " ").trim();
  if (flat.length <= max) return flat;
  return `${flat.slice(0, max - 1).trimEnd()}…`;
}

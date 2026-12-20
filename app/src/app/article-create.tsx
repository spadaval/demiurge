import { useEffect, useRef, useState } from "react";
import { wikiTree } from "~/story/wiki";
import { useServices, useStore } from "./hooks";
import { ARTICLE_KINDS, flatFolders } from "./wiki-model";

/** Default creation is one action; other kinds and explicit root stay reachable. */
export function ArticleCreateActions({
  inside,
  rail = false,
  disabled = false,
  onCreate,
}: {
  inside?: string | undefined;
  rail?: boolean;
  disabled?: boolean;
  onCreate?(): void;
}) {
  const { articles, bible, workspace } = useServices();
  const creating = useStore(articles.creation);
  const state = useStore(bible.state);
  const [choices, setChoices] = useState(false);
  const [destination, setDestination] = useState("default");
  const trigger = useRef<HTMLButtonElement>(null);
  const first = useRef<HTMLSelectElement>(null);
  useEffect(() => {
    if (choices) first.current?.focus();
  }, [choices]);
  if (workspace.readOnly) return null;
  // Disabling the focused button during a write strands keyboard users on
  // the page body if it fails. Keep the trigger focused but reject repeats.
  const locked = disabled || creating.pending;
  const className = rail ? "rail-action" : "button";
  const closeChoices = () => {
    setChoices(false);
    trigger.current?.focus();
  };
  return (
    <div className="article-create">
      <button
        type="button"
        className={className}
        disabled={disabled}
        aria-disabled={creating.pending || undefined}
        aria-label={
          inside
            ? `New article in ${state.kind === "ready" ? state.story.folders.find((f) => f.id === inside)?.name : "folder"}`
            : undefined
        }
        onClick={() => {
          if (locked) return;
          onCreate?.();
          void articles.create({ inside });
        }}
      >
        New article
      </button>
      <button
        type="button"
        ref={trigger}
        className={className}
        disabled={disabled}
        aria-disabled={creating.pending || undefined}
        aria-expanded={choices}
        onClick={() => {
          if (locked) return;
          setChoices(!choices);
          setDestination("default");
        }}
      >
        Choose article kind
      </button>
      {choices && (
        <form
          onSubmit={(event) => event.preventDefault()}
          className="article-choices"
          onKeyDown={(event) => {
            if (event.key === "Escape" && !event.nativeEvent.isComposing) {
              event.preventDefault();
              event.stopPropagation();
              closeChoices();
            }
          }}
        >
          <label>
            New article in
            <select
              ref={first}
              aria-label="New article in"
              value={destination}
              disabled={locked}
              onChange={(event) => setDestination(event.target.value)}
            >
              <option value="default">
                {inside === undefined
                  ? "Default folder for kind"
                  : "This folder"}
              </option>
              <option value="top">Wiki root</option>
              {state.kind === "ready" &&
                flatFolders(wikiTree(state.story).folders).map(
                  ({ folder, path }) => (
                    <option key={folder.id} value={`folder:${folder.id}`}>
                      {path}
                    </option>
                  ),
                )}
            </select>
          </label>
          <div className="article-kind-actions">
            {ARTICLE_KINDS.map(({ kind, label }) => (
              <button
                key={kind}
                type="button"
                className={className}
                disabled={locked}
                onClick={() => {
                  closeChoices();
                  onCreate?.();
                  void articles.create({
                    inside,
                    kind,
                    destination:
                      destination === "default"
                        ? undefined
                        : destination === "top"
                          ? null
                          : destination.slice(7),
                  });
                }}
              >
                New {label.toLowerCase()}
              </button>
            ))}
          </div>
          <button
            type="button"
            className={className}
            disabled={creating.pending}
            onClick={closeChoices}
          >
            Cancel
          </button>
        </form>
      )}
    </div>
  );
}

export function ArticleCreationProblem() {
  const { articles } = useServices();
  const state = useStore(articles.creation);
  return (
    <>
      {state.problem && (
        <p className="save-problem" role="alert">
          Article not opened. {state.problem}
        </p>
      )}
      {state.saved && !state.pending && (
        <p className="article-saved">
          Your article is saved.{" "}
          <button
            type="button"
            className="button"
            onClick={() => void articles.reopen()}
          >
            Open saved article
          </button>{" "}
          <button
            type="button"
            className="button"
            onClick={() => articles.dismissCreated()}
          >
            Dismiss
          </button>
        </p>
      )}
    </>
  );
}

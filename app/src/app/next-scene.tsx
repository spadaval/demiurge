/**
 * The end of a scene (DESIGN.md, What happens next). The last scene ends with
 * the list a story tree's page has: a field for what happens next, and ideas
 * when the writer asks. Pressing one is the next scene. Every other scene
 * ends with one line, the scene that follows it.
 */
import { ArrowRight, Feather, Plus, Sparkles, Square } from "lucide-react";
import { NodeApi } from "platejs";
import { useEditorSelector } from "platejs/react";
import { useId, useMemo, useRef } from "react";
import { activeStory } from "~/story/trash";
import type { DocumentSession } from "~/workspace/document-session";
import { worldTab } from "~/workspace/tabs";
import { useServices, useStore } from "./hooks";
import "./story-tree.css";

const icon = { size: 16, "aria-hidden": true } as const;

export function WhatNext({
  session,
  readOnly,
}: {
  session: DocumentSession;
  readOnly: boolean;
}) {
  const { bible, generation, workspace } = useServices();
  const reading = useStore(bible.state);
  const { documentId } = session;
  const writing = useStore(generation.active(documentId)) !== null;
  const blank = useEditorSelector(
    (editor) => editor.children.every((n) => NodeApi.string(n).trim() === ""),
    [],
  );
  const scenes = useMemo(
    () => (reading.kind === "ready" ? activeStory(reading.story).scenes : []),
    [reading],
  );
  const at = scenes.findIndex((s) => s.documentId === documentId);
  if (at === -1) return null;
  const next = scenes[at + 1];
  if (next)
    return (
      <nav className="what-next" aria-label="Next scene">
        <button
          type="button"
          className="tree-way"
          onClick={() =>
            workspace.commands.showTab(
              next.documentId ?? worldTab(`scene:${next.id}`),
            )
          }
        >
          <small>Next</small>
          <span>{next.title.trim() || "Untitled scene"}</span>
          <ArrowRight {...icon} />
        </button>
      </nav>
    );
  // Nothing follows a scene that has no text, or that is still arriving.
  if (readOnly || blank || writing) return null;
  return <NextIdeas documentId={documentId} />;
}

function NextIdeas({ documentId }: { documentId: string }) {
  const { whatNext, manuscript } = useServices();
  useStore(whatNext.state);
  const { typed, ideas, state, problem } = whatNext.of(documentId);
  const { pending } = useStore(manuscript.creation);
  const title = useId();
  const field = useRef<HTMLInputElement>(null);
  const asking = state === "asking";
  const write = (idea: string, opener: HTMLElement | null) =>
    void whatNext.write(documentId, idea, opener ?? undefined);
  return (
    <section className="what-next tree-next" aria-labelledby={title}>
      <h2 id={title} className="section-title">
        What happens next
      </h2>
      {ideas.length > 0 && (
        <ul aria-busy={asking || undefined}>
          {ideas.map((idea) => (
            <li key={idea}>
              <button
                type="button"
                className="tree-way"
                title="Write this scene now"
                aria-disabled={pending || undefined}
                onClick={(event) => write(idea, event.currentTarget)}
              >
                <Sparkles {...icon} />
                <span>{idea}</span>
                <ArrowRight {...icon} />
              </button>
            </li>
          ))}
        </ul>
      )}
      <form
        className="tree-add"
        onSubmit={(event) => {
          event.preventDefault();
          write(typed, field.current);
        }}
      >
        <Plus {...icon} />
        <input
          ref={field}
          aria-label="What happens next"
          placeholder="Say what happens…"
          autoComplete="off"
          value={typed}
          onChange={(event) => whatNext.type(documentId, event.target.value)}
        />
        <span className="tree-way-actions">
          {typed.trim() ? (
            <button
              type="submit"
              className="button button-primary button-small"
              title="Add this scene and write it (Enter)"
              aria-disabled={pending || undefined}
            >
              <Feather {...icon} />
              Write
            </button>
          ) : (
            <button
              type="button"
              className="button button-ghost button-small"
              title={
                asking
                  ? "Stop, and keep the ideas that came"
                  : "Ask the Brainstorm model for a few ideas"
              }
              onClick={() =>
                asking
                  ? whatNext.stop(documentId)
                  : void whatNext.suggest(documentId)
              }
            >
              {asking ? (
                <Square size={16} fill="currentColor" aria-hidden="true" />
              ) : (
                <Sparkles {...icon} />
              )}
              {asking
                ? "Stop"
                : ideas.length > 0
                  ? "Suggest others"
                  : "Suggest"}
            </button>
          )}
        </span>
      </form>
      <output className="visually-hidden">
        {asking
          ? "Thinking of ideas"
          : ideas.length > 0
            ? `${ideas.length} ideas`
            : ""}
      </output>
      {problem && (
        <p className="story-tree-note story-tree-problem" role="alert">
          {problem}
        </p>
      )}
    </section>
  );
}

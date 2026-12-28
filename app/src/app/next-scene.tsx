/**
 * The end of a scene (DESIGN.md, What happens next). The last scene ends with
 * the list a story tree's page has: a field for what happens next, and ideas
 * when the writer asks. Pressing one is the next scene. What is typed can say
 * more: a beat on each further line, and who is in it, read from the names. Every other scene
 * ends with one line, the scene that follows it.
 */
import {
  ArrowRight,
  Feather,
  Pencil,
  Plus,
  Sparkles,
  Square,
  UserPlus,
  X,
} from "lucide-react";
import { NodeApi } from "platejs";
import { useEditorSelector } from "platejs/react";
import { type KeyboardEvent, useId, useMemo, useRef } from "react";
import type { Story } from "~/story/story";
import { unusedSetUps } from "~/story/threads";
import { refLabel } from "~/story/touches";
import { activeStory } from "~/story/trash";
import type { DocumentSession } from "~/workspace/document-session";
import { worldTab } from "~/workspace/tabs";
import { useServices, useStore } from "./hooks";
import { MenuButton, type MenuItem } from "./menu";
import { SimulateButton } from "./simulation";
import {
  linkKey,
  linksOf,
  type NextLink,
  type NextScene,
  readPlan,
} from "./what-next";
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
  const story = useMemo(
    () => (reading.kind === "ready" ? activeStory(reading.story) : null),
    [reading],
  );
  if (!story) return null;
  const { scenes } = story;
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
  return <NextIdeas documentId={documentId} story={story} at={at} />;
}

function NextIdeas({
  documentId,
  story,
  at,
}: {
  documentId: string;
  story: Story;
  at: number;
}) {
  const { whatNext, manuscript } = useServices();
  useStore(whatNext.state);
  const next = whatNext.of(documentId);
  const { typed, ideas, state, problem } = next;
  const { pending } = useStore(manuscript.creation);
  const title = useId();
  const field = useRef<HTMLTextAreaElement>(null);
  const asking = state === "asking";
  const planned = typed.trim() !== "";
  const { beats } = readPlan(typed);
  const add = (how: "write" | "plan") =>
    void whatNext.add(documentId, how, field.current ?? undefined);
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key !== "Enter" || event.nativeEvent.isComposing) return;
    if (event.shiftKey || event.altKey) return;
    // A phone has no Shift to start a line with.
    if (
      !(event.ctrlKey || event.metaKey) &&
      window.matchMedia("(pointer: coarse)").matches
    )
      return;
    event.preventDefault();
    if (planned) add("write");
  };
  return (
    <section className="what-next tree-next" aria-labelledby={title}>
      <h2 id={title} className="section-title">
        What happens next
      </h2>
      {ideas.length > 0 && (
        <ul aria-busy={asking || undefined}>
          {ideas.map((idea) => (
            <li key={idea}>
              <div className="tree-way">
                <button
                  type="button"
                  className="tree-way-open"
                  title="Write this scene now"
                  aria-disabled={pending || undefined}
                  onClick={(event) =>
                    void whatNext.write(documentId, idea, event.currentTarget)
                  }
                >
                  <Sparkles {...icon} />
                  <span>{idea}</span>
                </button>
                {/* It would take the place of a plan of the writer's own. */}
                {(!planned || ideas.includes(typed)) && (
                  <span className="tree-way-actions">
                    <button
                      type="button"
                      className="icon-button"
                      aria-label={`Change first: ${idea}`}
                      title="Change it before it is written"
                      onClick={() => {
                        // Another plan, with none of the choices made for the last.
                        whatNext.type(documentId, "");
                        whatNext.type(documentId, idea);
                        field.current?.focus();
                      }}
                    >
                      <Pencil {...icon} />
                    </button>
                  </span>
                )}
                <ArrowRight {...icon} />
              </div>
            </li>
          ))}
        </ul>
      )}
      <form
        className="tree-add"
        onSubmit={(event) => {
          event.preventDefault();
          if (planned) add("write");
        }}
      >
        <Plus {...icon} />
        <textarea
          ref={field}
          rows={1}
          aria-label="What happens next"
          placeholder="Say what happens…"
          value={typed}
          onChange={(event) => whatNext.type(documentId, event.target.value)}
          onKeyDown={onKeyDown}
        />
        {!planned && (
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
            {asking ? "Stop" : ideas.length > 0 ? "Suggest others" : "Suggest"}
          </button>
        )}
        {!planned && <SimulateButton documentId={documentId} />}
        {planned && (
          <div className="next-plan">
            <Links documentId={documentId} story={story} at={at} next={next} />
            <p className="next-hint">
              {beats.length === 0
                ? "Each new line is a beat."
                : beats.length === 1
                  ? "1 beat"
                  : `${beats.length} beats`}
            </p>
            <SimulateButton documentId={documentId} />
            <button
              type="button"
              className="button button-ghost button-small"
              title="Add this scene without writing it, to go on planning"
              aria-disabled={pending || undefined}
              onClick={() => add("plan")}
            >
              Only add
            </button>
            <button
              type="submit"
              className="button button-primary button-small"
              title="Add this scene and write it (Enter)"
              aria-disabled={pending || undefined}
            >
              <Feather {...icon} />
              Write
            </button>
          </div>
        )}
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

/** Who is in the next scene and what it pays off: press one to take it out. */
function Links({
  documentId,
  story,
  at,
  next,
}: {
  documentId: string;
  story: Story;
  at: number;
  next: NextScene;
}) {
  const { whatNext } = useServices();
  const links = linksOf(story, next);
  const item = (link: NextLink): MenuItem => {
    const on = links.some((l) => linkKey(l) === linkKey(link));
    return {
      label: refLabel(story, link.ref),
      checked: on,
      run: () => whatNext.link(documentId, link, !on),
    };
  };
  const items = (): readonly MenuItem[] => {
    const people = story.actors.map(
      ({ id }): NextLink => ({ how: "in", ref: { kind: "actor", id } }),
    );
    const setUp = unusedSetUps(story, at).map(
      ({ ref }): NextLink => ({ how: "paysOff", ref }),
    );
    return [
      ...(people.length > 0
        ? [{ kind: "heading" as const, label: "Who is in it" }]
        : []),
      ...people.map(item),
      ...(setUp.length > 0
        ? [{ kind: "heading" as const, label: "Pays off" }]
        : []),
      ...setUp.map(item),
    ];
  };
  return (
    <div className="next-links">
      {links.map((link) => (
        <button
          key={linkKey(link)}
          type="button"
          className="next-link"
          aria-label={`Take out${link.how === "paysOff" ? ": pays off" : ""} ${refLabel(story, link.ref)}`}
          title={
            link.how === "in"
              ? "In the scene. Press to take them out."
              : "Set up earlier, and used here. Press to take it out."
          }
          onClick={() => whatNext.link(documentId, link, false)}
        >
          {link.how === "paysOff" && "Pays off "}
          {refLabel(story, link.ref)}
          <X size={12} aria-hidden="true" />
        </button>
      ))}
      {(story.actors.length > 0 || unusedSetUps(story, at).length > 0) && (
        <MenuButton
          label="Add who or what is in it"
          icon={UserPlus}
          items={items}
        />
      )}
    </div>
  );
}

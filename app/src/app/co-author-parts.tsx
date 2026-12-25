/** What a conversation or a message is about, named and shown as one chip. */
import { Globe, TextQuote } from "lucide-react";
import { useEffect, useState } from "react";
import { formatRef, parseRef } from "~/story/refs";
import type { Story } from "~/story/story";
import type { TopicScope } from "~/talk/records";
import { currentRef, scopeName, type TopicTarget } from "~/talk/scope";
import { SCRATCHPAD_TAB } from "~/workspace/tabs";
import { useServices, useStore } from "./hooks";
import { objectTab } from "./object-menus";
import { containerTab, worldTab } from "./tab-routes";
import { TabIcon } from "./view-icons";

export type Subject = TopicTarget | TopicScope;

/** The page of what a message is about; null for the world, or one gone. */
export function tabOfSubject(story: Story | null, of: Subject): string | null {
  if (of.kind === "world") return null;
  if (of.kind === "scratchpad") return SCRATCHPAD_TAB;
  if (story === null || scopeName(story, of).removed) return null;
  if (of.kind === "chapter") return containerTab("chapter", of.chapter);
  if (of.kind === "record") return worldTab(currentRef(story, of.ref));
  return objectTab({ kind: "scene", id: of.scene }, story);
}

/** `4.2 The Ferry`, `Passage in 4.2 The Ferry`, `Scratchpad`. */
export function subjectName(story: Story | null, of: Subject): string {
  if (of.kind === "world") return "The whole world";
  if (of.kind === "scratchpad")
    return "choice" in of && of.choice === "selection"
      ? "Words from the Scratchpad"
      : "Scratchpad";
  if (story === null) return "…";
  const { name, removed } = scopeName(story, of);
  return `${of.kind === "passage" ? "Passage in " : ""}${
    // One the story no longer has is known only by its ID.
    removed ? "something removed since" : name
  }`;
}

export function SubjectIcon({ of }: { of: Subject }) {
  const story = useStoryNow();
  const tab = tabOfSubject(story, of);
  if (of.kind === "passage") return <TextQuote size={16} aria-hidden="true" />;
  return tab === null ? (
    <Globe size={16} aria-hidden="true" />
  ) : (
    <TabIcon tab={tab} />
  );
}

export function useStoryNow(): Story | null {
  const { bible } = useServices();
  const state = useStore(bible.state);
  return state.kind === "ready" ? state.story : null;
}

/** What it is about, as a button that opens it. */
export function SubjectLink({ of }: { of: Subject }) {
  const { workspace } = useServices();
  const story = useStoryNow();
  const tab = tabOfSubject(story, of);
  const name = subjectName(story, of);
  const inside = (
    <>
      <SubjectIcon of={of} />
      <span>{name}</span>
    </>
  );
  return tab === null ? (
    <span className="subject-link">{inside}</span>
  ) : (
    <button
      type="button"
      className="subject-link"
      title={`Open ${name}`}
      onClick={() => workspace.commands.showTab(tab)}
    >
      {inside}
    </button>
  );
}

/** A passage's words, and whether the page still has them. */
export function PassageQuote({ scope }: { scope: TopicScope }) {
  const { talk } = useServices();
  const [stale, setStale] = useState(false);
  useEffect(() => {
    let current = true;
    void talk.passageStale(scope).then((value) => {
      if (current) setStale(value);
    });
    return () => {
      current = false;
    };
  }, [talk, scope]);
  const words =
    scope.kind === "passage"
      ? scope.quote
      : scope.kind === "scratchpad" && scope.choice === "selection"
        ? scope.excerpt
        : null;
  if (words === null) return null;
  return (
    <div className="quoted">
      <blockquote>{words}</blockquote>
      {stale && (
        <p className="quoted-stale">These words have changed on the page.</p>
      )}
    </div>
  );
}

/** The page of a thing a turn changed. */
export function tabOfThing(
  story: Story | null,
  { kind, id }: { readonly kind: string; readonly id: string },
): string | null {
  switch (kind) {
    case "document":
      return id;
    case "scene":
    case "book":
    case "chapter":
    case "folder":
    case "tree":
      return objectTab({ kind, id }, story);
    default: {
      const ref = parseRef(
        `${kind.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`)}:${id}`,
      );
      return ref.isOk() ? worldTab(formatRef(ref.value)) : null;
    }
  }
}

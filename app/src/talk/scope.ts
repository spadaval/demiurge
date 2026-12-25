import { activeStory } from "../story/trash";

/**
 * A topic's scope against the story bible: what the model is given for it
 * (an agent scope), whether the bible has it, and how the app names it.
 */

import { numberedScene } from "~/story/scene-numbers";
import type { AgentScope } from "../agent/context";
import { scratchpadScopeProblem } from "../agent/scope";
import type { JsonValue } from "../storage/types";
import { formatRef, parseRef } from "../story/refs";
import { type Ref, refExists, resolveRef, type Story } from "../story/story";
import { refLabel } from "../story/touches";
import { contentBlocks, passageSpans } from "./passage";
import type {
  PassageScope,
  Topic,
  TopicScope,
  TopicScopeKind,
  TopicSubjects,
} from "./records";

/**
 * The agent scope a topic's turns run in. A passage topic's model sees its
 * scene, and the passage is quoted in the topic's prompt.
 */
export function agentScope(scope: TopicScope): AgentScope {
  switch (scope.kind) {
    case "scratchpad":
      return structuredClone(scope);
    case "world":
      return { kind: "world" };
    case "chapter":
      return { kind: "chapter", chapter: scope.chapter };
    case "scene":
    case "passage":
      return { kind: "scene", scene: scope.scene };
    case "record":
      return { kind: "record", ref: scope.ref };
  }
}

/** The Label a scope kind is listed under in the rail. */
export const SCOPE_GROUPS: Record<TopicScopeKind, string> = {
  scratchpad: "Scratchpad",
  chapter: "Chapters",
  world: "World",
  scene: "Scenes",
  passage: "Passages",
  record: "Records",
};

/** A record kind as a scope line names it: `Drive`, `Open question`. */
const RECORD_KINDS: Record<Ref["kind"], string> = {
  actor: "Actor",
  drive: "Drive",
  fact: "Fact",
  readerQuestion: "Reader question",
  event: "Event",
  scene: "Scene",
  openQuestion: "Open question",
  candidate: "Candidate",
  version: "Version",
  knowledge: "Knowledge",
  object: "Object",
  entity: "World entity",
  count: "Count",
};

/** A scope as the app names it: its kind, then the thing itself. */
export type ScopeName = {
  /** `World`, `Scene`, `Passage`, `Drive`… */
  kind: string;
  /** `4.2 The Ferry`, `Ardelia wants the Ninefold`; empty for the world. */
  name: string;
  /** The bible no longer has the scene or record. */
  removed: boolean;
};

function sceneName(story: Story, scene: string): Omit<ScopeName, "kind"> {
  const found = story.scenes.find((s) => s.id === scene);
  return found === undefined
    ? { name: scene, removed: true }
    : { name: numberedScene(story, found), removed: false };
}

/** The same for the model, whose tools count scenes in telling order. */
function toldScope(story: Story, scope: TopicScope): string {
  if (scope.kind === "scene" || scope.kind === "passage") {
    const { scenes } = activeStory(story);
    const at = scenes.findIndex((s) => s.id === scope.scene);
    const kind = scope.kind === "scene" ? "Scene" : "Passage";
    return `${kind} ${at < 0 ? scope.scene : `${at + 1} ${scenes[at]?.title}`}`;
  }
  return scopeLine(story, scope).replace(" · ", " ");
}

/**
 * A record scope's ref as the story now names the record: a record folded
 * into another (`reconcileArticles` in `src/story/wiki.ts`) reads as the one
 * it went to. A ref that doesn't parse is returned as it is.
 */
export function currentRef(story: Story, text: string): string {
  const ref = parseRef(text);
  return ref.isOk() ? formatRef(resolveRef(story, ref.value)) : text;
}

export function scopeName(story: Story, scope: TopicScope): ScopeName {
  story = activeStory(story);
  switch (scope.kind) {
    case "scratchpad":
      return {
        kind: "Scratchpad",
        name:
          scope.choice === "selection"
            ? "Chosen selection"
            : "Whole page when chosen",
        removed: false,
      };
    case "chapter": {
      const chapter = story.chapters.find((c) => c.id === scope.chapter);
      return {
        kind: "Chapter",
        name: chapter?.title || (chapter ? "Untitled chapter" : scope.chapter),
        removed: chapter === undefined,
      };
    }
    case "world":
      return { kind: "World", name: "", removed: false };
    case "scene":
      return { kind: "Scene", ...sceneName(story, scope.scene) };
    case "passage":
      return { kind: "Passage", ...sceneName(story, scope.scene) };
    case "record": {
      const ref = parseRef(currentRef(story, scope.ref));
      if (ref.isErr())
        return { kind: "Record", name: scope.ref, removed: true };
      const exists = refExists(story, ref.value);
      const label = exists ? refLabel(story, ref.value) : "";
      return {
        kind: RECORD_KINDS[ref.value.kind],
        name: label === "" ? ref.value.id : label,
        removed: !exists,
      };
    }
  }
}

/** `Scene · 4.2 The Ferry`, `World`. */
export function scopeLine(story: Story, scope: TopicScope): string {
  const { kind, name } = scopeName(story, scope);
  return name === "" ? kind : `${kind} · ${name}`;
}

/**
 * Why `scope` can't start a topic in `story`, if it can't: a scene or record
 * the bible doesn't have.
 */
export function topicScopeProblem(
  story: Story,
  scope: TopicScope,
): string | undefined {
  story = activeStory(story);
  switch (scope.kind) {
    case "scratchpad":
      return scratchpadScopeProblem(scope);
    case "chapter":
      return story.chapters.some((c) => c.id === scope.chapter)
        ? undefined
        : `The story has no chapter ${scope.chapter}`;
    case "world":
      return undefined;
    case "scene":
    case "passage":
      if (scope.kind === "passage" && scope.quote.trim() === "") {
        return "A passage topic quotes the words it is about";
      }
      return story.scenes.some((s) => s.id === scope.scene)
        ? undefined
        : `The story has no scene ${scope.scene}`;
    case "record": {
      const ref = parseRef(currentRef(story, scope.ref));
      if (ref.isErr()) return ref.error;
      return refExists(story, ref.value)
        ? undefined
        : `The story has no ${scope.ref}`;
    }
  }
}

/** A compact navigation label, without splitting a Unicode grapheme. */
export function firstMessageTitle(message: string): string {
  const normalized = message.trim().replace(/\s+/gu, " ");
  const graphemes: string[] = [];
  const segments = new Intl.Segmenter(undefined, {
    granularity: "grapheme",
  }).segment(normalized);
  for (const part of segments) {
    if (graphemes.length === 72)
      return `${graphemes.slice(0, 71).join("").trimEnd()}…`;
    graphemes.push(part.segment);
  }
  return graphemes.join("");
}

/** Passage drafts live on their scene's durable discussion route. */
export function discussionSubject(scope: TopicScope): string {
  switch (scope.kind) {
    case "scratchpad":
      return "scratchpad";
    case "chapter":
      return `chapter:${scope.chapter}`;
    case "world":
      return "world";
    case "scene":
    case "passage":
      return `scene:${scope.scene}`;
    case "record":
      return scope.ref;
  }
}

/** The heading `topicPrompt` starts with. */
export const TOPIC_PROMPT_HEADING = "# This talk page";

/** What a topic adds to the agent's system prompt: what the page is about. */
export function topicPrompt(
  story: Story,
  title: string,
  scope: TopicScope,
): string {
  return topicPromptText(toldSubject(story, scope), title, scope);
}

const toldSubject = (story: Story, scope: TopicScope): string =>
  scope.kind === "world" ? "the story as a whole" : toldScope(story, scope);

/** What the model is told of a message that isn't about its topic's scope. */
export function messageSubjectLines(
  story: Story,
  about: TopicScope,
  topic: TopicScope,
): string[] {
  return [
    `This message is about ${toldSubject(story, about)}. The conversation as a whole is about ${toldSubject(story, topic)}.`,
    ...(about.kind === "passage"
      ? ["", "The passage it is about:", "", ...quoted(about.quote)]
      : []),
  ];
}

const quoted = (text: string): string[] =>
  text.split("\n").map((line) => `> ${line}`.trimEnd());

function topicPromptText(
  about: string,
  title: string,
  scope: TopicScope,
): string {
  const lines = [
    TOPIC_PROMPT_HEADING,
    "",
    `You are a participant on a talk page about ${about}. Its topic is "${title}". The writer started it to settle that question; keep to it. Your turns are signed as the model's and kept with the page.`,
  ];
  if (scope.kind === "passage") {
    lines.push(
      "",
      "The passage the topic is about:",
      "",
      ...quoted(scope.quote),
    );
  }
  return lines.join("\n");
}

/**
 * The last part `topicPrompt` wrote into `prompt` for a topic with `scope`,
 * under any title and scope name (a topic renamed, or a record renamed,
 * since): exactly the part, whatever follows it. It stands on its own
 * lines: at the start or after a newline, and at the end or before one.
 * Null when there is none.
 */
export function findTopicPrompt(
  prompt: string,
  scope: TopicScope,
): string | null {
  // Any title and scope name: a placeholder no prompt holds, then any line.
  const open = "\u0000";
  const literal = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const shape = literal(topicPromptText(open, open, scope))
    .split(literal(open))
    .join("[^\\n]*");
  const matches = [
    ...prompt.matchAll(new RegExp(`(?:^|\\n)(${shape})(?=\\n|$)`, "g")),
  ];
  return matches.at(-1)?.[1] ?? null;
}

/**
 * Whether a passage topic's anchor has gone stale in `content`, its scene's
 * document now: its words are no longer all there (`passageSpans`).
 */
export function passageStale(content: JsonValue, scope: PassageScope): boolean {
  return passageSpans(contentBlocks(content), scope) === null;
}

/** Whether two scopes are about the same thing, a passage's words included. */
export function sameScope(a: TopicScope, b: TopicScope): boolean {
  switch (a.kind) {
    case "scratchpad":
      return (
        b.kind === "scratchpad" &&
        a.choice === b.choice &&
        a.excerpt === b.excerpt
      );
    case "chapter":
      return b.kind === "chapter" && a.chapter === b.chapter;
    case "world":
      return b.kind === "world";
    case "scene":
      return b.kind === "scene" && a.scene === b.scene;
    case "passage":
      return (
        b.kind === "passage" &&
        a.scene === b.scene &&
        a.documentId === b.documentId &&
        a.blockId === b.blockId &&
        a.quote === b.quote &&
        (a.occurrence ?? 0) === (b.occurrence ?? 0) &&
        a.through === b.through
      );
    case "record":
      return b.kind === "record" && a.ref === b.ref;
  }
}

/**
 * What a Talk page is about, and what anchored topics are listed on: the
 * world (World Talk), a scene with its passages, or one bible record.
 */
export type TopicTarget =
  | { kind: "scratchpad" }
  | { kind: "chapter"; chapter: string }
  | { kind: "world" }
  | { kind: "scene"; scene: string }
  | { kind: "record"; ref: string };

/** The target a ref's Talk page is about: a scene's, else the record's. */
export function refTarget(ref: Ref): TopicTarget {
  return ref.kind === "scene"
    ? { kind: "scene", scene: ref.id }
    : { kind: "record", ref: formatRef(ref) };
}

/**
 * A target as a Talk page's tab names it: `world`, or the ref of the scene
 * or record (`scene:storm-night`, `actor:ardelia`).
 */
export function targetText(target: TopicTarget): string {
  switch (target.kind) {
    case "scratchpad":
      return "scratchpad";
    case "chapter":
      return `chapter:${target.chapter}`;
    case "world":
      return "world";
    case "scene":
      return formatRef({ kind: "scene", id: target.scene });
    case "record":
      return target.ref;
  }
}

/** The target `targetText` wrote, or null for text that names none. */
export function parseTarget(text: string): TopicTarget | null {
  if (text === "scratchpad") return { kind: "scratchpad" };
  if (text === "world") return { kind: "world" };
  if (text.startsWith("chapter:") && text.length > 8)
    return { kind: "chapter", chapter: text.slice(8) };
  const ref = parseRef(text);
  return ref.isOk() ? refTarget(ref.value) : null;
}

/** The scope of a new topic started on a target's Talk page. */
export function targetScope(target: TopicTarget): TopicScope | null {
  return target.kind === "scratchpad" ? null : target;
}

/**
 * Every topic about `target`, open or not, in the order given: the world's,
 * a scene's own and its passages', or a record's. A topic is about its own
 * scope, and about what any message in it is about (`createSubjectReader`). With
 * `story`, a topic on a record since folded into `target` is listed too.
 */
export function topicsOn(
  topics: readonly Topic[],
  subjects: TopicSubjects,
  target: TopicTarget,
  story?: Story,
): Topic[] {
  const current = (ref: string) =>
    story === undefined ? ref : currentRef(story, ref);
  const on = (scope: TopicScope): boolean => {
    switch (target.kind) {
      case "scratchpad":
        return scope.kind === "scratchpad";
      case "chapter":
        return scope.kind === "chapter" && scope.chapter === target.chapter;
      case "world":
        return scope.kind === "world";
      case "record":
        return (
          scope.kind === "record" && current(scope.ref) === current(target.ref)
        );
      case "scene":
        return (
          (scope.kind === "scene" || scope.kind === "passage") &&
          scope.scene === target.scene
        );
    }
  };
  return topics.filter(
    ({ id, scope }) => on(scope) || subjects.get(id)?.some(on),
  );
}

/** The open topics on `target` (`topicsOn`). */
export function openTopicsOn(
  topics: readonly Topic[],
  subjects: TopicSubjects,
  target: TopicTarget,
  story?: Story,
): Topic[] {
  return topicsOn(topics, subjects, target, story).filter(
    (topic) => topic.status === "open",
  );
}

/**
 * What a message to the co-author is sent with: the context of what it is
 * about, and what has gone to Trash since the last message.
 *
 * Trash takes something out of the story, and doesn't end a conversation
 * about it. When the subject itself is gone, or its passage was rewritten,
 * one line says so in place of its context, and the message still goes
 * (docs/rebuild/talk-pages.md, "Trash").
 */

import { errAsync, okAsync, type ResultAsync } from "neverthrow";
import {
  buildContextPacket,
  type ContextError,
  type ContextPacket,
} from "../agent/context";
import type { StorageAdapter } from "../storage/types";
import { parseRef } from "../story/refs";
import { loadStory } from "../story/store";
import { type Ref, refExists, resolveRef, type Story } from "../story/story";
import { activeStory } from "../story/trash";
import type { TopicScope } from "./records";
import {
  agentScope,
  messageSubjectLines,
  passageStale,
  sameScope,
  topicScopeProblem,
} from "./scope";

/** At most this many are named. */
const NAMED = 30;

/**
 * The context for a message about `subject`, in a topic about `scope`.
 * `before` is what was in Trash at the last message: null when that isn't
 * known, and undefined when there was none.
 */
export function turnContext(
  storage: StorageAdapter,
  scope: TopicScope,
  subject: TopicScope,
  before: readonly string[] | null | undefined,
): ResultAsync<ContextPacket, ContextError> {
  const own = !sameScope(scope, subject);
  const of = own ? "message" : "conversation";
  const title = `What this ${of} is about`;
  return loadStory(storage)
    .mapErr((error): ContextError => error)
    .andThen((story) =>
      subjectNow(storage, story, subject, of).andThen((became) =>
        (became === null
          ? buildContextPacket(storage, agentScope(subject)).map((packet) =>
              own
                ? {
                    ...packet,
                    sections: [
                      {
                        title,
                        lines: messageSubjectLines(story, subject, scope),
                      },
                      ...packet.sections,
                    ],
                  }
                : packet,
            )
          : okAsync<ContextPacket, ContextError>({
              scope: agentScope(subject),
              sources: [],
              sections: [{ title, lines: [became] }],
            })
        ).map((packet): ContextPacket => {
          const trash = (story.trash ?? []).map(
            ({ kind, id }) => `${kind}:${id}`,
          );
          const lines = trashLines(story, trash, before);
          return {
            ...packet,
            sections:
              lines === null ? packet.sections : [...packet.sections, lines],
            trash,
          };
        }),
      ),
    );
}

/** What became of the subject; null while it is as the topic has it. */
export function subjectNow(
  storage: StorageAdapter,
  story: Story,
  scope: TopicScope,
  of: "conversation" | "message" = "conversation",
): ResultAsync<string | null, ContextError> {
  if (scope.kind === "scratchpad") return okAsync(null);
  if (topicScopeProblem(activeStory(story), scope) !== undefined)
    return okAsync(goneLine(story, scope));
  if (scope.kind !== "passage") return okAsync(null);
  const scene = story.scenes.find(({ id }) => id === scope.scene);
  const rewritten = `The passage this ${of} quotes now says something else, or is gone from scene:${scope.scene}. Read the scene for what it says now.`;
  if (scene?.documentId !== scope.documentId) return okAsync(rewritten);
  return storage.documents
    .load(scope.documentId)
    .map((document) =>
      passageStale(document.content, scope) ? rewritten : null,
    )
    .orElse((error) =>
      error.kind === "not_found" ? okAsync(rewritten) : errAsync(error),
    );
}

function goneLine(story: Story, scope: TopicScope): string {
  const ref: Ref | null =
    scope.kind === "scene" || scope.kind === "passage"
      ? { kind: "scene", id: scope.scene }
      : scope.kind === "record"
        ? parseRef(scope.ref)
            .map((each) => resolveRef(story, each))
            .unwrapOr(null)
        : null;
  if (ref && refExists(story, ref))
    return `${nameOf(story, `${ref.kind}:${ref.id}`)} is in Trash, or was part of something that is. It is not in the story now. \`remove\` with \`restore\` brings back what is in Trash.`;
  const what =
    scope.kind === "chapter"
      ? `chapter:${scope.chapter}`
      : scope.kind === "record"
        ? scope.ref
        : scope.kind === "scene" || scope.kind === "passage"
          ? `scene:${scope.scene}`
          : "What it was about";
  return `${what} was deleted. It is no longer in the story.`;
}

function trashLines(
  story: Story,
  now: readonly string[],
  before: readonly string[] | null | undefined,
): { title: string; lines: string[] } | null {
  if (before === undefined) return null;
  if (before === null)
    return now.length === 0
      ? null
      : {
          title: "In Trash now, and so not in the story",
          lines: named(story, now),
        };
  const went = now.filter((ref) => !before.includes(ref));
  const back = before.filter((ref) => !now.includes(ref));
  const lines = [
    ...named(story, went).map((name) => `Went to Trash: ${name}`),
    ...named(story, back).map((name) => `No longer in Trash: ${name}`),
  ];
  return lines.length === 0
    ? null
    : { title: "Trash since the last message", lines };
}

const named = (story: Story, refs: readonly string[]): string[] => [
  ...refs.slice(0, NAMED).map((ref) => nameOf(story, ref)),
  ...(refs.length > NAMED ? [`…and ${refs.length - NAMED} more`] : []),
];

/** `Mara (actor:mara)`, or the ref alone when it has no name. */
function nameOf(story: Story, ref: string): string {
  const at = ref.indexOf(":");
  const kind = ref.slice(0, at);
  const id = ref.slice(at + 1);
  const name =
    kind === "scene"
      ? story.scenes.find((each) => each.id === id)?.title
      : [
          ...(kind === "actor" ? story.actors : []),
          ...(kind === "object" ? story.objects : []),
          ...(kind === "entity" ? story.entities : []),
        ].find((each) => each.id === id)?.name;
  return name ? `${name} (${ref})` : ref;
}

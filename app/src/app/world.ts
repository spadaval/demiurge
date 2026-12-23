import { errAsync } from "neverthrow";
import { mergeAliases } from "~/context/gather";
import type { EntryName } from "~/layers/model";
import { recordedAs } from "~/storage/origin";
import type { StorageAdapter } from "~/storage/types";
import { formatRef } from "~/story/refs";
import type { Article, Ref, Story } from "~/story/story";
import type { ArticleKind } from "~/story/wiki";
import { createConnectedStorage } from "~/workspace/connected-storage";
import type { CommandError, Workspace } from "~/workspace/workspace";
import {
  createWorldStore,
  type WorldError,
  type WorldStore,
} from "~/world/store";
import { activeStory } from "../story/trash";
import { describeCommandError } from "./environment";
import { kindHue } from "./kind-hue";

/**
 * The world store as the app uses it:
 * - Storage goes through the workspace's connection, so it follows reconnects
 *   (and a failure it sees triggers one), and writes are refused in a
 *   read-only tab.
 * - In a read-only tab every command fails with `read_only` before it reads
 *   or validates anything, so the refusal is the same whatever the command.
 * - Document titles change only through the workspace's rename command, the
 *   single writer of document records.
 */
export function createAppWorldStore(
  workspace: Workspace,
  /** Commands queue by adapter, so the app gives every store the same one. */
  storage: StorageAdapter = createConnectedStorage(
    workspace.connection,
    workspace.readOnly,
  ),
): WorldStore {
  const store = createWorldStore(
    recordedAs(storage, { who: "writer", label: "editFacts" }),
    {
      renameDocument: (documentId, title) =>
        workspace.commands
          .renameDocument(documentId, title)
          .mapErr((error) => toWorldError(documentId, error)),
    },
  );
  if (!workspace.readOnly) return store;
  return {
    ...store,
    execute: (command) =>
      errAsync({
        kind: "read_only",
        operation: "save",
        collection: "worldEntries",
        id: command.payload.documentId,
      }),
  };
}

function toWorldError(documentId: string, error: CommandError): WorldError {
  switch (error.kind) {
    case "not_found":
    case "failure":
      return error;
    case "read_only":
      return {
        kind: "read_only",
        operation: "save",
        collection: "documents",
        id: documentId,
      };
    default:
      return {
        kind: "document_write_failed",
        documentId,
        reason: describeCommandError(error),
      };
  }
}

/** Each legacy entry's aliases, by its document. */
export type LegacyAliases = ReadonlyMap<string, readonly string[]>;

/**
 * Migrated articles keep their legacy names through the linked document.
 * Only the bible's authored aliases can change, so load legacy names once
 * when opening a world. If unavailable, the bible's names still mark.
 */
export async function loadLegacyAliases(
  world: WorldStore,
): Promise<LegacyAliases> {
  const facts = await world.facts();
  if (facts.isErr()) return new Map();
  return new Map(
    facts.value.flatMap(({ documentId, facts }) =>
      facts.kind === "scene" || facts.aliases.length === 0
        ? []
        : [[documentId, facts.aliases] as const],
    ),
  );
}

/**
 * Names the prose may use for the World Wiki's articles: each actor's,
 * object's and entity's name, authored aliases and aliases of the document it
 * links. A mention is keyed by the article's document, or by its ref while
 * it has none, so a document doesn't mention itself.
 */
export function entryNames(
  story: Story,
  aliases: LegacyAliases = new Map(),
): EntryName[] {
  story = activeStory(story);
  const named = (
    kind: "actor" | "object" | "entity",
    records: readonly (Article & { id: string; name: string })[],
  ) =>
    records.flatMap(({ id, name, documentId, aliases: authored }) => {
      const ref = formatRef({ kind, id });
      const entryId = documentId ?? ref;
      const known = articleKindOf(story, { kind, id });
      const hue = known ? kindHue(known) : "currentColor";
      const others =
        documentId === undefined ? [] : (aliases.get(documentId) ?? []);
      return [name, ...mergeAliases(others, authored ?? [], name)].map(
        (alias) => ({ entryId, name: alias, ref, hue }),
      );
    });
  return [
    ...named("actor", story.actors),
    ...named("object", story.objects),
    ...named("entity", story.entities),
  ];
}

/** What an article is about: a person, a place, an object and so on. */
export function articleKindOf(story: Story, ref: Ref): ArticleKind | undefined {
  switch (ref.kind) {
    case "actor":
      return story.actors.find((a) => a.id === ref.id)?.kind ?? "person";
    case "entity":
      return story.entities.find((e) => e.id === ref.id)?.kind;
    case "object":
      return "object";
    default:
      return undefined;
  }
}

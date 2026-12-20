import type { Story, WikiFolder } from "~/story/story";
import {
  type ArticleKind,
  defaultFolder,
  type WikiTreeFolder,
} from "~/story/wiki";

/** The kinds a new article can have, in the order `+ Article` offers them. */
export const ARTICLE_KINDS: readonly { kind: ArticleKind; label: string }[] = [
  { kind: "person", label: "Person" },
  { kind: "organization", label: "Organization" },
  { kind: "place", label: "Place" },
  { kind: "culture", label: "Culture" },
  { kind: "magic_system", label: "Magic system" },
  { kind: "technology", label: "Technology" },
  { kind: "natural_law", label: "Natural law" },
  { kind: "species", label: "Species" },
  { kind: "object", label: "Object" },
  { kind: "note", label: "Note" },
];

export type Destination = {
  folder: WikiFolder;
  path: string;
  ancestors: string[];
};

export function flatFolders(
  folders: readonly WikiTreeFolder[],
  ancestors: string[] = [],
  prefix = "",
): Destination[] {
  return folders.flatMap(({ folder, folders }) => {
    const path = prefix + folder.name;
    return [
      { folder, path, ancestors },
      ...flatFolders(folders, [...ancestors, folder.id], `${path} / `),
    ];
  });
}

export function suggestedKind(
  story: Story,
  folders: Destination[],
  inside: string,
): ArticleKind {
  const ancestors =
    folders.find((f) => f.folder.id === inside)?.ancestors ?? [];
  for (const id of [inside, ...ancestors.slice().reverse()]) {
    const explicit = story.folders.find((f) => f.id === id)?.defaultKind;
    if (explicit) return explicit;
    const match = ARTICLE_KINDS.find(
      (k) => defaultFolder(story, k.kind) === id,
    );
    if (match) return match.kind;
  }
  return "note";
}

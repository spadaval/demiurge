/** Optional authored metadata. Physical storage/sync timestamps live elsewhere. */
import { err, ok, type Result } from "neverthrow";

export type AuthoredTimes = { createdAt?: number; updatedAt?: number };
export type CraftMetadata = {
  summary?: string;
  genre?: string;
  style?: string;
  tense?: string;
  pov?: string;
  eraNotes?: string;
};
export type ArticleMetadata = {
  summary?: string;
  /** Authored names, never Story.aliases' record-ID redirects. */
  aliases?: string[];
  tags?: string[];
  status?: string;
};
export type SceneMetadata = { tags?: string[]; status?: string };
export type FolderMetadata = {
  description?: string;
  defaultKind?: (typeof ARTICLE_KINDS)[number];
};
export type MetadataPatch<T> = { [K in keyof T]?: T[K] | null };

type Field = "string" | "strings" | "time" | "kind";
export const TIME_FIELDS = { createdAt: "time", updatedAt: "time" } as const;
export const CRAFT_FIELDS = {
  summary: "string",
  genre: "string",
  style: "string",
  tense: "string",
  pov: "string",
  eraNotes: "string",
} as const;
export const SCENE_FIELDS = { tags: "strings", status: "string" } as const;
export const ARTICLE_FIELDS = {
  summary: "string",
  aliases: "strings",
  ...SCENE_FIELDS,
} as const;
export const FOLDER_FIELDS = {
  description: "string",
  defaultKind: "kind",
} as const;
export const ARTICLE_KINDS = [
  "person",
  "organization",
  "object",
  "place",
  "culture",
  "magic_system",
  "technology",
  "natural_law",
  "species",
  "note",
] as const;

/** Validate just these optional fields; the owning record checks its other keys. */
export function readMetadata<T>(
  value: Record<string, unknown>,
  at: string,
  fields: Record<string, Field>,
): Result<T, string> {
  const kept: Record<string, unknown> = {};
  for (const [key, field] of Object.entries(fields)) {
    const v = value[key];
    if (v === undefined) continue;
    const valid =
      field === "time"
        ? typeof v === "number" && Number.isFinite(v) && v >= 0
        : field === "strings"
          ? Array.isArray(v) && v.every((s) => typeof s === "string")
          : typeof v === "string" &&
            (field !== "kind" || ARTICLE_KINDS.some((k) => k === v));
    if (!valid)
      return err(
        `${at}.${key} must be ${field === "time" ? "a nonnegative finite timestamp" : field === "strings" ? "a list of strings" : field === "kind" ? "an article kind" : "a string"}`,
      );
    kept[key] = v;
  }
  // Every retained key was validated above against the owning metadata schema.
  return ok(kept as T);
}

/** Omission keeps a field; null clears it. No trimming or inferred defaults. */
export function patchMetadata<T extends object>(record: T, patch: object): T {
  const next = { ...record };
  for (const [key, value] of Object.entries(patch)) {
    if (value === undefined) continue;
    if (value === null) Reflect.deleteProperty(next, key);
    else Reflect.set(next, key, value);
  }
  return next;
}

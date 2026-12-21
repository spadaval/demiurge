/** Find uses the one workspace writing view; queries perform no I/O. */
import type { BlockRange } from "~/content/projections";
import {
  FindText,
  FindTextUnavailable,
  fold,
  supportsFindText,
  type Extract as TextExtract,
  type TextMatch,
} from "~/find/text";
import type { SavedPage } from "~/manuscript/saved-view";
import type { Writing, WritingPage, WritingState } from "./writing";

export type FindTarget = {
  readonly kind:
    | Exclude<SavedPage["kind"], "article">
    | "actor"
    | "object"
    | "entity";
  readonly id: string;
  readonly documentId?: string;
};
export interface FindHit {
  readonly key: string;
  readonly target: FindTarget;
  readonly title: string;
  readonly location: string;
  readonly label: string;
  readonly field: "name" | "alias" | "synopsis" | "summary" | "body";
  readonly rank: 0 | 1 | 2;
  readonly extract: TextExtract;
  /** UTF-16 offsets in the original matching field, before excerpting. */
  readonly match: TextMatch;
  /** Navigation hint only. Opening must not expose the mapped raw range. */
  readonly block: BlockRange | null;
}
export type FindResults =
  | { readonly kind: "blank"; readonly hits: readonly [] }
  | {
      readonly kind: "unavailable";
      readonly hits: readonly [];
      readonly message: string;
    }
  | {
      readonly kind: "ready";
      readonly scope: string;
      readonly saved: boolean;
      readonly status: "saved" | "unsaved" | "failed";
      readonly complete: boolean;
      readonly problems: Extract<WritingState, { kind: "ready" }>["problems"];
      readonly affected: readonly {
        key: string;
        title: string;
        checking: boolean;
      }[];
      readonly hits: readonly FindHit[];
      readonly total: number;
      readonly next: number | null;
    };
const targetOf = (page: SavedPage): FindTarget => ({
  kind: page.kind === "article" ? page.ref.kind : page.kind,
  id: page.kind === "article" ? page.ref.id : page.id,
  ...("body" in page && page.body.kind === "ready"
    ? { documentId: page.body.documentId }
    : {}),
});
const keyOf = (page: SavedPage) => {
  const target = targetOf(page);
  return JSON.stringify([target.kind, target.id]);
};
// Compare permitted metadata and ownership, never timestamps or raw editor text.
const signature = (page: WritingPage) =>
  JSON.stringify({
    target: targetOf(page.page),
    body: "body" in page.page ? page.page.body.kind : null,
    index: page.page.kind === "scene" ? page.page.index : null,
    book: "bookId" in page.page ? page.page.bookId : null,
    chapter: "chapterId" in page.page ? page.page.chapterId : null,
    folder:
      page.page.kind === "article"
        ? page.page.folderId
        : page.page.kind === "folder"
          ? page.page.parentId
          : null,
    aliases: page.page.kind === "article" ? page.page.aliases : [],
    metadata: page.metadata,
    incomplete: page.incomplete,
    checking: page.checking,
  });

function locationOf(
  page: SavedPage,
  order: number,
  pages: readonly WritingPage[],
  positions = new Map(pages.map((p, i) => [keyOf(p.page), i])),
) {
  const ordinal = (kind: SavedPage["kind"], through: number) =>
    pages.slice(0, through + 1).filter((p) => p.page.kind === kind).length;
  const parent = (
    kind: "book" | "chapter" | "folder",
    id: string | undefined,
  ) => {
    if (!id) return "";
    const index = positions.get(JSON.stringify([kind, id]));
    const owner = index === undefined ? undefined : pages[index];
    return owner
      ? `${kind} ${ordinal(kind, index ?? 0)}: ${owner.metadata.names[0] || "Untitled"}`
      : `${kind} unavailable`;
  };
  const prefix =
    page.kind === "scene"
      ? `Scene ${page.index + 1}`
      : page.kind === "article"
        ? `Wiki ${page.articleKind} ${ordinal("article", order)}`
        : `${page.kind[0]?.toUpperCase()}${page.kind.slice(1)} ${ordinal(page.kind, order)}`;
  return [
    prefix,
    "bookId" in page ? parent("book", page.bookId) : "",
    "chapterId" in page ? parent("chapter", page.chapterId) : "",
    page.kind === "article"
      ? parent("folder", page.folderId)
      : page.kind === "folder"
        ? parent("folder", page.parentId ?? undefined)
        : "",
  ]
    .filter(Boolean)
    .join(" · ");
}

export function createFind(writing: Writing) {
  let cachedState: WritingState | null = null;
  let names = new Map<string, FindText>();
  const bodies = new WeakMap<object, FindText>();
  const issued = new WeakMap<
    FindHit,
    {
      scope: string;
      signature: string;
      text: string | null;
      location: string;
      key: string;
      target: FindTarget;
    }
  >();
  const compiled = (text: string) => {
    let value = names.get(text);
    if (!value) {
      value = new FindText(text);
      names.set(text, value);
    }
    return value;
  };
  const current = (hit: FindHit) => {
    const expected = issued.get(hit);
    const state = writing.state.get();
    if (!expected || state.kind !== "ready" || expected.scope !== state.scope)
      return false;
    const page = state.pages.find((p) => keyOf(p.page) === expected.key);
    return (
      !!page &&
      !page.checking &&
      signature(page) === expected.signature &&
      (page.projection?.plain.text ?? null) === expected.text &&
      locationOf(page.page, state.pages.indexOf(page), state.pages) ===
        expected.location
    );
  };
  return {
    /** Subscribe here and rerun the current query/pagination when it changes. */
    state: writing.state,
    refresh: writing.refresh,
    search(
      query: string,
      { offset = 0, limit = 50 }: { offset?: number; limit?: number } = {},
    ): FindResults {
      if (!query.trim()) return { kind: "blank", hits: [] };
      const state = writing.state.get();
      if (state !== cachedState) {
        cachedState = state;
        names = new Map();
      }
      if (state.kind !== "ready")
        return {
          kind: "unavailable",
          hits: [],
          message:
            state.kind === "error"
              ? state.message
              : "Checking current writing. Search again when it is ready.",
        };
      if (!supportsFindText())
        return {
          kind: "unavailable",
          hits: [],
          message:
            "Find needs Unicode text segmentation. Use a current browser to search this writing.",
        };
      try {
        const normalized = fold(query);
        const positions = new Map(
          state.pages.map((p, i) => [keyOf(p.page), i]),
        );
        type Field = { field: FindHit["field"]; text: FindText; name: boolean };
        const found: {
          page: WritingPage;
          field: Field;
          rank: 0 | 1 | 2;
          order: number;
        }[] = [];
        state.pages.forEach((page, order) => {
          const fields: {
            field: FindHit["field"];
            text: FindText;
            name: boolean;
          }[] = page.metadata.names.map((name) => ({
            field: "name",
            text: compiled(name),
            name: true,
          }));
          if (page.page.kind === "article")
            for (const alias of page.page.aliases)
              fields.push({
                field: "alias",
                text: compiled(alias),
                name: true,
              });
          if (page.metadata.detail)
            fields.push({
              field: page.page.kind === "article" ? "summary" : "synopsis",
              text: compiled(page.metadata.detail),
              name: false,
            });
          if (page.projection) {
            let text = bodies.get(page.projection);
            if (!text) {
              text = new FindText(page.projection.plain.text);
              bodies.set(page.projection, text);
            }
            fields.push({ field: "body", text, name: false });
          }
          let best: {
            field: (typeof fields)[number];
            rank: 0 | 1 | 2;
          } | null = null;
          for (const field of fields) {
            const rank = field.name
              ? field.text.folded === normalized
                ? 0
                : 1
              : 2;
            if (best && best.rank <= rank) continue;
            // Ranking needs only the folded substring. Mapping offsets back
            // through Unicode normalization is for the visible page below.
            if (field.text.folded.includes(normalized)) best = { field, rank };
          }
          if (!best) return;
          found.push({ page, ...best, order });
        });
        found.sort((a, b) => a.rank - b.rank || a.order - b.order);
        const start = Number.isFinite(offset)
          ? Math.max(0, Math.floor(offset))
          : 0;
        const size = Number.isFinite(limit)
          ? Math.max(1, Math.min(100, Math.floor(limit)))
          : 50;
        return {
          kind: "ready",
          scope: state.scope,
          saved: state.saved,
          status:
            state.status === "failed" ||
            state.pages.some((p) => p.metadata.status === "failed")
              ? "failed"
              : state.status === "unsaved" ||
                  state.pages.some((p) => p.metadata.status === "unsaved")
                ? "unsaved"
                : "saved",
          complete: state.searchComplete,
          problems: state.problems,
          affected: state.pages
            .filter((p) => p.incomplete)
            .map((p) => ({
              key: keyOf(p.page),
              title: p.metadata.names[0] || "Untitled",
              checking: p.checking,
            })),
          hits: found
            .slice(start, start + size)
            .map(({ page, field, rank, order }) => {
              const match = field.text.first(normalized);
              if (!match) throw new Error("Ranked Find field lost its match");
              const title = page.metadata.names[0] || "Untitled";
              const where = locationOf(
                page.page,
                order,
                state.pages,
                positions,
              );
              const hit: FindHit = {
                key: keyOf(page.page),
                target: targetOf(page.page),
                title,
                location: where,
                label: `${title} · ${where}`,
                field: field.field,
                rank,
                match,
                extract: field.text.extract(match, normalized),
                block:
                  field.field === "body"
                    ? (page.projection?.plain.map.toBlockRange(
                        match.start,
                        match.end,
                      ) ?? null)
                    : null,
              };
              Object.freeze(hit.target);
              Object.freeze(hit.match);
              for (const range of hit.extract.matches) Object.freeze(range);
              Object.freeze(hit.extract.matches);
              Object.freeze(hit.extract);
              if (hit.block) Object.freeze(hit.block);
              Object.freeze(hit);
              issued.set(hit, {
                key: hit.key,
                target: hit.target,
                scope: state.scope,
                signature: signature(page),
                location: where,
                text: page.projection?.plain.text ?? null,
              });
              return hit;
            }),
          total: found.length,
          next: start + size < found.length ? start + size : null,
        };
      } catch (error) {
        if (!(error instanceof FindTextUnavailable)) throw error;
        return {
          kind: "unavailable",
          hits: [],
          message:
            "Find needs working Unicode text segmentation. Use a current browser to search this writing.",
        };
      }
    },
    /** Ownership is reread at activation, then handoff has no asynchronous gap. */
    async activate(
      hit: FindHit,
      open: (target: FindTarget, hit: FindHit) => void,
    ): Promise<boolean> {
      if (!current(hit)) return false;
      await writing.refresh();
      if (!current(hit)) return false;
      // Routing comes from the private issued record, never caller-owned fields.
      const expected = issued.get(hit);
      if (!expected) return false;
      open(expected.target, hit);
      return true;
    },
  };
}
export type Find = ReturnType<typeof createFind>;

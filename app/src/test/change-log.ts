/** Test helpers that read a world's change log as short lists. */
import type { HistoryChange, HistoryQuery } from "~/storage/change-log";
import type { JsonValue, StorageAdapter } from "~/storage/types";

/** The changes a query finds, oldest first. */
export async function changesOf(
  storage: StorageAdapter,
  query: HistoryQuery = {},
): Promise<HistoryChange[]> {
  const page = (
    await storage.history.changes({ limit: 500, ...query })
  )._unsafeUnwrap();
  return page.changes.slice().reverse();
}

/** The same as `who label`, or `who` for a change without a label. */
export const namesOf = async (storage: StorageAdapter, query?: HistoryQuery) =>
  (await changesOf(storage, query)).map(({ who, label }) =>
    label === null ? who : `${who} ${label}`,
  );

const words = (node: JsonValue | undefined): string =>
  typeof node !== "object" || node === null
    ? ""
    : Array.isArray(node)
      ? node.map(words).join("")
      : typeof node.text === "string"
        ? node.text
        : words(node.children);

/**
 * What each write left block `block` saying, as `who: text`, in the order the
 * writes were made; `who: -` where it was taken out.
 */
export async function blockHistory(
  storage: StorageAdapter,
  document: string,
  block: string,
): Promise<string[]> {
  const changes = await changesOf(storage, { document, block });
  const who = new Map(changes.map((change) => [change.id, change.who]));
  const entries = (
    await storage.history.log({ limit: 10_000 })
  )._unsafeUnwrap();
  return entries.flatMap((entry) =>
    entry.records
      .filter(({ key }) => key === document)
      .flatMap(({ parts }) => parts)
      .filter(({ part }) => part === `block:${block}`)
      .map(
        ({ after }) =>
          `${who.get(entry.change)}: ${after === undefined ? "-" : words(after)}`,
      ),
  );
}

/**
 * The links in `storage`'s log that lead to nothing. Entries are permanent, so
 * a link must name something the same world stores.
 */
export async function brokenLinks(storage: StorageAdapter): Promise<string[]> {
  const broken: string[] = [];
  for (const { id, why } of await changesOf(storage)) {
    if (
      why.request !== undefined &&
      (await storage.requests.load(why.request)).isErr()
    )
      broken.push(`${id}: request ${why.request}`);
    if (
      why.session !== undefined &&
      !(await storage.agentRecords.listForSession(why.session))._unsafeUnwrap()
        .length
    )
      broken.push(`${id}: session ${why.session}`);
    if (
      why.topic !== undefined &&
      !(await storage.talkRecords.list())
        ._unsafeUnwrap()
        .some(({ topicId }) => topicId === why.topic)
    )
      broken.push(`${id}: topic ${why.topic}`);
  }
  return broken;
}

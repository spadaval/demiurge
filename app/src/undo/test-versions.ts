/** Versions of a small world in storage, for the tests that join them. */
import type { ResultAsync } from "neverthrow";
import type { WorldState } from "../storage/change-log";
import { recordedAs } from "../storage/origin";
import { TRIAL_STORAGES } from "../storage/trial-storage";
import type { StorageAdapter } from "../storage/types";
import { writesBetween } from "../sync/combine/stored-trial";
import {
  baseWorld,
  edited,
  type Json,
  paragraph,
  sceneRecord,
} from "../sync/combine/trial-world";
import { type World, worldOf } from "../sync/combine/world";
import { listConflicts, settleConflict } from "../sync/conflicts";
import { mergeVersion } from "./merge";
import { undoChange } from "./undo";

export async function value<T, E>(result: ResultAsync<T, E>): Promise<T> {
  return (await result)._unsafeUnwrap();
}

let clock = 100;
/** A later time than any before. */
export const tick = () => clock++;
export type Edit = (world: World, at: number) => World;

export class Versions {
  constructor(readonly storage: StorageAdapter) {}

  static async start(storage?: StorageAdapter, from = baseWorld()) {
    const it = new Versions(storage ?? (await TRIAL_STORAGES.IndexedDB.open()));
    if (!storage) await value(it.storage.batch(writesBetween(new Map(), from)));
    await it.fork("v");
    return it;
  }

  /** Starts a version from the open one. */
  async fork(id: string) {
    const { version } = await value(this.storage.sync.place());
    await value(
      this.storage.versions.create({ id, name: id, from: { version } }),
    );
  }

  async open(id: string) {
    const { device, last, version } = await value(this.storage.sync.place());
    if (version !== id)
      await value(
        this.storage.versions.open(id, { device, seq: last, version }),
      );
  }

  async state(id: string): Promise<WorldState> {
    const state = await value(this.storage.versions.state(id));
    if (!state) throw new Error("no such version");
    return state;
  }

  /** Writes in version `id`, as one change. Gives its place in the log. */
  async write(id: string, ...edits: Edit[]): Promise<number> {
    await this.open(id);
    const before = worldOf(await this.state(id));
    const next = edits.reduce((world, edit) => edit(world, tick()), before);
    await value(
      recordedAs(this.storage, { who: "writer" }).batch(
        writesBetween(before, next),
      ),
    );
    return (await value(this.storage.sync.place())).last;
  }

  /** Brings `from`'s changes into `into`. */
  async merge(from: string, into: string) {
    await this.open(into);
    return value(mergeVersion(this.storage, from));
  }

  async undo(id: string, change: string | null) {
    await this.open(id);
    return value(undoChange(this.storage, change as string));
  }

  /** The paragraphs of a document, as "b1: words". */
  async says(id: string, document = "d1"): Promise<string[]> {
    const { documents } = await this.state(id);
    const content = documents.find((d) => d.id === document)?.content;
    return ((content ?? []) as Json[]).flatMap((block) =>
      block.type === "ai_segment"
        ? (block.children as Json[]).map(wordsOf)
        : [wordsOf(block)],
    );
  }

  /** The open conflicts of `id`: where, what is there, and the other texts. */
  async listed(id: string) {
    await this.open(id);
    return (await value(listConflicts(this.storage))).map(
      ({ conflict, now }) => [
        [conflict.key, conflict.unit].filter(Boolean).join(" "),
        wordsIn(now),
        ...conflict.texts.map(wordsIn),
      ],
    );
  }

  /** Whether `id` has a text, in place or listed in an open conflict. */
  async has(id: string, text: string): Promise<boolean> {
    const found = [await this.says(id), await this.says(id, "d2")];
    return JSON.stringify([found, await this.listed(id)]).includes(`‹${text}›`);
  }

  /** Takes the first listed text of the one conflict, or keeps what is there. */
  async settle(id: string, take: boolean) {
    await this.open(id);
    const [open] = await value(listConflicts(this.storage));
    if (!open) throw new Error("no conflict");
    const text = take ? (open.conflict.texts[0] ?? null) : null;
    return value(settleConflict(this.storage, open.conflict, text));
  }

  async bases() {
    const { versions } = await value(this.storage.versions.list());
    return versions.find(({ id }) => id === "v")?.bases ?? [];
  }
}

export const wordsIn = (said: unknown) =>
  JSON.stringify(said)
    .match(/‹[^›]+›/g)
    ?.join("") ?? ("gone" in (said as object) ? "deleted" : "there");
export const wordsOf = (block: Json) => `${block.id}: ${wordsIn(block)}`;

export const content =
  (change: (blocks: Json[]) => Json[], id = "d1"): Edit =>
  (world, at) =>
    edited(world, "documents", id, at, (record) => ({
      ...record,
      content: change(record.content as Json[]),
      updatedAt: at,
    }));
export const say = (id: string, text: string) =>
  content((blocks) =>
    blocks.map((b) => (b.id === id ? paragraph(id, `‹${text}›`) : b)),
  );
export const cut = (id: string) =>
  content((blocks) => blocks.filter((block) => block.id !== id));
export const add = (id: string, text: string) =>
  content((blocks) => [...blocks, paragraph(id, `‹${text}›`)]);
export const cutDocument =
  (id: string): Edit =>
  (world, at) =>
    edited(world, "documents", id, at, () => undefined);
export const addScene =
  (id: string): Edit =>
  (world, at) =>
    edited(
      edited(world, "storyRecords", `scene/${id}`, at, () => ({
        ...sceneRecord(id),
      })),
      "storyRecords",
      "sceneOrder",
      at,
      (record) => ({ ...record, data: [...(record.data as string[]), id] }),
    );

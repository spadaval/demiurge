/**
 * The part of `scripts/measure-sync.ts` that runs in the browser: writes a
 * day of the heavy year with a sync after every save, then opens the world
 * on a second device, through the app's own client and storage.
 */
import type { ResultAsync } from "neverthrow";
import { canonicalJson } from "~/storage/canonical";
import { openIndexedDbStorage } from "~/storage/indexeddb";
import type { StorageAdapter } from "~/storage/types";
import {
  fetchLog,
  listWorlds,
  openWorld,
  syncWorld,
  turnOn,
} from "~/sync/client";
import { createFetchTransport } from "~/sync/transport";
import { writeDay } from "../measure-history/page";

const transport = createFetchTransport({
  fetch: (url, init) => fetch(url, init),
});

const value = async <T, E>(result: ResultAsync<T, E>): Promise<T> => {
  const settled = await result;
  if (settled.isErr()) throw new Error(JSON.stringify(settled.error));
  return settled.value;
};

/** Tells the server which part of the measurement its requests are for. */
const phase = (name: string) => fetch(`/phase/${name}`, { method: "POST" });

const time = async (work: () => Promise<unknown>) => {
  const started = performance.now();
  await work();
  return performance.now() - started;
};

export interface SyncDay {
  readonly saves: number;
  /** Milliseconds each sync after a save took. */
  readonly syncs: number[];
  readonly upload: number;
  readonly records: number;
  readonly log: number;
}

async function syncDay(
  day: number,
  words: readonly string[],
): Promise<SyncDay> {
  const syncs: number[] = [];
  let upload = 0;
  const sync = (storage: StorageAdapter) =>
    time(() => value(syncWorld({ storage, transport })));
  const { saves } = await writeDay(
    day,
    words,
    async (storage) => {
      await phase("upload");
      upload = await time(() =>
        value(turnOn({ storage, transport, name: "Year" })),
      );
      await phase("day");
    },
    async (storage) => {
      syncs.push(await sync(storage));
    },
  );
  // The day's last story records were saved after its last scene.
  const laptop = await value(openIndexedDbStorage({ name: `year-${day}` }));
  await sync(laptop);

  await phase("records");
  const phone = await value(openIndexedDbStorage({ name: "phone" }));
  const [world] = await value(listWorlds(transport));
  const connection = { storage: phone, transport };
  const records = await time(() =>
    value(openWorld({ ...connection, world: world?.world ?? "" })),
  );
  await phase("log");
  const log = await time(() => value(fetchLog(connection)));
  // Snapshots stay on the device that made them.
  const held = async (storage: StorageAdapter) =>
    canonicalJson({ ...(await value(storage.dump())), snapshots: [] });
  if ((await held(phone)) !== (await held(laptop)))
    throw new Error("The devices hold different worlds");
  laptop.close();
  phone.close();
  return { saves, syncs, upload, records, log };
}

Object.assign(window, { measured: { syncDay } });

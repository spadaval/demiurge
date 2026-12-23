/** Worlds as older builds left them, from `src/storage/fixtures/`. */
import { IDBFactory } from "fake-indexeddb";
import { upgrade } from "~/storage/indexeddb";

export interface Fixture {
  readonly dbVersion: number;
  readonly stores: Record<string, [IDBValidKey, unknown][]>;
}

export const loadFixture = (file: string): Promise<Fixture> =>
  Bun.file(new URL(`../storage/fixtures/${file}`, import.meta.url)).json();

export const FIXTURE_NAME = "worldcrafter-fixture";

/** A stored value: the fixtures keep bytes as `{ "base64": … }`. */
export const bytes = (value: unknown): unknown =>
  typeof value === "object" && value !== null && "base64" in value
    ? new Uint8Array(Buffer.from(String(value.base64), "base64"))
    : value;

export function openRaw(
  factory: IDBFactory,
  version?: number,
  onUpgrade?: (request: IDBOpenDBRequest) => void,
  name = FIXTURE_NAME,
): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = factory.open(name, version);
    request.onupgradeneeded = () => onUpgrade?.(request);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

export const finished = (tx: IDBTransaction) =>
  new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onabort = () => reject(tx.error);
  });

/** Every store of a database, as a fixture holds them. */
export async function readStores(
  factory: IDBFactory,
  name = FIXTURE_NAME,
): Promise<Fixture> {
  const db = await openRaw(factory, undefined, undefined, name);
  const names = [...db.objectStoreNames];
  const tx = db.transaction(names);
  const read = names.map(
    (store) =>
      [
        store,
        tx.objectStore(store).getAllKeys(),
        tx.objectStore(store).getAll(),
      ] as const,
  );
  await finished(tx);
  const dbVersion = db.version;
  db.close();
  return {
    dbVersion,
    stores: Object.fromEntries(
      read.map(([store, keys, values]) => [
        store,
        keys.result.map((key, i): [IDBValidKey, unknown] => [
          key,
          values.result[i],
        ]),
      ]),
    ),
  };
}

/** A database holding what `from` does, in the schema of its version. */
export async function databaseOf(
  from: Fixture,
  name = FIXTURE_NAME,
): Promise<IDBFactory> {
  const factory = new IDBFactory();
  const db = await openRaw(
    factory,
    from.dbVersion,
    (request) =>
      upgrade(
        request.result,
        0,
        from.dbVersion,
        request.transaction ?? undefined,
      ),
    name,
  );
  const tx = db.transaction([...db.objectStoreNames], "readwrite");
  // Making the stores began a change log of its own.
  for (const store of db.objectStoreNames) tx.objectStore(store).clear();
  for (const [store, rows] of Object.entries(from.stores)) {
    const target = tx.objectStore(store);
    for (const [key, value] of rows) {
      if (target.keyPath === null) target.put(bytes(value), key);
      else target.put(bytes(value));
    }
  }
  await finished(tx);
  db.close();
  return factory;
}

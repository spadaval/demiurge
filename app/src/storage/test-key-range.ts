import { IDBKeyRange } from "fake-indexeddb";

// Preloaded for `bun test`. Tests pass each store its own fake factory, but
// code builds key ranges from the global. It is here because only
// `src/storage/` may touch IndexedDB (src/test/storage-boundary.test.ts).
Object.assign(globalThis, { IDBKeyRange });

/** The part of `sync-app-trial.ts` that runs in the page. */
import { readingBodies } from "../src/sync/bodies";
import { createFetchTransport } from "../src/sync/transport";
import { seed, withStorage } from "./trial-world";

const REQUEST = "trial-request";

/** Stores a request, as writing with a model does. */
const ask = () =>
  withStorage(async (storage) => {
    const record = {
      id: REQUEST,
      documentId: "doc-arrival",
      request: { prompt: "The lamp 🏮 turned. ".repeat(5000) },
      createdAt: 1,
    };
    (await storage.requests.save(record))._unsafeUnwrap();
    return true;
  });

/** Whether that request can be shown here, and that it isn't kept here. */
const shown = () =>
  withStorage(async (storage) => {
    const transport = createFetchTransport({
      fetch: (url, init) => fetch(url, init),
    });
    const reading = readingBodies({ storage, transport }, ({ kind }) => kind);
    const found = (await reading.requests.load(REQUEST))._unsafeUnwrap();
    return (
      JSON.stringify(found).length > 100_000 &&
      (await storage.requests.load(REQUEST)).isErr()
    );
  });

Object.assign(globalThis, { trial: { seed, ask, shown } });

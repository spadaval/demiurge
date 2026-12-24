/** The part of `sync-app-trial.ts` that runs in the page. */
import { seed } from "./trial-world";

Object.assign(globalThis, { trial: { seed } });

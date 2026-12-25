/**
 * Runs a script in this very process, for tests and trials of the co-author
 * outside a browser. It keeps nothing in and can't stop a loop, so nothing in
 * the app uses it.
 */
import { runOver, SCRIPT_WORKER, type ScriptHost } from "./script-host";

export const scriptInPlace: ScriptHost = {
  run: (script) =>
    runOver(script, (port) => {
      const self: { onmessage?: (event: { ports: MessagePort[] }) => void } =
        {};
      new Function("self", SCRIPT_WORKER)(self);
      self.onmessage?.({ ports: [port] });
      return () => port.close();
    }),
};

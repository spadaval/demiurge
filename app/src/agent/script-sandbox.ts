/**
 * Runs a script in the browser with nothing in reach but the functions it is
 * given: in a worker, inside a sandboxed frame that is made for it and thrown
 * away after.
 *
 * - The frame has an origin of its own, so there is no storage behind it. The
 *   app's holds API keys.
 * - Its policy allows no connection of any kind, and the worker takes that
 *   policy over.
 * - The worker is what keeps it in. A frame could still send itself to an
 *   address with the world's text in it, which no policy stops, and a loop in
 *   one can freeze the page. A worker can do neither, and ends with its frame.
 *
 * `bun run check:script` tries each of these in the built app.
 */
import {
  runOver,
  SCRIPT_MS,
  SCRIPT_WORKER,
  type ScriptHost,
} from "./script-host";

const FRAME = `<!doctype html>
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline' 'unsafe-eval' blob:; worker-src blob:">
<script>
onmessage = ({ data, ports }) => {
  onmessage = null;
  const broken = (why) => parent.postMessage({ broken: String(why) }, "*");
  try {
    const worker = new Worker(URL.createObjectURL(new Blob([data], { type: "text/javascript" })));
    worker.onerror = (event) => broken(event.message || "its worker did not start");
    worker.postMessage(null, ports);
  } catch (error) {
    broken(error);
  }
};
</script>`;

export const createScriptSandbox = (ms = SCRIPT_MS): ScriptHost => ({
  run: (script) =>
    runOver(
      script,
      (port, broken) => {
        const frame = document.createElement("iframe");
        frame.setAttribute("sandbox", "allow-scripts");
        frame.setAttribute("aria-hidden", "true");
        frame.hidden = true;
        frame.tabIndex = -1;
        frame.srcdoc = FRAME;
        const heard = ({ source, data }: MessageEvent<{ broken?: string }>) => {
          if (source === frame.contentWindow && data?.broken !== undefined)
            broken(`Scripts can't run in this browser: ${data.broken}`);
        };
        window.addEventListener("message", heard);
        frame.addEventListener(
          "load",
          // Its origin is opaque, so there is none to name.
          () => frame.contentWindow?.postMessage(SCRIPT_WORKER, "*", [port]),
          { once: true },
        );
        document.body.append(frame);
        return () => {
          window.removeEventListener("message", heard);
          frame.remove();
        };
      },
      ms,
    ),
});

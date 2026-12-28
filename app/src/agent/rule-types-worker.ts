/** `readRule` in a worker of the app's own, for `./rule-sandbox.ts`. */
import { readRule } from "../story/rule-types";

addEventListener("message", ({ data }: MessageEvent<string>) => {
  postMessage(readRule(data));
});

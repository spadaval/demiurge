/** The part of `co-author-trial.ts` that runs in the page. */
import {
  loadTopic,
  messageRecordId,
  saveTalk,
  type TalkMessage,
} from "../src/talk/records";
import { createTalk, describeTalkError } from "../src/talk/talk";
import { frame, timed } from "./trial-timing";
import { seed, withStorage } from "./trial-world";

const question = (n: number) =>
  `Question ${n + 1}: what does the keeper do when the oil runs low, and who sees it?`;

/**
 * Has a conversation of `turns` turns, as the app would, on the stub model.
 * The model takes its time over so many, so all but the last `asked` are
 * copies of the first one, put in where they belong.
 */
const converse = (url: string, turns: number, asked: number) =>
  withStorage(async (storage) => {
    const talk = createTalk({
      storage,
      model: () => ({
        label: "Trial model",
        binding: {
          stream: true,
          profile: {
            name: "trial",
            kind: "generic",
            baseUrl: url,
            model: "fake",
            sampler: {},
          },
        },
      }),
    });
    const id = "long";
    for (let n = 0; n < turns; n++) {
      const text = question(n);
      const about = {
        about: { kind: "scene", scene: n % 2 ? "arrival" : "confession" },
      } as const;
      const turn = await (n === 0
        ? talk.start(
            {
              id,
              title: "A long winter of questions",
              scope: { kind: "world" },
              message: text,
            },
            about,
          )
        : talk.send(id, text, about));
      const why = turn.match(
        (it) =>
          it.status === "done" ? null : JSON.stringify({ ...it, log: null }),
        describeTalkError,
      );
      if (why) throw new Error(`turn ${n + 1}: ${why}`);
      if (n > 0 || asked >= turns) continue;
      const { topic, messages } = (
        await loadTopic(storage, id)
      )._unsafeUnwrap();
      const [said, answered] = messages;
      if (!said || !answered) throw new Error("no first turn");
      const copies: TalkMessage[] = [];
      for (; n < turns - asked; n++)
        for (const each of [said, answered]) {
          const index = messages.length + copies.length + 1;
          copies.push({
            ...each,
            index,
            id: messageRecordId(id, index),
            ...(each === said ? { body: question(n + 1) } : {}),
          });
        }
      (
        await saveTalk(
          storage,
          { ...topic, messages: messages.length + copies.length },
          copies,
        )
      )._unsafeUnwrap();
    }
    return (await loadTopic(storage, id))._unsafeUnwrap().messages.length;
  });

/** From each key press in the page to the frame that shows it, in ms. */
const keys: number[] = [];
const watchKeys = () => {
  keys.length = 0;
  addEventListener(
    "keydown",
    async (event) => {
      const from = event.timeStamp;
      await frame();
      // A frame's callbacks run before it is painted, and this after.
      const painted = new MessageChannel();
      painted.port1.onmessage = () => keys.push(performance.now() - from);
      painted.port2.postMessage(null);
    },
    { capture: true },
  );
  return true;
};
const takeKeys = () => keys.splice(0).sort((a, b) => a - b);

/** Everything the app has a screen reader say, in order. */
const said: string[] = [];
const listen = () => {
  const status = document.querySelectorAll('[aria-live], [role="alert"]');
  for (const each of status)
    new MutationObserver(() => {
      if (each.textContent) said.push(each.textContent);
    }).observe(each, { childList: true, characterData: true, subtree: true });
  return status.length;
};

Object.assign(globalThis, {
  trial: { seed, converse, timed, watchKeys, takeKeys, listen, said },
});

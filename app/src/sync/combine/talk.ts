/**
 * Combining one discussion. A message is said once and is never edited, so
 * what both devices said since they last agreed is kept from both: the
 * server's first, then this device's, numbered after it.
 *
 * How the turns stand (`session`, `answered`, `pending`) follows the messages.
 * When only one device replied, it is that device's. When both did, no agent
 * session has seen everything said, so the topic has none and the next reply
 * starts one (decision 10). A question of this device's that still waits for
 * its answer waits on as the last message, with those added to it since; one
 * of the server's no longer is the last, and stays as a question the
 * discussion moved on from.
 */
import type { JsonValue } from "../../storage/types";
import { messageRecordId } from "../../talk/records";
import {
  type Held,
  isObject,
  nameOf,
  type RecordName,
  sameParts,
  type World,
} from "./world";

const TURNS = [
  "data:messages",
  "data:answered",
  "data:session",
  "data:pending",
];

const MESSAGE = /^(.*)\/message\/(\d+)$/;
const indexOf = (name: RecordName) => Number(MESSAGE.exec(name)?.[2] ?? 0);
const topicOf = (cluster: string) => cluster.slice("talk:".length);

export const isDiscussion = (
  cluster: string,
  names: readonly RecordName[],
): boolean =>
  cluster.startsWith("talk:") &&
  names.includes(nameOf("talkRecords", `${topicOf(cluster)}/topic`));

type Records = Map<RecordName, Held | undefined>;

export function mergeDiscussion(
  agreed: World,
  server: World,
  local: World,
  names: readonly RecordName[],
  mergeOne: (
    name: RecordName,
    agreed: Held | undefined,
    server: Held | undefined,
    local: Held | undefined,
  ) => Held | undefined,
): {
  readonly records: ReadonlyMap<RecordName, Held | undefined>;
  /** When one device deleted what the other went on with. */
  readonly keptTopic: {
    readonly key: string;
    readonly deletedBy: "server" | "local";
  } | null;
} {
  const topic = names.find((name) => !MESSAGE.test(name)) as RecordName;
  const messages = names
    .filter((name) => name !== topic)
    .sort((a, b) => indexOf(a) - indexOf(b));
  const all = (world: World): Records =>
    new Map(names.map((name) => [name, world.get(name)]));
  const equal = (a: World, b: World) =>
    names.every((name) => {
      const [x, y] = [a.get(name), b.get(name)];
      return x === y || (x && y ? sameParts(x.parts, y.parts) : false);
    });
  if (equal(local, agreed)) return { records: all(server), keptTopic: null };
  if (equal(server, agreed)) return { records: all(local), keptTopic: null };
  const was = agreed.get(topic);
  const theirs = server.get(topic);
  const ours = local.get(topic);
  if (theirs === undefined || ours === undefined) {
    const left = theirs === undefined ? local : server;
    const held = left.get(topic);
    return {
      records: all(left),
      keptTopic:
        held !== undefined && was !== undefined
          ? {
              key: held.key,
              deletedBy: theirs === undefined ? "server" : "local",
            }
          : null,
    };
  }

  // A number used again, after an earlier state was restored, is a new message.
  const isNew = (name: RecordName, held: Held | undefined) => {
    const old = agreed.get(name);
    return held !== undefined && !(old && sameParts(held.parts, old.parts));
  };
  const said = messages.filter((name) => isNew(name, server.get(name)));
  const mine = messages.filter((name) => {
    const held = local.get(name);
    const other = server.get(name);
    return (
      isNew(name, held) &&
      !(held && other && sameParts(held.parts, other.parts))
    );
  });
  const both = said.length > 0 && mine.length > 0;
  const records: Records = new Map();
  for (const name of messages) {
    const [there, here] = [server.get(name), local.get(name)];
    const kept = isNew(name, there)
      ? there
      : isNew(name, here)
        ? undefined
        : there && here
          ? there
          : undefined;
    records.set(name, kept);
  }
  let last = Math.max(
    Number(theirs.parts.get("data:messages") ?? 0),
    ...messages.filter((name) => server.has(name)).map(indexOf),
  );
  const renamed = new Map<string, string>();
  for (const name of mine) {
    const held = local.get(name) as Held;
    if (!both) {
      records.set(name, held);
      continue;
    }
    last += 1;
    const id = messageRecordId(String(held.parts.get("field:topicId")), last);
    renamed.set(held.key, id);
    records.set(nameOf("talkRecords", id), {
      ...held,
      key: id,
      parts: new Map([...held.parts, ["data:id", id], ["data:index", last]]),
    });
  }

  // Everything else about the topic combines like any record. The turns are
  // set aside first, so they can't clash.
  const turnsOf = (held: Held) => new Map(pick(held, true));
  const rest = (held: Held | undefined): Held | undefined =>
    held && { ...held, parts: new Map(pick(held, false)) };
  const merged = mergeOne(topic, rest(was), rest(theirs), rest(ours)) as Held;
  const before = was ? turnsOf(was) : new Map<string, JsonValue>();
  const hereChanged = !sameParts(turnsOf(ours), before);
  const turns = new Map(
    turnsOf(
      mine.length > 0 || (said.length === 0 && hereChanged) ? ours : theirs,
    ),
  );
  if (both) {
    turns.set("data:messages", last);
    turns.set("data:session", null);
    turns.set("data:answered", 0);
  }
  const pending = turns.get("data:pending");
  if (isObject(pending)) {
    const old = String(pending.messageId);
    const id = renamed.get(old) ?? old;
    const { parts: about } = theirs;
    const end = messageRecordId(
      String(about.get("field:topicId")),
      Number(turns.get("data:messages")),
    );
    // Only the last message can wait for its answer.
    if (id !== end || !records.get(nameOf("talkRecords", id)))
      turns.delete("data:pending");
    else if (both)
      turns.set("data:pending", {
        ...pending,
        messageId: id,
        run: 1,
        // The message the turn began with has a new number too.
        ...(typeof pending.first === "string"
          ? { first: renamed.get(pending.first) ?? pending.first }
          : {}),
      });
  }
  const parts = new Map([...merged.parts, ...turns]);
  records.set(
    topic,
    sameParts(parts, theirs.parts)
      ? theirs
      : { ...merged, at: Math.max(theirs.at, ours.at), parts },
  );
  return { records, keptTopic: null };
}

const pick = ({ parts }: Held, turns: boolean) =>
  [...parts].filter(([part]) => TURNS.includes(part) === turns);

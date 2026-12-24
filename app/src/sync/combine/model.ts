/**
 * The server and a device, in memory, as `architecture.md` of mission
 * worldcrafter-ezlm describes them ("A sync"). They hold no more than the real
 * ones will, so what the tests show of them is owed by worldcrafter-tpzx's
 * wiring to IndexedDB and D1.
 */
import type { HistoryEntry, RecordChange } from "../../storage/change-log";
import { stillHeld } from "./merge";
import { conflictChanges, rebase } from "./rebase";
import {
  changesBetween,
  type Held,
  nameOf,
  put,
  type RecordName,
  replay,
  type World,
} from "./world";

export interface Push {
  readonly device: string;
  /** The revision it was built on. */
  readonly base: number;
  readonly entries: readonly HistoryEntry[];
  /** The records its entries touched, as they leave them; null when deleted. */
  readonly records: ReadonlyMap<RecordName, Held | null>;
}

export type Answer =
  | { readonly kind: "taken"; readonly rev: number }
  /** Another push landed first: pull, and combine again. */
  | { readonly kind: "moved" }
  /** It doesn't go on from the device's last entry here. */
  | { readonly kind: "out_of_step" };

export interface Received {
  readonly rev: number;
  readonly entry: HistoryEntry;
}

/** Numbers pushes, and keeps the log, the records and each device's place. */
export class ModelServer {
  rev = 0;
  records: World;
  readonly log: Received[] = [];
  readonly lastSeq = new Map<string, number>();

  constructor(start: World) {
    this.records = start;
  }

  push({ device, base, entries, records }: Push): Answer {
    if (base !== this.rev) return { kind: "moved" };
    let seq = this.lastSeq.get(device) ?? 0;
    for (const entry of entries)
      if (entry.device !== device || entry.seq !== ++seq)
        return { kind: "out_of_step" };
    this.rev += 1;
    const next = new Map(this.records);
    for (const [name, held] of records) put(next, name, held ?? undefined);
    this.records = next;
    for (const entry of entries) this.log.push({ rev: this.rev, entry });
    this.lastSeq.set(device, seq);
    return { kind: "taken", rev: this.rev };
  }

  pull(after: number): { rev: number; entries: readonly Received[] } {
    return {
      rev: this.rev,
      entries: this.log.filter(({ rev }) => rev > after),
    };
  }
}

export interface Agreed {
  /** The newest server revision whose changes are in this device's records. */
  readonly rev: number;
  /** The server's records at it. */
  readonly world: World;
  /** What the server had deleted by then and this device kept (`stillHeld`). */
  readonly outlived: World;
}

export class ModelDevice {
  world: World;
  agreed: Agreed;
  /** The last of its entries known to be on the server. */
  sentUpTo = 0;
  /** Its own entries the server isn't known to hold, in order. */
  unsent: HistoryEntry[] = [];
  /** Entries known to be on the server, its own and received, in log order. */
  landed: HistoryEntry[] = [];
  private nextSeq = 1;

  constructor(
    readonly id: string,
    start: World,
  ) {
    this.world = start;
    this.agreed = { rev: 0, world: start, outlived: new Map() };
  }

  /** Records a write, as storage does in its transaction. */
  write(
    records: readonly RecordChange[],
    at: number,
    change = `${this.id}-${this.nextSeq}`,
  ): HistoryEntry {
    const entry: HistoryEntry = {
      kind: "edit",
      device: this.id,
      seq: this.nextSeq++,
      at,
      version: "main",
      change,
      records,
      links: [],
    };
    this.unsent.push(entry);
    this.world = replay(this.world, [entry]);
    return entry;
  }

  /** Saves a whole next state; null when nothing differs. */
  save(next: World, at: number, change?: string): HistoryEntry | null {
    const records = changesBetween(this.world, next);
    return records.length === 0 ? null : this.write(records, at, change);
  }

  /** Steps 1 and 2. In the app the second is one IndexedDB transaction. */
  take(pulled: ReturnType<ModelServer["pull"]>, at: number): void {
    const { rev, entries } = pulled;
    if (rev <= this.agreed.rev) return;
    const fresh = entries.filter((received) => received.rev > this.agreed.rev);
    // An own entry not known to be sent: an earlier push landed, and its
    // answer was lost. It was built on the agreed revision, so it comes first.
    const mine = fresh.filter(
      ({ entry }) => entry.device === this.id && entry.seq > this.sentUpTo,
    );
    const landed = mine.at(-1);
    if (landed) this.settle(landed.rev, landed.entry.seq);
    const arrived = fresh
      .filter((received) => received.rev > this.agreed.rev)
      .map(({ entry }) => entry);
    if (arrived.length > 0) {
      const { entries, world, server, conflicts, outlived } = rebase(
        this.agreed.world,
        arrived,
        this.unsent,
        this.agreed.outlived,
      );
      this.unsent = [...entries];
      this.world = world;
      this.landed.push(...arrived);
      this.agreed = { rev, world: server, outlived };
      const listed = conflictChanges(world, conflicts, at);
      if (listed.length > 0) this.write(listed, at);
    }
  }

  /** Step 3: fixed when it is built. Null when there is nothing to send. */
  build(): Push | null {
    if (this.unsent.length === 0) return null;
    const touched = new Map<RecordName, Held | null>();
    for (const { records } of this.unsent)
      for (const { collection, key } of records) {
        const name = nameOf(collection, key);
        touched.set(name, this.world.get(name) ?? null);
      }
    return {
      device: this.id,
      base: this.agreed.rev,
      entries: [...this.unsent],
      records: touched,
    };
  }

  /** Step 4, when the answer arrives. */
  hear(push: Push, answer: Answer): void {
    const last = push.entries.at(-1)?.seq ?? 0;
    if (answer.kind === "taken" && last > this.sentUpTo)
      this.settle(answer.rev, last);
  }

  /**
   * This device's entries up to `seq` landed as revision `rev`. The agreed
   * state is worked out from them, so a push's records needn't be kept. They
   * are in `unsent` as they were sent: only what arrives rebases them, and
   * nothing can have arrived before a push that landed.
   */
  private settle(rev: number, seq: number): void {
    const sent = this.unsent.filter((entry) => entry.seq <= seq);
    this.unsent = this.unsent.filter((entry) => entry.seq > seq);
    this.landed.push(...sent);
    const world = replay(this.agreed.world, sent);
    const outlived = stillHeld(
      world,
      this.world,
      new Map(),
      this.agreed.outlived,
    );
    this.agreed = { rev, world, outlived };
    this.sentUpTo = seq;
  }
}

/**
 * The random runs of `trial.ts` on real storage: three devices that write
 * through the app's own storage, sync with `syncWorld` and reach the real
 * Worker and its SQL in this process (`worker/testing.ts`). The same checks
 * hold (`trial-checks.ts`), asked at every write a sync makes.
 *
 * What goes wrong on the way:
 *
 * - a request is lost, its answer is lost, or it reaches the server long after
 *   the device gave up on it;
 * - a write of sync's fails before it began, fails halfway, or is done and
 *   said to have failed. Then nothing may have changed, or all of it;
 * - the writer saves something else in the moment before a write of sync's;
 * - a sync stands still at any request while everybody goes on writing.
 */
import { errAsync, type Result, ResultAsync } from "neverthrow";
import type { HistoryEntry } from "../../storage/change-log";
import { stateOf } from "../../storage/change-log";
import { recordedAs } from "../../storage/origin";
import type { SyncWrite } from "../../storage/sync-store";
import type { TrialStorage } from "../../storage/trial-storage";
import type {
  BatchWrite,
  StorageAdapter,
  StorageError,
} from "../../storage/types";
import { undoChange } from "../../undo/undo";
import { inProcessWorker, sqliteD1 } from "../../worker/testing";
import {
  fetchLog,
  openWorld,
  type SyncError,
  type SyncReport,
  syncWorld,
  turnOn,
} from "../client";
import { settleConflict } from "../conflicts";
import { createFetchTransport, type SyncTransport } from "../transport";
import { openConflict } from "./merge";
import {
  checkDevice,
  type DeviceView,
  fail,
  type RunStats,
  TrialError,
  Witness,
} from "./trial-checks";
import {
  type Act,
  choose,
  DEVICES,
  PAST,
  printSteps,
  reduceLater,
  type Step,
  stepsFrom,
  timeOf,
  WRITES,
  type Write,
} from "./trial-steps";
import { baseWorld, loadProblem } from "./trial-world";
import {
  changesBetween,
  type Held,
  type HeldRecord,
  nameOf,
  recordOf,
  replay,
  stateFrom,
  type World,
  worldOf,
} from "./world";

export interface TrialOptions {
  readonly on: TrialStorage;
  /** Breaks what sync writes, to show that a run notices. */
  readonly spoil?: (write: SyncWrite) => SyncWrite;
  /** Keeps to these kinds of change (`stepsFrom`). */
  readonly only?: readonly Act[];
}

const FAULTS = [
  "requestLost",
  "answerLost",
  "writeRefused",
  "writeTorn",
  "writeUnheard",
  "writerFirst",
  "late",
] as const;
type Fault = (typeof FAULTS)[number];

/** What can be counted: of the torn writes, whose they were too. */
type Counted = Exclude<Fault, "writeTorn"> | "saveTorn" | "syncWriteTorn";

export type StoredStats = RunStats & {
  /** How often each thing went wrong. */
  readonly faults: Readonly<Record<Counted, number>>;
};

const value = async <T, E>(result: ResultAsync<T, E>): Promise<T> =>
  (await result).match(
    (held) => held,
    (error) => fail(`unexpected: ${JSON.stringify(error)}`),
  );

// ------------------------------------------------------------------ Worlds

/** Turns stored records into `Held` ones, the same one for the same record. */
function createReader() {
  const seen = new Map<string, Held>();
  return (records: readonly HeldRecord[]): World => {
    const world = new Map<ReturnType<typeof nameOf>, Held>();
    for (const { collection, record } of records) {
      const json = `${collection} ${JSON.stringify(record)}`;
      let held = seen.get(json);
      if (held === undefined) {
        [held] = worldOf(
          stateFrom([{ collection, record }]),
        ).values() as Iterable<Held>;
        seen.set(json, held as Held);
      }
      if (held) world.set(nameOf(collection, held.key), held);
    }
    return world;
  };
}
type Reader = ReturnType<typeof createReader>;

const SAVES = {
  documents: ["saveDocument", "deleteDocument"],
  worldEntries: ["saveWorldEntry", "deleteWorldEntry"],
  annotations: ["saveAnnotation", "deleteAnnotation"],
  outlines: ["saveOutline", "deleteOutline"],
  timelines: ["saveTimeline", "deleteTimeline"],
  storyRecords: ["saveStoryRecord", "deleteStoryRecord"],
  agentRecords: ["saveAgentRecord", null],
  talkRecords: ["saveTalkRecord", null],
  treeRecords: ["saveTreeRecord", "deleteTreeRecord"],
} as const;

/** What the app would write to get from one world to the other. */
export const writesBetween = (from: World, to: World): BatchWrite[] =>
  changesBetween(from, to).flatMap(({ collection, key }): object[] => {
    const [save, remove] = SAVES[collection];
    const held = to.get(nameOf(collection, key));
    if (held) return [{ kind: save, record: recordOf(held) }];
    // Nothing in the app deletes a message.
    return remove ? [{ kind: remove, id: key }] : [];
    // `recordOf` gives back what `splitRecord` was given.
  }) as unknown as BatchWrite[];

// ------------------------------------------------------------------ Server

interface Request {
  readonly operation: string;
  readonly deliver: () => Promise<Response>;
  readonly settle: {
    resolve(response: Response): void;
    reject(cause: Error): void;
  };
  answer: Response | null;
}

function createServer(read: Reader, witness: () => Witness) {
  const db = sqliteD1();
  const worker = inProcessWorker(undefined, { db });
  const stats = { revisions: 0, refused: 0 };
  const records = (): World => {
    const joined = new Map<string, { collection: string; json: string }>();
    for (const { collection, key, body } of db.sqlite
      .query<{ collection: string; key: string; body: string }, []>(
        "SELECT collection, key, body FROM records WHERE deleted = 0 ORDER BY collection, key, part",
      )
      .all()) {
      const name = `${collection}/${key}`;
      const json = `${joined.get(name)?.json ?? ""}${body}`;
      joined.set(name, { collection, json });
    }
    return read(
      [...joined.values()].map(
        ({ collection, json }) =>
          ({ collection, record: JSON.parse(json) }) as HeldRecord,
      ),
    );
  };
  return {
    records,
    stats,
    async deliver(url: string, init: RequestInit): Promise<Response> {
      const response = await worker.fetch(url, init);
      if (!url.endsWith("/push")) return response;
      if (response.ok) {
        const { rev } = (await response.clone().json()) as { rev: number };
        stats.revisions += 1;
        witness().revision(rev, records());
      } else if (response.status === 409) stats.refused += 1;
      else fail(`a push was answered ${response.status}`);
      return response;
    },
  };
}
type Server = ReturnType<typeof createServer>;

// ------------------------------------------------------------------ A device

/** All that sync keeps on a device, and the world. */
interface Snapshot {
  readonly view: DeviceView;
  readonly sent: number;
  /** Of what else is stored, to tell whether anything changed. */
  readonly rest: string;
}

interface Plan {
  readonly fault: Fault | null;
  /** At which request, or which write of sync's. */
  readonly nth: number;
  /** For a torn write: at which of its changes. */
  readonly change: number;
}
const NO_PLAN: Plan = { fault: null, nth: 0, change: 0 };

interface Flight {
  readonly done: Promise<Result<SyncReport, SyncError>>;
  result: Result<SyncReport, SyncError> | null;
  /** The request it stands still at. */
  waiting: Request | null;
  /** Whether it stops at each request, or runs through as `plan` says. */
  held: boolean;
  /** Something went wrong, so it may say so. */
  hurt: boolean;
  /** The writer saved something since, so a write of sync's may be refused. */
  raced: boolean;
}

class TrialDevice {
  readonly transport: SyncTransport;
  /** What the app writes and syncs through: `sync.write` is watched. */
  readonly storage: StorageAdapter;
  readonly past: World[] = [];
  /** Its own changes, oldest first. */
  readonly changes: string[] = [];
  flight: Flight | null = null;
  view: DeviceView;
  private sent = 0;
  private landed: HistoryEntry[] = [];
  private plan = NO_PLAN;
  private requests = 0;
  private writes = 0;
  private wake = () => {};
  private steps = 0;
  private watched = false;

  constructor(
    readonly id: string,
    private readonly raw: StorageAdapter,
    private readonly shared: {
      readonly read: Reader;
      readonly server: Server;
      readonly witness: () => Witness;
      readonly options: TrialOptions;
      readonly count: (fault: Counted) => void;
      readonly found: () => void;
      /** Keeps a failed check, which sync would take for a failed write. */
      readonly checking: <T>(work: () => Promise<T>) => Promise<T>;
      /** Throws the first one kept. */
      readonly checked: () => void;
      /** Requests nobody waits for any more. */
      readonly late: Request[];
    },
  ) {
    this.view = {
      id,
      world: new Map(),
      agreed: { rev: 0, world: new Map() },
      landed: [],
      unsent: [],
    };
    const { server } = shared;
    this.transport = createFetchTransport({
      fetch: (url, init) =>
        this.request(url.split("/").at(-1) ?? "", () =>
          shared.checking(() => server.deliver(url, init)),
        ),
    });
    this.storage = {
      ...raw,
      sync: {
        ...raw.sync,
        write: (write) =>
          (this.watched
            ? new ResultAsync(shared.checking(() => this.write(write)))
            : raw.sync.write(write)) as ReturnType<
            StorageAdapter["sync"]["write"]
          >,
      },
    };
  }

  get connection() {
    return { storage: this.storage, transport: this.transport };
  }

  /** Starts to be watched, with a world the server has too. */
  async begin(): Promise<void> {
    const state = await value(this.raw.sync.state());
    this.sent = state?.sent ?? 0;
    this.view = (await this.snapshot()).view;
    this.past.push(this.view.world);
    this.watched = true;
  }

  private async snapshot(): Promise<Snapshot> {
    const { raw, shared, landed } = this;
    const state = await value(raw.sync.state());
    const world = stateOf(await value(raw.dump()));
    const agreed = shared.read(
      (await value(raw.sync.agreed())).filter(({ deleted }) => !deleted),
    );
    const unsent: HistoryEntry[] = [];
    const after = state?.sent ?? 0;
    for (;;) {
      const page = await value(
        raw.history.log({ after: unsent.at(-1)?.seq ?? after }),
      );
      if (page.length === 0) break;
      unsent.push(...page);
    }
    const revisions = await value(raw.sync.revisions());
    return {
      sent: after,
      view: {
        id: this.id,
        world: shared.read(
          Object.entries(world).flatMap(([collection, records]) =>
            (records as unknown[]).map(
              (record) => ({ collection, record }) as HeldRecord,
            ),
          ),
        ),
        agreed: { rev: state?.agreed ?? 0, world: agreed },
        landed,
        unsent,
      },
      rest: JSON.stringify([
        state,
        unsent,
        revisions.length,
        await value(raw.sync.agreed()),
        await value(raw.sync.place()),
      ]),
    };
  }

  // ---------------------------------------------------------------- Writing

  /** Lets the app write, and tells the witness what it did. */
  private async saving(work: () => Promise<unknown>): Promise<void> {
    const before = this.view;
    await work();
    const { view } = await this.snapshot();
    this.view = view;
    if (this.flight) this.flight.raced = true;
    const made = view.unsent.slice(before.unsent.length);
    const [entry] = made;
    if (entry === undefined) return;
    if (made.length > 1) fail("one step made more than one entry");
    const problem = loadProblem(view.world, before.world);
    if (problem) fail(`the trial itself wrote an unreadable world: ${problem}`);
    this.shared.witness().wrote(view, before.world, entry);
    this.changes.push(entry.change);
    this.past.push(before.world);
    if (this.past.length > PAST) this.past.shift();
  }

  async act(step: Step): Promise<void> {
    const { tear } = this.shared.options.on;
    if (tear && step.pick[2] % 5 === 0 && step.pick[0] % 2 === 0) {
      const before = await this.snapshot();
      const repair = tear(this.raw, 1 + (step.pick[1] % 12));
      const torn = await this.perform(step, "torn");
      repair();
      // The app may have read what is there and found nothing to write.
      if (torn?.isErr()) {
        this.shared.count("saveTorn");
        await this.unchanged(before, "a save that failed");
      } else return this.saving(async () => undefined);
    }
    return this.saving(async () => {
      const done = await this.perform(step);
      if (done?.isErr()) fail(`${step.act}: ${JSON.stringify(done.error)}`);
    });
  }

  /** Does what a step says; null when there is nothing to do. */
  private async perform(
    step: Step,
    more = "",
  ): Promise<Result<unknown, unknown> | null> {
    const { world } = this.view;
    const at = timeOf(step);
    const change = `${this.id}-${step.id}-${++this.steps}${more}`;
    const hooks = { now: () => at, newId: () => change };
    if (step.act === "undo") {
      const undone = this.changes.at(-1 - (step.pick[0] % 6));
      if (undone === undefined) return null;
      const done = await undoChange(this.storage, undone, hooks);
      // The app says why it won't, and leaves everything as it is.
      return done.isErr() && done.error.kind === "refused" ? null : done;
    }
    if (step.act === "settle") {
      const open = [...world.values()].flatMap(
        (held) => openConflict(held, world) ?? [],
      );
      const conflict = choose(open, step.pick[0]);
      if (!conflict) return null;
      const text =
        step.pick[1] % 3 === 0
          ? null
          : (choose(conflict.texts, step.pick[2]) ?? null);
      const done = await settleConflict(this.storage, conflict, text, hooks);
      return done.isErr() && done.error.kind === "refused" ? null : done;
    }
    const write: Write = WRITES[step.act as keyof typeof WRITES];
    const next = new Map(
      write(world, step, at, { device: this.view, past: this.past }),
    );
    if (step.act === "restore") {
      for (const name of next.keys())
        if (name.startsWith("talkRecords/")) next.delete(name);
      for (const [name, held] of world)
        if (held.collection === "talkRecords") next.set(name, held);
    }
    const writes = writesBetween(world, next);
    return writes.length === 0
      ? null
      : recordedAs(this.storage, {
          who: "writer",
          label: step.act,
          change,
        }).batch(writes);
  }

  private async unchanged(before: Snapshot, what: string): Promise<void> {
    const after = await this.snapshot();
    const same =
      after.rest === before.rest &&
      after.view.agreed.world.size === before.view.agreed.world.size &&
      changesBetween(before.view.world, after.view.world).length === 0 &&
      changesBetween(before.view.agreed.world, after.view.agreed.world)
        .length === 0;
    if (!same) fail(`${what} changed something on ${this.id}`);
  }

  // ---------------------------------------------------------------- Syncing

  /** `sync.write`, with what goes wrong and what must hold. */
  private async write(
    write: SyncWrite,
  ): Promise<Awaited<ReturnType<StorageAdapter["sync"]["write"]>>> {
    const { shared, raw } = this;
    const plan = this.plan;
    const { options, count } = shared;
    const failed = (message: string) =>
      errAsync<void, StorageError>({
        kind: "failure",
        operation: "save",
        message,
      } as unknown as StorageError);
    const now = this.writes++ === plan.nth ? plan.fault : null;
    if (now === "writeRefused") {
      count(now);
      this.hurt();
      return failed("the write was refused");
    }
    if (now === "writerFirst") {
      count(now);
      await this.act({
        // Another device's must differ: the text it writes is told by it.
        id: 100_000 * (this.id.charCodeAt(0) - 64) + ++this.steps,
        device: 0,
        act: "editBlock",
        pick: [plan.change, plan.change, 1],
      });
    }
    const before = await this.snapshot();
    const repair =
      now === "writeTorn" ? options.on.tear?.(raw, 1 + plan.change) : undefined;
    const done = await raw.sync.write(options.spoil?.(write) ?? write);
    repair?.();
    if (done.isErr()) {
      if (done.error.kind !== "sync_moved") {
        if (now !== "writeTorn") fail(JSON.stringify(done.error));
        count("syncWriteTorn");
        this.hurt();
      } else if (!this.flight?.raced)
        fail("a write was refused, and nothing had moved");
      await this.unchanged(before, "a sync write that failed");
      return done;
    }
    await this.synced(before, write);
    if (now === "writeUnheard") {
      count(now);
      this.hurt();
      return failed("the answer was lost");
    }
    return done;
  }

  /** What one write of sync's has done. */
  private async synced(before: Snapshot, write: SyncWrite): Promise<void> {
    const { to } = write;
    const own = before.view.unsent.filter(({ seq }) => seq <= to.sent);
    this.landed = [
      ...this.landed,
      ...own,
      ...(write.received ?? []).flatMap(({ entries }) => entries),
    ];
    const { view, sent } = await this.snapshot();
    this.view = view;
    this.sent = sent;
    if (sent !== to.sent) fail(`${this.id} forgot what it sent`);
    const witness = this.shared.witness();
    if (!write.live) {
      if (changesBetween(before.view.world, view.world).length > 0)
        fail(`${this.id} changed its world on hearing of its own push`);
      return witness.agreed(view);
    }
    witness.combined(
      view,
      before.view.world,
      replay(before.view.agreed.world, own),
      before.view.unsent.filter(({ seq }) => seq > to.sent),
    );
  }

  private hurt(): void {
    if (this.flight) this.flight.hurt = true;
  }

  private async request(
    operation: string,
    deliver: () => Promise<Response>,
  ): Promise<Response> {
    const { flight, shared } = this;
    if (!flight) return deliver();
    const lost = () => new TypeError("offline");
    if (flight.held)
      return new Promise((resolve, reject) => {
        const settle = { resolve, reject };
        flight.waiting = { operation, deliver, settle, answer: null };
        this.wake();
      });
    const { fault, nth } = this.plan;
    const now = this.requests++ === nth ? fault : null;
    if (now === "requestLost") {
      shared.count(now);
      flight.hurt = true;
      throw lost();
    }
    const response = await deliver();
    if (now === "answerLost") {
      shared.count(now);
      flight.hurt = true;
      if (operation === "push" && response.ok) shared.found();
      throw lost();
    }
    return response;
  }

  private start(plan: Plan, held: boolean): Flight {
    this.plan = plan;
    this.requests = 0;
    this.writes = 0;
    const flight: Flight = {
      done: Promise.resolve().then(
        async () => await syncWorld(this.connection),
      ),
      result: null,
      waiting: null,
      held,
      hurt: false,
      raced: false,
    };
    this.flight = flight;
    return flight;
  }

  /** Waits until the sync stands still or is done. */
  private async settled(flight: Flight): Promise<void> {
    const waits = new Promise<void>((resolve) => {
      this.wake = resolve;
    });
    if (flight.waiting === null)
      await Promise.race([
        waits,
        flight.done.then((result) => {
          flight.result = result;
        }),
      ]);
    this.shared.checked();
    const { result } = flight;
    if (result === null) return;
    this.flight = null;
    this.plan = NO_PLAN;
    if (result.isOk()) return;
    const { kind } = result.error;
    const expected =
      (flight.hurt && (kind === "network" || kind === "storage")) ||
      // Others kept getting in between, or the writer did.
      (flight.held && kind === "busy");
    if (!expected) fail(`${this.id}'s sync: ${JSON.stringify(result.error)}`);
  }

  /** A sync from beginning to end. */
  async sync(plan: Plan = NO_PLAN): Promise<void> {
    await this.finish();
    await this.settled(this.start(plan, false));
  }

  /** Lets a sync that stands still run to its end. */
  async finish(): Promise<void> {
    const { flight } = this;
    if (!flight) return;
    flight.held = false;
    this.plan = NO_PLAN;
    const request = flight.waiting;
    flight.waiting = null;
    if (request)
      (request.answer
        ? Promise.resolve(request.answer)
        : request.deliver()
      ).then(request.settle.resolve, request.settle.reject);
    await this.settled(flight);
  }

  /** Begins a sync, and stops at its first request. */
  async send(): Promise<void> {
    if (!this.flight) await this.settled(this.start(NO_PLAN, true));
  }

  /** Lets the request on the way reach the server. */
  async arrive(): Promise<void> {
    const request = this.flight?.waiting;
    if (request && !request.answer) request.answer = await request.deliver();
    this.shared.checked();
  }

  /** Hears the answer, and goes on to the next request. */
  async hear(): Promise<void> {
    const { flight } = this;
    const request = flight?.waiting;
    if (!flight || !request?.answer) return;
    flight.waiting = null;
    const settled = this.settled(flight);
    request.settle.resolve(request.answer);
    await settled;
  }

  /** Pulls all there is, and stops before it sends. */
  async pull(): Promise<void> {
    await this.send();
    while (this.flight && this.flight.waiting?.operation !== "push") {
      await this.arrive();
      await this.hear();
    }
  }

  /** Gives up on a request, which the server may still get much later. */
  async lose(late: boolean): Promise<void> {
    const { flight } = this;
    const request = flight?.waiting;
    if (!flight || !request) return;
    flight.waiting = null;
    flight.hurt = true;
    if (request.answer) {
      this.shared.count("answerLost");
      if (request.operation === "push" && request.answer.ok)
        this.shared.found();
    } else {
      this.shared.count("requestLost");
      if (late && request.operation === "push") this.shared.late.push(request);
    }
    const settled = this.settled(flight);
    request.settle.reject(new TypeError("offline"));
    await settled;
  }
}

// ------------------------------------------------------------------ A run

/** Runs `steps`, then syncs every device; throws on what doesn't hold. */
async function run(
  steps: readonly Step[],
  options: TrialOptions,
): Promise<StoredStats> {
  const read = createReader();
  const faults: Record<Counted, number> = {
    requestLost: 0,
    answerLost: 0,
    writeRefused: 0,
    saveTorn: 0,
    syncWriteTorn: 0,
    writeUnheard: 0,
    writerFirst: 0,
    late: 0,
  };
  let found = 0;
  let witness: Witness | null = null;
  const watching = () => witness ?? fail("not begun");
  let begun = false;
  const start = baseWorld();
  // The first upload isn't watched: `client.test.ts` has it.
  const server = createServer(read, () =>
    begun ? watching() : new Witness(0, start),
  );
  const late: Request[] = [];
  let broken: { readonly error: unknown } | null = null;
  const shared = {
    read,
    server,
    witness: watching,
    options,
    count: (fault: Counted) => {
      faults[fault] += 1;
    },
    found: () => {
      found += 1;
    },
    late,
    checking: async <T>(work: () => Promise<T>): Promise<T> => {
      try {
        return await work();
      } catch (error) {
        broken ??= { error };
        throw error;
      }
    },
    checked: () => {
      if (broken) throw broken.error;
    },
  };
  const open = async (id: string) =>
    new TrialDevice(id, await options.on.open(), shared);

  const devices: TrialDevice[] = [];
  let world = "";
  for (const id of DEVICES) {
    const device = await open(id);
    const { connection } = device;
    if (devices.length === 0) {
      await value(connection.storage.batch(writesBetween(new Map(), start)));
      await value(turnOn({ ...connection, name: "Trial" }));
      world = (await value(connection.storage.sync.state()))?.world ?? "";
    } else {
      await value(openWorld({ ...connection, world }));
      await value(fetchLog(connection));
    }
    await device.begin();
    devices.push(device);
  }
  const [first] = devices as [TrialDevice];
  const { rev } = first.view.agreed;
  witness = new Witness(rev, server.records());
  begun = true;
  for (const { view } of devices) witness.agreed(view);

  const reach = async (request: Request) => {
    faults.late += 1;
    const response = await request.deliver();
    if (response.ok) found += 1;
  };

  for (const step of steps) {
    const device = devices[step.device] as TrialDevice;
    const [a, b, c] = step.pick;
    switch (step.act) {
      case "sync": {
        const fault =
          a % 3 === 0 ? null : (choose(FAULTS.slice(0, -1), b) as Fault);
        const nth =
          // A sync pulls first, and what is lost most often is its push.
          fault === "requestLost" || fault === "answerLost"
            ? c % 4 === 0
              ? 0
              : 1
            : c % 3;
        await device.sync({ fault, nth, change: a % 40 });
        break;
      }
      case "pull":
        await device.pull();
        break;
      case "send":
        await device.send();
        break;
      case "arrive": {
        const request = late.splice(a % 4, 1)[0];
        if (request) await reach(request);
        else await device.arrive();
        break;
      }
      case "hear":
        await device.arrive();
        await device.hear();
        break;
      case "lose":
        await device.lose(b % 2 === 0);
        break;
      default:
        await device.act(step);
    }
    checkDevice(device.view);
  }
  for (const device of devices) await device.finish();
  for (const request of late.splice(0)) await reach(request);
  for (let round = 0; round < 3; round++)
    for (const device of devices) await device.sync();

  // Another device that opens the world now has all of it.
  const last = await open("D");
  await value(openWorld({ ...last.connection, world }));
  await value(fetchLog(last.connection));
  await last.begin();
  const log = await logOf(last.storage, rev);
  for (const { id, storage } of devices)
    if (JSON.stringify(await logOf(storage, rev)) !== JSON.stringify(log))
      fail(`${id} and a new device have different logs`);
  witness.finished(
    server.records(),
    log,
    [...devices, last].map(({ view }) => view),
  );
  return {
    entries: log.length,
    revisions: server.stats.revisions,
    refused: server.stats.refused,
    found,
    faults,
    ...witness.stats,
  };
}

/** What a device holds of the server's log after `rev`, in its order. */
async function logOf(storage: StorageAdapter, rev: number) {
  const log: { rev: number; entry: HistoryEntry }[] = [];
  for (const revision of await value(storage.sync.revisions()))
    if (revision.rev > rev)
      for (const entry of await value(storage.sync.entries(revision)))
        log.push({ rev: revision.rev, entry });
  return log;
}

// ------------------------------------------------------------------ Trials

/** Why a run fails, or null. */
export async function storedFailureOf(
  steps: readonly Step[],
  options: TrialOptions,
): Promise<string | null> {
  const outcome = await storedOutcomeOf(steps, options);
  return "failure" in outcome ? outcome.failure : null;
}

/** An unexpected throw is a failure too. */
export async function storedOutcomeOf(
  steps: readonly Step[],
  options: TrialOptions,
): Promise<{ readonly stats: StoredStats } | { readonly failure: string }> {
  try {
    return { stats: await run(steps, options) };
  } catch (error) {
    if (error instanceof TrialError) return { failure: error.message };
    return {
      failure:
        error instanceof Error ? (error.stack ?? error.message) : `${error}`,
    };
  }
}

/** One seeded run. Throws with the seed and the shortest failing sequence. */
export async function storedTrial(
  seed: number,
  length: number,
  options: TrialOptions,
): Promise<StoredStats> {
  const steps = stepsFrom(seed, length, options.only);
  const outcome = await storedOutcomeOf(steps, options);
  if ("stats" in outcome) return outcome.stats;
  const kept = await reduceLater(
    steps,
    async (some) => (await storedFailureOf(some, options)) !== null,
  );
  throw new Error(
    `seed ${seed}, ${length} steps: ${await storedFailureOf(kept, options)}\n` +
      `${kept.length} steps are enough:\n${printSteps(kept)}\n`,
  );
}

/** Runs `count` seeds from `from`, and adds up what they went through. */
export async function storedTrials(
  options: TrialOptions & {
    readonly from: number;
    readonly count: number;
    readonly length: number;
    readonly onRun?: (seed: number) => void;
  },
): Promise<StoredStats> {
  let total: StoredStats | null = null;
  const sum = <T extends object>(a: T | undefined, b: T): T =>
    Object.fromEntries(
      Object.entries(b).map(([name, value]) => {
        const old = a && Reflect.get(a, name);
        return [
          name,
          typeof value === "number"
            ? Number(old ?? 0) + value
            : sum(old as object | undefined, value as object),
        ];
      }),
    ) as T;
  for (let seed = options.from; seed < options.from + options.count; seed++) {
    const stats = await storedTrial(seed, options.length, options);
    total = sum<StoredStats>(total ?? undefined, stats);
    options.onRun?.(seed);
  }
  return total ?? fail("no seeds to run");
}

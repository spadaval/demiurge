/**
 * Versions: the world's versions, every change to it, and the world as it was
 * at any moment (DESIGN.md, Sidebar). Looking changes nothing.
 */
import { ArrowLeft, Bookmark, Check, Plus, X } from "lucide-react";
import type { Result } from "neverthrow";
import { type ReactNode, useEffect, useId, useRef, useState } from "react";
import type { HistoryChange, WorldState } from "~/storage/change-log";
import type { StorageError } from "~/storage/types";
import {
  MAIN,
  type NamedMoment,
  type VersionList,
  type VersionPlace,
  versionProblem,
  type WorldVersion,
} from "~/storage/versions";
import { isOffered } from "~/undo/bring";
import type { Names, ShownRecord } from "~/undo/describe";
import { mergePair } from "~/undo/merge";
import { COUNTED, mainChangesSince } from "~/undo/world";
import { describeStorageError } from "./environment";
import { requestVersion } from "./history-session";
import { day, span, time } from "./history-time";
import { useServices, useStore } from "./hooks";
import { MenuButton, type MenuItem, menuItems, useMenu } from "./menu";
import { closeModal, modalEscape } from "./modal";
import { RecordChanges, RunChange } from "./run-change";
import { WORLD_KEY } from "./undo";
import { preventDeparture } from "./work-guards";
import {
  compareStates,
  daysOf,
  describeState,
  type KindView,
  loadRecords,
  loadWorldRows,
  namesOf,
  type WorldRow,
} from "./world-history";

class Problem extends Error {}
function value<T>(result: Result<T, StorageError>): T {
  if (result.isErr())
    throw new Problem(
      versionProblem(result.error) ?? describeStorageError(result.error),
    );
  return result.value;
}

/** What the dialog was opened on. Nothing in it changes by itself. */
interface View {
  /** Counts readings, so that a new one starts fresh. */
  readonly read: number;
  readonly list: VersionList;
  readonly place: VersionPlace;
  readonly selected: WorldVersion;
  readonly names: Names;
  readonly agentOnly: boolean;
  readonly rows: readonly WorldRow[];
  readonly next: number | null;
}

/** A moment of the selected version: right after entry `seq`. */
interface At {
  readonly seq: number;
  readonly change: string;
  readonly at: number;
}

type Page =
  | { readonly kind: "changes" }
  | {
      readonly kind: "moment";
      readonly at: At;
      readonly held: readonly KindView[];
    }
  | {
      readonly kind: "compare";
      readonly from: string;
      readonly to: string;
      readonly held: readonly KindView[];
    };

type Form =
  | { readonly kind: "version"; readonly from: string; readonly at?: At }
  | { readonly kind: "rename" }
  | { readonly kind: "moment"; readonly at: At; readonly held?: NamedMoment };

interface Question {
  readonly text: string;
  readonly yes: string;
  /** The change it is about, whose row it is asked under. */
  readonly change?: string;
  readonly work: () => Promise<void>;
}

const when = (at: number) => `${day(at)}, ${time(at)}`;
const CHANGES: Page = { kind: "changes" };

export default function VersionsDialog({
  close,
  onName,
}: {
  close: () => void;
  onName: (name: string) => void;
}) {
  const services = useServices();
  const { sync, undo, workspace } = services;
  const { storage } = services.bible;
  const modal = useRef<HTMLDialogElement>(null);
  const [view, setView] = useState<View | null>(null);
  const [page, setPage] = useState<Page>(CHANGES);
  const [form, setForm] = useState<Form | null>(null);
  const [question, setQuestion] = useState<Question | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const note = useStore(undo.notes).get(WORLD_KEY);
  const working = useStore(undo.working);
  const task = useRef(false);
  /** What opened a page, a form or a question, to go back to. */
  const opener = useRef<Element | null>(null);
  const dismiss = useRef(close);
  dismiss.current = close;

  // What a version's action asks, and what a moment held, open at the top.
  useEffect(() => {
    if (busy) return;
    if (!form && !question && page === CHANGES) {
      const from = opener.current;
      opener.current = null;
      if (!(from instanceof HTMLElement)) return;
      from.focus();
      // What was pressed is gone once its work is done: carry on nearby.
      const dialog = modal.current;
      if (dialog && !dialog.contains(document.activeElement))
        (
          dialog.querySelector<HTMLElement>(".versions-head button") ??
          dialog.querySelector<HTMLElement>(
            '.versions-item[aria-current="true"]',
          )
        )?.focus();
      return;
    }
    const panel = modal.current?.querySelector(".versions-main");
    if (panel && question?.change === undefined) panel.scrollTop = 0;
    if (form) panel?.querySelector("input")?.focus();
    else if (question)
      panel
        ?.querySelector<HTMLElement>(".versions-question .button-primary")
        ?.focus();
    else panel?.querySelector<HTMLElement>("[data-opened]")?.focus();
  }, [busy, form, question, page]);
  useEffect(() => {
    const onEscape = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented || event.isComposing)
        return;
      event.preventDefault();
      event.stopPropagation();
      if (!task.current) dismiss.current();
    };
    document.addEventListener("keydown", onEscape);
    return () => document.removeEventListener("keydown", onEscape);
  }, []);

  // A change undone in the list is the writer's own, so what they looked at
  // still stands and they can go on to switch.
  const undid = useRef(false);
  useEffect(() => {
    if (working !== null) {
      undid.current = true;
      return;
    }
    if (!undid.current) return;
    undid.current = false;
    let current = true;
    void storage.sync.place().then((found) => {
      if (!current || found.isErr()) return;
      const { device, last, version } = found.value;
      setView(
        (view) => view && { ...view, place: { device, seq: last, version } },
      );
    });
    return () => {
      current = false;
    };
  }, [storage, working]);

  const run = async (work: () => Promise<void>) => {
    if (task.current) return;
    if (!form && !question && page === CHANGES)
      opener.current = document.activeElement;
    task.current = true;
    setBusy(true);
    setError("");
    undo.forget(WORLD_KEY);
    try {
      await work();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      task.current = false;
      setBusy(false);
    }
  };

  const reset = (next: Page = CHANGES) => {
    setForm(null);
    setQuestion(null);
    setPage(next);
  };

  const placeNow = async (): Promise<VersionPlace> => {
    const { device, last, version } = value(await storage.sync.place());
    return { device, seq: last, version };
  };
  const stateOf = async (id: string): Promise<WorldState> => {
    const state = value(await storage.versions.state(id));
    if (!state) throw new Problem("This version can't be read.");
    return state;
  };

  /** Reads everything again, on the version `id`. */
  const show = async (
    options: { readonly id?: string; readonly agentOnly?: boolean } = {},
  ) => {
    await workspace.flushAll();
    const list = value(await storage.versions.list());
    const id = options.id ?? view?.selected.id ?? list.active;
    const selected =
      list.versions.find((version) => version.id === id) ??
      list.versions.find((version) => version.id === list.active);
    if (!selected) throw new Problem("Versions couldn't be read.");
    const agentOnly = options.agentOnly ?? view?.agentOnly ?? false;
    const names = namesOf(await stateOf(selected.id));
    const { rows, next } = value(
      await loadWorldRows(storage, { version: selected.id, names, agentOnly }),
    );
    reset();
    setView({
      read: (view?.read ?? 0) + 1,
      list,
      place: await placeNow(),
      selected,
      names,
      agentOnly,
      rows,
      next,
    });
    onName(
      list.versions.find((version) => version.id === list.active)?.name ??
        "Main",
    );
  };
  const start = useRef(() => run(() => show()));
  useEffect(() => {
    const dialog = modal.current;
    dialog?.showModal();
    // Not on Refresh, its first button, which nobody came here to press.
    dialog?.querySelector<HTMLElement>(".dialog-title")?.focus();
    void start.current();
    return () => closeModal(dialog);
  }, []);

  const earlier = async () => {
    if (!view || view.next === null) return;
    const { rows, next } = value(
      await loadWorldRows(storage, {
        version: view.selected.id,
        names: view.names,
        agentOnly: view.agentOnly,
        before: view.next,
      }),
    );
    setView({ ...view, rows: [...view.rows, ...rows], next });
  };

  /** Refuses while anything would be lost, and saves what can be saved. */
  const settle = async (
    doing: "switching versions" | "changing the whole world",
  ) => {
    const guard = () => {
      const problem = preventDeparture(services, doing);
      if (problem) throw new Problem(problem);
    };
    guard();
    await workspace.flushAll();
    guard();
    if (workspace.hasUnsavedChanges())
      throw new Problem(
        "An open document has writing that couldn't be saved. Check its save status first.",
      );
  };

  /** Hands the world to a new page, which has nothing open in it yet. */
  const leave = async (action: "switch" | "main", id: string) => {
    if (!view) return;
    await settle("switching versions");
    const place = await placeNow();
    if (
      place.version !== view.place.version ||
      place.seq !== view.place.seq ||
      place.device !== view.place.device
    )
      throw new Problem(
        "New work was saved after this view opened. Refresh and look at it before switching.",
      );
    requestVersion({ action, id, place }, workspace.worldId);
  };

  /** `then` is the version to show once it is done. */
  const command = async (work: () => Promise<string | null>, then?: string) => {
    await settle("changing the whole world");
    const change = await work();
    const said = undo.notes.get().get(WORLD_KEY);
    if (change === null && said?.kind === "problem") {
      undo.forget(WORLD_KEY);
      throw new Problem(said.text);
    }
    await show(change !== null && then !== undefined ? { id: then } : {});
  };

  const opening = () => {
    if (!form && !question && page === CHANGES && !task.current)
      opener.current = document.activeElement;
  };
  const ask = (next: Question) => {
    opening();
    setForm(null);
    setQuestion(next);
  };
  const begin = (next: Form) => {
    opening();
    setQuestion(null);
    setForm(next);
  };

  const askSwitch = ({ id, name }: WorldVersion) =>
    ask({
      text: `Switch to “${name}”? The workspace reloads on it. This version stays as it is, for when you come back.`,
      yes: "Switch",
      work: () => leave("switch", id),
    });

  const askMain = async ({ id, name, base }: WorldVersion) => {
    if (!view) return;
    const count =
      base === null ? null : value(await mainChangesSince(storage, base));
    const since =
      count === null
        ? "This version is from before Demiurge kept where a version left Main, so it can't count what Main has changed since."
        : count === 0
          ? "Main hasn't changed since they were last the same."
          : `Main has changed ${count > COUNTED ? `more than ${COUNTED} times` : count === 1 ? "once" : `${count} times`} since they were last the same. Those changes stay in its history, and undoing this brings them back.`;
    ask({
      text: `Make Main say what “${name}” says now? ${since} Main keeps its conversations and gains this version's.${view.list.active === MAIN ? "" : " The workspace reloads on Main."}`,
      yes: "Use as Main",
      work: () =>
        view.list.active === MAIN
          ? command(() => undo.makeMain(id))
          : leave("main", id),
    });
  };

  const askMerge = ({ id, name }: WorldVersion) => {
    if (!view) return;
    const { active, versions } = view.list;
    const pair = mergePair(view.list, id);
    if ("problem" in pair) throw new Problem(pair.problem);
    const into = versions.find((version) => version.id === active)?.name;
    ask({
      text: `Bring what changed in “${name}” into “${into}”? “${name}” stays as it is. Where both changed the same text, the one from “${name}” goes in place and the other is listed under Settings, Worlds, for you to choose. It is one change, which you can undo.`,
      yes: "Bring in",
      work: () =>
        command(async () => {
          const change = await undo.merge(id);
          await sync.look();
          return change;
        }, active),
    });
  };

  const askBring = ({ id }: HistoryChange) => {
    if (!view) return;
    const { name, id: version } = view.selected;
    const { active, versions } = view.list;
    const into = versions.find((version) => version.id === active)?.name;
    ask({
      text: `Bring this change into “${into}”? “${name}” stays as it is. Where “${into}” has changed the same text, this one goes in place and the other is listed under Settings, Worlds, for you to choose. It is one change, which you can undo.`,
      yes: "Bring in",
      change: id,
      work: () =>
        command(async () => {
          const change = await undo.bring({ version, change: id });
          await sync.look();
          return change;
        }, active),
    });
  };

  const askRestore = (at: At) => {
    if (!view) return;
    const { id } = view.selected;
    ask({
      text: `Take the world back to ${when(at.at)}? Everything written since is taken out as one change, which you can undo. Conversations stay.`,
      yes: "Restore",
      work: () =>
        command(() => undo.restoreWorld({ version: id, seq: at.seq })),
    });
  };

  const open = (at: At) =>
    run(async () => {
      if (!view) return;
      const state = value(
        await storage.history.worldAt({
          version: view.selected.id,
          seq: at.seq,
        }),
      );
      if (!state) throw new Problem("The history doesn't have that moment.");
      reset({ kind: "moment", at, held: describeState(state) });
    });

  const compare = (from: string, before: () => Promise<WorldState>) =>
    run(async () => {
      if (!view) return;
      const { active, versions } = view.list;
      const to = versions.find(({ id }) => id === active)?.name ?? "Main";
      const held = compareStates(await before(), await stateOf(active));
      reset({ kind: "compare", from, to, held });
    });

  const submit = (text: string) =>
    run(async () => {
      if (!view || !form) return;
      if (form.kind === "rename") {
        value(await storage.versions.edit(view.selected.id, { name: text }));
        return show();
      }
      if (form.kind === "version") {
        const id = crypto.randomUUID();
        value(
          await storage.versions.create({
            id,
            name: text || `Version ${view.list.versions.length + 1}`,
            from: {
              version: form.from,
              ...(form.at ? { seq: form.at.seq } : {}),
            },
          }),
        );
        return show({ id });
      }
      const { seq, change } = form.at;
      value(
        await storage.versions.name({
          id: form.held?.id ?? crypto.randomUUID(),
          name: text,
          version: view.selected.id,
          change,
          seq,
        }),
      );
      return show();
    });

  const selected = view?.selected;
  const active = view?.list.active;
  const current = selected !== undefined && selected.id === active;
  // One filled button at a time: a form's or a question's comes first.
  const main = form || question ? "button" : ("button button-primary" as const);

  /** Asked right under what asked it: a change, a moment, or the version. */
  const asking = (
    <>
      {form && (
        <NameForm
          key={JSON.stringify(form)}
          form={form}
          name={form.kind === "rename" ? (selected?.name ?? "") : ""}
          onSubmit={(text) => void submit(text)}
          onCancel={() => setForm(null)}
        />
      )}
      {question && (
        <div className="versions-question" role="alert">
          <p>{question.text}</p>
          <div className="actions">
            <button
              type="button"
              className="button button-ghost"
              onClick={() => setQuestion(null)}
            >
              Cancel
            </button>
            <button
              type="button"
              className="button button-primary"
              onClick={() => void run(question.work)}
            >
              {question.yes}
            </button>
          </div>
        </div>
      )}
    </>
  );
  return (
    <dialog
      ref={modal}
      className="dialog versions-dialog"
      aria-label="Versions"
      {...modalEscape(() => {
        if (!task.current) close();
      })}
    >
      <header className="dialog-head versions-header">
        <h1 className="dialog-title" tabIndex={-1}>
          Versions
        </h1>
        <button
          type="button"
          className="button button-ghost button-small"
          disabled={busy}
          onClick={() => void run(() => show())}
        >
          Refresh
        </button>
        <button
          type="button"
          className="icon-button"
          aria-label="Close versions"
          title="Close"
          disabled={busy}
          onClick={close}
        >
          <X size={16} aria-hidden="true" />
        </button>
      </header>
      {error && (
        <p role="alert" className="versions-alert">
          {error}
        </p>
      )}
      <output className="versions-output">
        {note?.kind === "done" ? note.text : ""}
      </output>
      {busy && <progress aria-label="Updating versions" />}
      {view && selected && (
        <fieldset className="versions-body" disabled={busy}>
          <nav aria-label="World versions">
            {view.list.versions.map((version) => (
              <button
                key={version.id}
                type="button"
                className="versions-item"
                data-archived={version.archived || undefined}
                aria-current={version.id === selected.id ? "true" : undefined}
                onClick={() => void run(() => show({ id: version.id }))}
              >
                <span>{version.name}</span>
                {version.id === active ? (
                  <Check size={16} aria-label="Open now" />
                ) : (
                  version.archived && <small>Archived</small>
                )}
              </button>
            ))}
            <button
              type="button"
              className="versions-item"
              onClick={() =>
                void run(async () => {
                  await show({ id: view.list.active });
                  begin({ kind: "version", from: view.list.active });
                })
              }
            >
              <Plus size={16} aria-hidden="true" />
              <span>New version</span>
            </button>
          </nav>
          <section
            className="versions-main"
            key={`${selected.id}/${view.read}`}
          >
            {view.list.dropped && (
              <div className="versions-dropped">
                <p>
                  {droppedText(view.list.dropped.names)} Every change since is
                  here.
                </p>
                <button
                  type="button"
                  className="button button-small"
                  onClick={() =>
                    void run(async () => {
                      value(await storage.versions.dismissDropped());
                      await show();
                    })
                  }
                >
                  Got it
                </button>
              </div>
            )}
            <div className="versions-summary">
              <header className="versions-head">
                <h2>{selected.name}</h2>
                {!current && (
                  <div className="actions">
                    {!selected.archived && (
                      <button
                        type="button"
                        className={main}
                        onClick={() => askSwitch(selected)}
                      >
                        Switch to this version
                      </button>
                    )}
                    <button
                      type="button"
                      className="button"
                      onClick={() =>
                        void compare(selected.name, () => stateOf(selected.id))
                      }
                    >
                      Compare with current
                    </button>
                    {mergeOffered(view.list, selected.id) && (
                      <button
                        type="button"
                        className="button"
                        onClick={() => void run(async () => askMerge(selected))}
                      >
                        Bring its changes in…
                      </button>
                    )}
                  </div>
                )}
                {selected.id !== MAIN && (
                  <MenuButton
                    label={`Actions for ${selected.name}`}
                    items={() =>
                      menuItems(
                        !selected.archived && {
                          label: "Rename",
                          run: () => begin({ kind: "rename" }),
                        },
                        !selected.archived && {
                          label: "Use this version as Main…",
                          run: () => void run(() => askMain(selected)),
                        },
                        !current && {
                          label: selected.archived ? "Reopen" : "Archive",
                          run: () =>
                            void run(async () => {
                              value(
                                await storage.versions.edit(selected.id, {
                                  archived: !selected.archived,
                                }),
                              );
                              await show();
                            }),
                        },
                      )
                    }
                  />
                )}
              </header>
              {(current || selected.archived) && (
                <p className="versions-status">
                  {current ? "Open now" : "Archived version"}
                </p>
              )}
              {selected.note && <blockquote>{selected.note}</blockquote>}
              {page.kind !== "moment" &&
                question?.change === undefined &&
                asking}
            </div>
            {page.kind !== "changes" && (
              <button
                type="button"
                className="button button-ghost button-small versions-back"
                onClick={() => reset()}
              >
                <ArrowLeft size={16} aria-hidden="true" />
                Changes
              </button>
            )}
            {
              // Kept while a moment is open, so going back is to the same row.
              <div hidden={page.kind !== "changes"}>
                <Moments
                  moments={view.list.moments.filter(
                    ({ version }) => version === selected.id,
                  )}
                  onOpen={(moment) => void open(moment)}
                  onRename={(held) => begin({ kind: "moment", at: held, held })}
                  onRemove={({ id }) =>
                    void run(async () => {
                      value(await storage.versions.unname(id));
                      await show();
                    })
                  }
                />
                <div className="section-title">
                  <h3>Changes</h3>
                  <button
                    type="button"
                    className="button button-ghost button-small"
                    aria-pressed={view.agentOnly}
                    onClick={() =>
                      void run(() => show({ agentOnly: !view.agentOnly }))
                    }
                  >
                    {view.agentOnly && <Check size={16} aria-hidden="true" />}
                    Only the agent's
                  </button>
                </div>
                <Changes
                  key={String(view.agentOnly)}
                  view={view}
                  onOpen={(at) => void open(at)}
                  onBring={askBring}
                  asked={question?.change ?? null}
                  asking={asking}
                  onTurn={() => {
                    if (question?.change === undefined) return;
                    opener.current = null;
                    setQuestion(null);
                  }}
                />
                {view.next !== null ? (
                  <button
                    type="button"
                    className="button button-ghost button-small versions-more"
                    onClick={() => void run(earlier)}
                  >
                    Earlier changes
                  </button>
                ) : (
                  view.rows.length === 0 && (
                    <p className="empty">
                      {view.agentOnly
                        ? "The agent hasn't changed this version."
                        : "Nothing has changed in this version yet."}
                    </p>
                  )
                )}
              </div>
            }
            {page.kind === "moment" && (
              <>
                <h3 data-opened tabIndex={-1} className="versions-opened">
                  The world on {when(page.at.at)}
                </h3>
                <div className="actions">
                  {current && (
                    <button
                      type="button"
                      className={`${main} button-small`}
                      onClick={() => askRestore(page.at)}
                    >
                      Restore this moment
                    </button>
                  )}
                  <button
                    type="button"
                    className="button button-small"
                    onClick={() =>
                      begin({
                        kind: "version",
                        from: selected.id,
                        at: page.at,
                      })
                    }
                  >
                    New version from here
                  </button>
                  <button
                    type="button"
                    className="button button-small"
                    onClick={() => begin({ kind: "moment", at: page.at })}
                  >
                    Name this moment
                  </button>
                  <button
                    type="button"
                    className="button button-small"
                    onClick={() =>
                      void compare(when(page.at.at), async () => {
                        const state = value(
                          await storage.history.worldAt({
                            version: selected.id,
                            seq: page.at.seq,
                          }),
                        );
                        if (!state)
                          throw new Problem(
                            "The history doesn't have that moment.",
                          );
                        return state;
                      })
                    }
                  >
                    Compare with current
                  </button>
                </div>
                {asking}
                <Kinds
                  held={page.held}
                  whole
                  none="There was nothing in the world yet."
                />
              </>
            )}
            {page.kind === "compare" && (
              <>
                <h3 data-opened tabIndex={-1} className="versions-opened">
                  From “{page.from}” to “{page.to}” as it is now
                </h3>
                <Kinds held={page.held} none="They say the same." />
              </>
            )}
          </section>
        </fieldset>
      )}
    </dialog>
  );
}

/**
 * Whether a version can be brought into the open one, or could but for a
 * record older than Demiurge kept. That is said when it is asked for.
 */
function mergeOffered(list: VersionList, id: string): boolean {
  const pair = mergePair(list, id);
  return !("problem" in pair) || pair.unknown === true;
}

const LIST = new Intl.ListFormat("en-GB", { type: "conjunction" });
function droppedText(names: readonly string[]): string {
  const older =
    "Checkpoints from before Demiurge recorded every change are no longer kept";
  if (names.length === 0) return `${older}.`;
  const versions = LIST.format(names.map((name) => `“${name}”`));
  return `${older}, nor ${names.length === 1 ? "is the version" : "are the versions"} ${versions}, which you hadn't opened since.`;
}

function NameForm({
  form,
  name,
  onSubmit,
  onCancel,
}: {
  form: Form;
  name: string;
  onSubmit: (text: string) => void;
  onCancel: () => void;
}) {
  const id = useId();
  const held = form.kind === "moment" ? form.held?.name : undefined;
  const label =
    form.kind === "rename"
      ? "Version name"
      : form.kind === "moment"
        ? "Name for this moment"
        : form.at
          ? `Name for a version from ${when(form.at.at)}`
          : "Name for a version of the world as it is now";
  return (
    <form
      className="versions-form"
      onSubmit={(event) => {
        event.preventDefault();
        const text = new FormData(event.currentTarget).get("name");
        onSubmit(String(text ?? "").trim());
      }}
    >
      <div className="field">
        <label htmlFor={id}>
          {label}
          {form.kind === "version" && " (optional)"}
        </label>
        <input
          id={id}
          name="name"
          maxLength={200}
          required={form.kind !== "version"}
          defaultValue={held ?? name}
        />
      </div>
      <div className="actions">
        <button
          type="button"
          className="button button-ghost"
          onClick={onCancel}
        >
          Cancel
        </button>
        <button type="submit" className="button button-primary">
          {form.kind === "version" ? "Create version" : "Save name"}
        </button>
      </div>
    </form>
  );
}

function Moments({
  moments,
  onOpen,
  onRename,
  onRemove,
}: {
  moments: readonly NamedMoment[];
  onOpen: (moment: NamedMoment) => void;
  onRename: (moment: NamedMoment) => void;
  onRemove: (moment: NamedMoment) => void;
}) {
  if (moments.length === 0) return null;
  return (
    <>
      <h3 className="section-title">Named moments</h3>
      <ul className="rows versions-moments">
        {moments.map((moment) => (
          <Moment
            key={moment.id}
            moment={moment}
            items={() => [
              { label: "See the world then", run: () => onOpen(moment) },
              { label: "Rename", run: () => onRename(moment) },
              { label: "Remove name", run: () => onRemove(moment) },
            ]}
            onOpen={() => onOpen(moment)}
          />
        ))}
      </ul>
    </>
  );
}

/** Its name opens it. What else it offers is in its "⋯" and its right-click. */
function Moment({
  moment,
  items,
  onOpen,
}: {
  moment: NamedMoment;
  items: () => readonly MenuItem[];
  onOpen: () => void;
}) {
  const menu = useMenu();
  const label = `Actions for ${moment.name}`;
  return (
    <li className="row" {...menu.context(label, items)}>
      <span>
        <button
          type="button"
          className="versions-moment"
          aria-label={`See the world then: ${moment.name}`}
          onClick={onOpen}
        >
          {moment.name}
        </button>
        <small>{when(moment.at)}</small>
      </span>
      <MenuButton label={label} items={items} />
      {menu.node}
    </li>
  );
}

interface RowActions {
  readonly view: View;
  readonly onOpen: (at: At) => void;
  /** Asks to bring a change of a version that isn't open into the open one. */
  readonly onBring: (change: HistoryChange) => void;
  /** The change that is asked about, and the question. */
  readonly asked: string | null;
  readonly asking: ReactNode;
}

function Changes({
  onTurn,
  ...actions
}: RowActions & {
  /** Another row is opened, or this one closed. */
  onTurn: () => void;
}) {
  const { view } = actions;
  const [chosen, setChosen] = useState<string | null>(null);
  const named = new Map(
    view.list.moments.map((moment) => [
      `${moment.version}/${moment.change}`,
      moment.name,
    ]),
  );
  return daysOf(view.rows).map((each, i) => (
    // Clocks jump, so a day can come twice.
    // biome-ignore lint/suspicious/noArrayIndexKey: see above
    <section key={i} className="versions-day" aria-label={each.name}>
      <h4>{each.name}</h4>
      {each.groups.map(({ who, rows }) => (
        <div key={rows[0]?.key} className="versions-group">
          <h5>{who}</h5>
          <ol>
            {rows.map((row) => {
              const [change] = row.changes;
              const name = named.get(`${change?.version}/${row.key}`);
              return (
                <li key={row.key}>
                  <button
                    type="button"
                    className="versions-row"
                    aria-expanded={chosen === row.key}
                    onClick={() => {
                      onTurn();
                      setChosen(chosen === row.key ? null : row.key);
                    }}
                  >
                    <span className="versions-row-title">{row.title}</span>
                    {row.detail && <span>{row.detail}</span>}
                    {name && (
                      <span className="versions-row-name">
                        <Bookmark size={12} aria-label="Named" /> {name}
                      </span>
                    )}
                    <span className="versions-row-when">
                      {span(row.startedAt, row.endedAt)}
                    </span>
                  </button>
                  {chosen === row.key && <Chosen {...actions} row={row} />}
                </li>
              );
            })}
          </ol>
        </div>
      ))}
    </section>
  ));
}

/**
 * What one row did, taking it back or bringing it into the open version, and
 * the world right after it.
 */
function Chosen({
  view,
  row,
  onOpen,
  onBring,
  asked,
  asking,
}: RowActions & { row: WorldRow }) {
  const { bible, undo } = useServices();
  const live = view.selected.id === view.list.active;
  const [records, setRecords] = useState<readonly ShownRecord[] | null>(null);
  const [problem, setProblem] = useState("");
  // Undo works on the open version. Elsewhere this only says what was done.
  useEffect(() => {
    let current = true;
    if (live) for (const { id } of row.changes) void undo.load(id);
    else
      void loadRecords(bible.storage, row, view.names).then((found) => {
        if (!current) return;
        if (found.isErr()) setProblem(describeStorageError(found.error));
        else setRecords(found.value);
      });
    return () => {
      current = false;
    };
  }, [bible, undo, live, row, view.names]);
  return (
    <div className="versions-chosen">
      <div className="actions">
        <button
          type="button"
          className="text-action"
          onClick={() =>
            onOpen({ seq: row.seq, change: row.key, at: row.endedAt })
          }
        >
          See the world then
        </button>
        {!live &&
          row.changes.filter(isOffered).map((change) => (
            <button
              key={change.id}
              type="button"
              className="text-action"
              onClick={() => onBring(change)}
            >
              {row.changes.length === 1
                ? "Bring this change in…"
                : `Bring in ${span(change.startedAt, change.endedAt)}…`}
            </button>
          ))}
      </div>
      {row.changes.some(({ id }) => id === asked) && asking}
      {live &&
        row.changes.map(({ id, startedAt, endedAt }) => (
          <RunChange
            key={id}
            change={id}
            running={false}
            label={`What changed, ${span(startedAt, endedAt)}`}
          />
        ))}
      {problem && <p role="alert">{problem}</p>}
      {records && records.length > 0 && <RecordChanges records={records} />}
    </div>
  );
}

/** Rows of one kind shown at first: a world can hold thousands of facts. */
const THINGS = 60;

function Kinds({
  held,
  none,
  whole = false,
}: {
  held: readonly KindView[];
  none: string;
  /** Everything is there; nothing was added or removed. */
  whole?: boolean;
}) {
  if (held.length === 0) return <p className="empty">{none}</p>;
  return held.map((each) => <Kind key={each.kind} view={each} whole={whole} />);
}

const DID = { added: "Added", removed: "Removed", changed: "Changed" } as const;

function Kind({
  view: { kind, things },
  whole,
}: {
  view: KindView;
  whole: boolean;
}) {
  const [count, setCount] = useState(THINGS);
  const left = things.length - count;
  return (
    <section className="versions-kind" aria-label={kind}>
      <h4 className="section-title">
        {kind} <span className="count">{things.length}</span>
      </h4>
      <ul className="rows">
        {things.slice(0, count).map((thing) => (
          <li key={thing.key}>
            <Thing name={thing.name} did={whole ? null : DID[thing.did]}>
              {whole ? (
                <Text records={thing.records} />
              ) : (
                <RecordChanges records={thing.records} />
              )}
            </Thing>
          </li>
        ))}
      </ul>
      {left > 0 && (
        <button
          type="button"
          className="text-action"
          onClick={() => setCount(count + THINGS)}
        >
          Show {Math.min(left, THINGS)} more of {left}
        </button>
      )}
    </section>
  );
}

function Thing({
  name,
  did,
  children,
}: {
  name: string;
  did: string | null;
  children: React.ReactNode;
}) {
  const [open, setOpen] = useState(false);
  return (
    <details onToggle={(event) => setOpen(event.currentTarget.open)}>
      <summary>
        {name}
        {did && <small> {did}</small>}
      </summary>
      {/* A long book has more text than a page can hold at once. */}
      {open && children}
    </details>
  );
}

function Text({ records }: { records: readonly ShownRecord[] }) {
  const parts = records.flatMap(({ key, parts }) =>
    parts.flatMap(({ key: part, label, after }) =>
      after ? [{ key: `${key}/${part}`, label, text: after }] : [],
    ),
  );
  if (parts.length === 0)
    return <p className="empty">Nothing more was written about it.</p>;
  return parts.map(({ key, label, text }) => (
    <div key={key} className="versions-text">
      {label && <h5>{label}</h5>}
      <p>{text}</p>
    </div>
  ));
}

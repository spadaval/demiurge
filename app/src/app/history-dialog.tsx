import {
  ArrowLeft,
  Check,
  Clock3,
  Download,
  Plus,
  Upload,
  X,
} from "lucide-react";
import type { Result } from "neverthrow";
import { useEffect, useRef, useState } from "react";
import { exportBundle, importBundle } from "~/history/bundle";
import { compare, type Difference, preview } from "~/history/diff";
import type { Revision } from "~/history/git";
import {
  type Change,
  type Checkout,
  draft,
  type Repository,
} from "~/history/repository";
import type { Draft, Operation, RevisionState } from "~/storage/revisions";
import { generating, preventSwitch } from "./history-control";
import { requestCheckout } from "./history-session";
import { useServices } from "./hooks";
import {
  MenuButton,
  type MenuItem,
  menuItems,
  SEPARATOR,
  useMenu,
} from "./menu";
import { closeModal, modalEscape } from "./modal";
import { when } from "./when";

const date = (ms: number) =>
  new Date(ms).toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
function value<T>(result: Result<T, { message: string }>): T {
  if (result.isErr()) throw new Error(result.error.message);
  return result.value;
}
function download(data: Uint8Array<ArrayBuffer>) {
  const url = URL.createObjectURL(
    new Blob([data], { type: "application/octet-stream" }),
  );
  const link = document.createElement("a");
  link.href = url;
  link.download = `demiurge-${new Date().toISOString().slice(0, 10)}.bundle`;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 0);
}
interface View {
  state: RevisionState;
  selected: Draft;
  log: Revision[];
  ops: Operation[];
  baseMatches: boolean;
  hasChanges: boolean;
}
interface Comparison {
  from: string;
  to: string;
  left: string;
  right: string;
  differences: Difference[];
}
type Form = "checkpoint" | "fork" | "rename" | "propose";
const labels = {
  checkpoint: "Name checkpoint",
  fork: "Create version",
  rename: "Rename version",
  propose: "Propose to Main",
};
const prompts = {
  checkpoint: "What this checkpoint is",
  fork: "Version name (optional)",
  rename: "Version name",
  propose: "What should change?",
};

export default function HistoryDialog({
  repo,
  close,
  onName,
}: {
  repo: Repository;
  close: () => void;
  onName: (name: string) => void;
}) {
  const services = useServices();
  const modal = useRef<HTMLDialogElement>(null);
  const file = useRef<HTMLInputElement>(null);
  const [view, setView] = useState<View | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [ops, setOps] = useState(false);
  const [comparison, setComparison] = useState<Comparison | null>(null);
  const [form, setForm] = useState<{ kind: Form; from: string } | null>(null);
  const [confirm, setConfirm] = useState<{
    action: Checkout;
    label: string;
  } | null>(null);
  // Actions on older entries open above the list. Bring them into view.
  useEffect(() => {
    if (busy || !(form || confirm || comparison)) return;
    const panel = modal.current?.querySelector(".history-main");
    if (panel) panel.scrollTop = 0;
    if (form) panel?.querySelector("input")?.focus();
  }, [busy, form, confirm, comparison]);
  // The form that had the focus closes once its work is done.
  const hadForm = useRef(false);
  useEffect(() => {
    if (busy) return;
    if (
      hadForm.current &&
      !form &&
      !confirm &&
      !modal.current?.contains(
        document.activeElement?.closest("button, input, textarea, a") ?? null,
      )
    )
      modal.current
        ?.querySelector<HTMLElement>(".history-summary button")
        ?.focus();
    hadForm.current = form !== null;
  }, [busy, form, confirm]);
  const task = useRef(false);
  const dismiss = useRef(close);
  dismiss.current = close;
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
  const run = async (work: () => Promise<void>) => {
    if (task.current) return;
    task.current = true;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await work();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      task.current = false;
      setBusy(false);
    }
  };
  const reset = () => {
    setForm(null);
    setComparison(null);
    setConfirm(null);
    setOps(false);
  };
  const show = async (
    state: RevisionState,
    id = state.catalog.active,
    limit = 40,
  ) => {
    const selected = draft(state.catalog, id);
    const log = value(await repo.log(selected.head, limit));
    const operations = value(await repo.operations(state.version, limit));
    reset();
    setView({
      state,
      selected,
      log,
      ops: operations,
      baseMatches:
        !selected.proposal ||
        value(
          await repo.sameWork(draft(state.catalog, "main").head, selected.base),
        ),
      hasChanges:
        !selected.proposal ||
        !value(await repo.sameWork(selected.head, selected.base)),
    });
    onName(draft(state.catalog).name);
  };
  const flush = async (message?: string) => {
    if (generating(services))
      throw new Error("Finish or stop generation to make a checkpoint.");
    return value(await repo.checkpoint(message));
  };
  const refresh = () => run(async () => show(await flush()));
  // The open dialog pins a checkpoint. New writes must never silently change
  // the revision the writer is comparing or approving.
  const start = useRef(refresh);
  useEffect(() => {
    const dialog = modal.current;
    dialog?.showModal();
    void start.current();
    return () => closeModal(dialog);
  }, []);
  const change = async (event: Change) => {
    if (!view) return;
    const state = value(await repo.change(view.state, event));
    await show(
      state,
      event.kind === "fork"
        ? state.catalog.drafts.at(-1)?.id
        : view.selected.id,
    );
  };
  const compareRevisions = async (
    a: string,
    b: string,
    left: string,
    right: string,
  ) => {
    const old = value(await repo.read(a)),
      current = value(await repo.read(b));
    setComparison({
      from: a,
      to: b,
      left,
      right,
      differences: compare(old, current),
    });
    setForm(null);
    setConfirm(null);
  };
  const begin = (kind: Form, from: string) => {
    setConfirm(null);
    setForm({ kind, from });
  };
  const ask = (action: Checkout, label: string) => {
    setConfirm({ action, label });
    setForm(null);
  };
  const apply = async (action: Checkout) => {
    if (!view) return;
    const problem = preventSwitch(services);
    if (problem) throw new Error(problem);
    const current = await flush();
    const afterSave = preventSwitch(services);
    if (afterSave) throw new Error(afterSave);
    if (current.version !== view.state.version)
      throw new Error(
        "New work was saved after this view opened. Refresh and review it before switching.",
      );
    requestCheckout(
      {
        action,
        version: current.version,
        working: current.working,
      },
      services.workspace.worldId,
    );
  };
  const exportAll = () =>
    run(async () => {
      const state = await flush();
      download(value(await exportBundle(repo.store, state)));
      await show(state);
      setNotice(
        "Every version was exported, with its prompts and discussions. Keep the file outside this browser.",
      );
    });
  const importFile = (chosen: File) =>
    run(async () => {
      if (chosen.size > 128 * 1024 * 1024)
        throw new Error("This browser can import files up to 128 MiB.");
      const known = view?.state.catalog.drafts.length ?? 0;
      const state = value(
        await importBundle(
          repo.store,
          await flush(),
          new Uint8Array(await chosen.arrayBuffer()),
        ),
      );
      await show(state, state.catalog.drafts[known]?.id);
      setNotice(
        "Imported as separate versions. Your current work is unchanged.",
      );
    });
  const active = view ? draft(view.state.catalog) : null;
  const selected = view?.selected;
  const main = view ? draft(view.state.catalog, "main") : null;
  const current = active?.id === selected?.id;
  const proposed = selected?.proposal;
  const editable = selected?.id !== "main" && !selected?.archived;
  return (
    <dialog
      ref={modal}
      className="dialog history-dialog"
      aria-label="Versions"
      {...modalEscape(() => {
        if (!task.current) close();
      })}
    >
      <header className="dialog-head">
        <h1 className="dialog-title">Versions</h1>
        <MenuButton
          label="More about versions"
          disabled={busy || !view}
          items={() => [
            {
              label: "Activity",
              icon: Clock3,
              run: () => {
                reset();
                setOps(true);
              },
            },
            SEPARATOR,
            {
              label: "Export all versions",
              icon: Download,
              run: () => void exportAll(),
            },
            {
              label: "Import versions…",
              icon: Upload,
              run: () => file.current?.click(),
            },
            { kind: "heading", label: "Only import a file you trust" },
          ]}
        />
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
        <input
          type="file"
          hidden
          accept=".bundle"
          ref={file}
          onChange={(e) => {
            const chosen = e.currentTarget.files?.[0];
            e.currentTarget.value = "";
            if (chosen) void importFile(chosen);
          }}
        />
      </header>
      {busy && <progress aria-label="Updating versions" />}
      {error && (
        <p role="alert" className="history-alert">
          {error}{" "}
          <button
            type="button"
            className="text-action"
            disabled={busy}
            onClick={() => void refresh()}
          >
            Refresh
          </button>
        </p>
      )}
      {notice && <output className="history-output">{notice}</output>}
      {view && active && selected && main && (
        <fieldset className="history-body" disabled={busy}>
          <nav aria-label="World versions">
            {view.state.catalog.drafts.map((d) => (
              <button
                key={d.id}
                type="button"
                className="history-version"
                data-archived={d.archived || undefined}
                aria-current={!ops && selected.id === d.id ? "true" : undefined}
                onClick={() => void run(() => show(view.state, d.id))}
              >
                <span>{d.name}</span>
                {d.id === active.id ? (
                  <Check size={16} aria-label="Current version" />
                ) : (
                  (d.archived || d.proposal || d.accepted === d.head) && (
                    <small>
                      {d.archived
                        ? "Archived"
                        : d.accepted === d.head
                          ? "Adopted"
                          : "Proposal"}
                    </small>
                  )
                )}
              </button>
            ))}
            <button
              type="button"
              className="history-version"
              onClick={() =>
                void run(async () => {
                  await show(view.state);
                  begin("fork", active.head);
                })
              }
            >
              <Plus size={16} aria-hidden="true" />
              <span>New version</span>
            </button>
          </nav>
          <section className="history-main" key={ops ? "ops" : selected.id}>
            {(ops || comparison) && (
              <button
                type="button"
                className="button button-ghost button-small history-back"
                onClick={() => {
                  setOps(false);
                  setComparison(null);
                  setConfirm(null);
                }}
              >
                <ArrowLeft size={16} aria-hidden="true" />
                Checkpoints
              </button>
            )}
            {ops ? (
              <>
                <h2>Activity</h2>
                <p>
                  Go back to how all versions and proposals stood after any
                  action.
                </p>
              </>
            ) : (
              <>
                <header className="history-summary">
                  <h2>{selected.name}</h2>
                  {!form && !confirm && (
                    <div className="actions">
                      {current ? (
                        <button
                          type="button"
                          className="button button-primary"
                          onClick={() => begin("checkpoint", active.head)}
                        >
                          Name checkpoint
                        </button>
                      ) : (
                        !selected.archived && (
                          <button
                            className="button button-primary"
                            type="button"
                            onClick={() =>
                              ask(
                                { kind: "switch", id: selected.id },
                                `Open ${selected.name}`,
                              )
                            }
                          >
                            Switch version
                          </button>
                        )
                      )}
                      {!current && !comparison && (
                        <button
                          type="button"
                          className="button"
                          onClick={() =>
                            void run(() =>
                              compareRevisions(
                                active.head,
                                selected.head,
                                active.name,
                                selected.name,
                              ),
                            )
                          }
                        >
                          Compare with current
                        </button>
                      )}
                      {selected.id !== "main" && (editable || !current) && (
                        <MenuButton
                          label={`Actions for ${selected.name}`}
                          items={() =>
                            menuItems(
                              editable && {
                                label: "Rename",
                                run: () => begin("rename", selected.head),
                              },
                              editable &&
                                (proposed
                                  ? {
                                      label: "Withdraw proposal",
                                      run: () =>
                                        void run(() =>
                                          change({
                                            kind: "withdraw",
                                            id: selected.id,
                                          }),
                                        ),
                                    }
                                  : {
                                      label: "Propose to Main…",
                                      run: () =>
                                        begin("propose", selected.head),
                                    }),
                              !current && {
                                label: selected.archived ? "Reopen" : "Archive",
                                run: () =>
                                  void run(() =>
                                    change({
                                      kind: "archive",
                                      id: selected.id,
                                    }),
                                  ),
                              },
                            )
                          }
                        />
                      )}
                    </div>
                  )}
                </header>
                {proposed && <blockquote>{proposed}</blockquote>}
                {proposed && !selected.archived && (
                  <div className="history-proposal">
                    {!view.baseMatches ? (
                      "Main has changed since this version began. Compare them and carry ideas over by hand."
                    ) : !view.hasChanges ? (
                      "Make changes in this version first."
                    ) : active.id !== "main" ? (
                      "Switch to Main to review and adopt this proposal."
                    ) : comparison &&
                      comparison.from === main.head &&
                      comparison.to === selected.head ? (
                      <button
                        className="button"
                        type="button"
                        onClick={() =>
                          ask(
                            { kind: "adopt", id: selected.id },
                            `Adopt ${selected.name} on Main`,
                          )
                        }
                      >
                        Adopt proposal
                      </button>
                    ) : (
                      "Compare with current to review this proposal."
                    )}
                  </div>
                )}
              </>
            )}
            {form && (
              <form
                className="history-form"
                key={form.kind + form.from}
                onSubmit={(e) => {
                  e.preventDefault();
                  const text = String(
                    new FormData(e.currentTarget).get("name") ?? "",
                  ).trim();
                  void run(async () => {
                    if (form.kind === "checkpoint")
                      await show(await flush(text));
                    else if (form.kind === "fork")
                      await change({
                        kind: "fork",
                        from: form.from,
                        name: text,
                      });
                    else if (form.kind === "propose")
                      await change({
                        kind: "propose",
                        id: selected.id,
                        text,
                      });
                    else
                      await change({
                        kind: "rename",
                        id: selected.id,
                        name: text,
                      });
                  });
                }}
              >
                <input
                  ref={focusField}
                  name="name"
                  aria-label={labels[form.kind]}
                  maxLength={200}
                  required={form.kind !== "fork"}
                  placeholder={prompts[form.kind]}
                  defaultValue={form.kind === "rename" ? selected.name : ""}
                />
                <div className="actions">
                  <button
                    type="button"
                    className="button button-ghost"
                    onClick={() => setForm(null)}
                  >
                    Cancel
                  </button>
                  <button type="submit" className="button button-primary">
                    {labels[form.kind]}
                  </button>
                </div>
              </form>
            )}
            {confirm && (
              <div className="history-confirm">
                <p>
                  {confirm.label}? Demiurge reloads. Saved work stays in
                  Versions, but anything typed and not saved is lost.
                </p>
                <div className="actions">
                  <button
                    type="button"
                    className="button button-ghost"
                    onClick={() => setConfirm(null)}
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    className="button button-primary"
                    onClick={() => void run(() => apply(confirm.action))}
                  >
                    Continue
                  </button>
                </div>
              </div>
            )}
            {ops ? (
              <>
                <ol className="rows">
                  {view.ops.map((op, i) => (
                    <li key={op.id} className="row">
                      <span>
                        {op.text}
                        <small>
                          {when(op.at)} · {draft(op.catalog).name}
                        </small>
                      </span>
                      {i > 0 && (
                        <button
                          type="button"
                          className="button button-ghost button-small"
                          onClick={() =>
                            ask(
                              { kind: "operation", id: op.id },
                              "Restore these versions and proposals",
                            )
                          }
                        >
                          Restore
                        </button>
                      )}
                    </li>
                  ))}
                </ol>
                {view.ops.at(-1)?.parent !== "initial" && (
                  <button
                    className="button button-ghost button-small history-more"
                    type="button"
                    onClick={() =>
                      void run(async () => {
                        await show(
                          view.state,
                          selected.id,
                          view.ops.length + 40,
                        );
                        setOps(true);
                      })
                    }
                  >
                    Earlier actions
                  </button>
                )}
              </>
            ) : comparison ? (
              <Changes comparison={comparison} />
            ) : (
              <>
                <h3 className="section-title">
                  Checkpoints
                  <span className="count">Made every minute as you work</span>
                </h3>
                <ol className="rows">
                  {view.log.map((entry) => (
                    <Checkpoint
                      key={entry.id}
                      entry={entry}
                      now={entry.id === active.head}
                      items={() =>
                        menuItems(
                          entry.id !== active.head && {
                            label: "Compare with current",
                            run: () =>
                              void run(() =>
                                compareRevisions(
                                  entry.id,
                                  active.head,
                                  entry.message,
                                  active.name,
                                ),
                              ),
                          },
                          {
                            label: "New version from here…",
                            run: () => begin("fork", entry.id),
                          },
                          current &&
                            entry.id !== active.head && {
                              label: "Restore this checkpoint…",
                              run: () =>
                                ask(
                                  { kind: "restore", oid: entry.id },
                                  `Restore “${entry.message}” on ${active.name}`,
                                ),
                            },
                        )
                      }
                    />
                  ))}
                </ol>
                {view.log.at(-1)?.parent && (
                  <button
                    type="button"
                    className="button button-ghost button-small history-more"
                    onClick={() =>
                      void run(() =>
                        show(view.state, selected.id, view.log.length + 40),
                      )
                    }
                  >
                    Earlier checkpoints
                  </button>
                )}
              </>
            )}
          </section>
        </fieldset>
      )}
    </dialog>
  );
}

/** A form opens ready to type in. */
const focusField = (field: HTMLInputElement | null) => field?.focus();

/** One checkpoint. What it offers is in its "⋯" and its right-click. */
function Checkpoint({
  entry,
  now,
  items,
}: {
  entry: Revision;
  /** Whether it is what the writer has open. */
  now: boolean;
  items: () => readonly MenuItem[];
}) {
  const menu = useMenu();
  const label = `Actions for ${entry.message}`;
  return (
    <li
      className="row"
      data-automatic={entry.message === "Automatic checkpoint" || undefined}
      {...menu.context(label, items)}
    >
      <span>
        {entry.message}
        <small title={date(entry.time)}>
          {when(entry.time)}
          {now && " · Where you are now"}
        </small>
      </span>
      <MenuButton label={label} items={items} />
      {menu.node}
    </li>
  );
}

function Changes({ comparison }: { comparison: Comparison }) {
  const { differences, left, right } = comparison;
  return (
    <section className="history-changes">
      <h3 className="section-title">
        {left} → {right}
        <span className="count">
          {differences.length} {differences.length === 1 ? "change" : "changes"}
        </span>
      </h3>
      {differences.length === 0 && (
        <p className="empty">Nothing differs between them.</p>
      )}
      {differences.map((d) => (
        <details key={d.collection + d.key}>
          <summary>
            {d.title}
            <small>
              {d.after ? (d.before ? "Changed" : "Added") : "Removed"} ·{" "}
              {d.collection}
            </small>
          </summary>
          <div>
            {[d.before, d.after].map((side, i) => (
              <section key={i === 0 ? "before" : "after"}>
                <small>{i === 0 ? left : right}</small>
                <pre>{side ? preview(side) : "Not there"}</pre>
                {side && (
                  <details>
                    <summary>Full record</summary>
                    <pre>{JSON.stringify(side, null, 2)}</pre>
                  </details>
                )}
              </section>
            ))}
          </div>
        </details>
      ))}
    </section>
  );
}

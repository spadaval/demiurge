import {
  Archive,
  ArrowLeft,
  Check,
  Clock3,
  Download,
  GitBranch,
  GitCommitHorizontal,
  History,
  Plus,
  RotateCcw,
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
    return () => dialog?.close();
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
  const active = view ? draft(view.state.catalog) : null;
  const selected = view?.selected;
  const main = view ? draft(view.state.catalog, "main") : null;
  const current = active?.id === selected?.id;
  const proposed = selected?.proposal;
  return (
    <dialog
      ref={modal}
      className="history-dialog"
      aria-label="Versions"
      onCancel={(e) => {
        e.preventDefault();
        if (!task.current) close();
      }}
    >
      <header className="history-header">
        <History size={22} />
        <h1>Versions</h1>
        <button
          type="button"
          className="button"
          disabled={busy}
          onClick={() => void refresh()}
        >
          Refresh
        </button>
        <button
          type="button"
          className="history-x"
          aria-label="Close versions"
          disabled={busy}
          onClick={close}
        >
          <X size={20} />
        </button>
      </header>
      {error && (
        <p role="alert" className="history-alert">
          {error}
        </p>
      )}
      {notice && <output className="history-output">{notice}</output>}
      {busy && <progress aria-label="Updating versions" />}
      {view && active && selected && main && (
        <fieldset className="history-body" disabled={busy}>
          <nav aria-label="World versions">
            <h2>Versions</h2>
            {view.state.catalog.drafts.map((d) => (
              <button
                key={d.id}
                type="button"
                aria-current={!ops && selected.id === d.id ? "true" : undefined}
                onClick={() => void run(() => show(view.state, d.id))}
              >
                {d.archived ? <Archive size={15} /> : <GitBranch size={15} />}
                <span>
                  {d.name}
                  {d.proposal && <small>Proposal</small>}
                  {d.accepted === d.head && <small>Adopted</small>}
                </span>
                {d.id === active.id && (
                  <Check size={15} aria-label="Current version" />
                )}
              </button>
            ))}
            <button
              type="button"
              className="history-new"
              onClick={() =>
                void run(async () => {
                  await show(view.state);
                  begin("fork", active.head);
                })
              }
            >
              <Plus size={16} />
              New version
            </button>
            <h2>Recovery</h2>
            <button
              type="button"
              aria-current={ops ? "true" : undefined}
              onClick={() => {
                reset();
                setOps(true);
              }}
            >
              <Clock3 size={16} />
              Activity
            </button>
            <button
              type="button"
              onClick={() =>
                void run(async () => {
                  const state = await flush();
                  download(value(await exportBundle(repo.store, state)));
                  await show(state);
                  setNotice(
                    "Git bundle prepared. Store it outside this browser.",
                  );
                })
              }
            >
              <Download size={16} />
              Export Git bundle
            </button>
            <button type="button" onClick={() => file.current?.click()}>
              <Upload size={16} />
              Import versions
            </button>
            <input
              type="file"
              hidden
              accept=".bundle"
              ref={file}
              onChange={(e) => {
                const chosen = e.currentTarget.files?.[0];
                e.currentTarget.value = "";
                if (chosen)
                  void run(async () => {
                    if (chosen.size > 128 * 1024 * 1024)
                      throw new Error(
                        "This browser importer supports bundles up to 128 MiB.",
                      );
                    const state = value(
                      await importBundle(
                        repo.store,
                        await flush(),
                        new Uint8Array(await chosen.arrayBuffer()),
                      ),
                    );
                    await show(
                      state,
                      state.catalog.drafts[view.state.catalog.drafts.length]
                        ?.id,
                    );
                    setNotice(
                      "Imported as separate versions. Your current work is unchanged.",
                    );
                  });
              }}
            />
            <p>
              Bundles include all versions, archived work, prompts and
              discussions. Only open trusted bundles.
            </p>
          </nav>
          <section className="history-main" key={ops ? "ops" : selected.id}>
            <div className="history-summary">
              {ops ? (
                <>
                  <h2>Activity</h2>
                  <p>
                    Restore the versions and proposals as they stood after an
                    action. Later actions stay here for recovery.
                  </p>
                </>
              ) : (
                <>
                  <small>
                    {current
                      ? "Current version"
                      : selected.archived
                        ? "Archived version"
                        : proposed
                          ? "Proposal"
                          : "Version"}
                  </small>
                  <h2>{selected.name}</h2>
                  {proposed && <blockquote>{proposed}</blockquote>}
                  <div className="history-actions">
                    {current && (
                      <button
                        type="button"
                        className="button button-primary"
                        onClick={() => begin("checkpoint", active.head)}
                      >
                        <GitCommitHorizontal size={16} />
                        Name checkpoint
                      </button>
                    )}
                    {!current && !selected.archived && (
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
                    )}
                    {!current && (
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
                    {selected.id !== "main" && !selected.archived && (
                      <>
                        <button
                          type="button"
                          className="button"
                          onClick={() => begin("rename", selected.head)}
                        >
                          Rename
                        </button>
                        {!proposed && (
                          <button
                            type="button"
                            className="button"
                            onClick={() => begin("propose", selected.head)}
                          >
                            Propose to Main
                          </button>
                        )}
                        {proposed && (
                          <button
                            type="button"
                            className="button"
                            onClick={() =>
                              void run(() =>
                                change({
                                  kind: "withdraw",
                                  id: selected.id,
                                }),
                              )
                            }
                          >
                            Withdraw
                          </button>
                        )}
                      </>
                    )}
                    {!current && selected.id !== "main" && (
                      <button
                        type="button"
                        className="button"
                        onClick={() =>
                          void run(() =>
                            change({ kind: "archive", id: selected.id }),
                          )
                        }
                      >
                        {selected.archived ? "Reopen" : "Archive"}
                      </button>
                    )}
                  </div>
                  {proposed && !selected.archived && (
                    <div className="history-proposal">
                      {!view.baseMatches ? (
                        "Main differs from the starting point. Compare the versions and carry over ideas manually."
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
                    name="name"
                    aria-label={labels[form.kind]}
                    maxLength={200}
                    required={form.kind !== "fork"}
                    placeholder={
                      form.kind === "fork"
                        ? "Version name (optional)"
                        : form.kind === "propose"
                          ? "What should change?"
                          : labels[form.kind]
                    }
                    defaultValue={form.kind === "rename" ? selected.name : ""}
                  />
                  <button type="submit" className="button button-primary">
                    {labels[form.kind]}
                  </button>
                  <button
                    type="button"
                    className="button"
                    onClick={() => setForm(null)}
                  >
                    Cancel
                  </button>
                </form>
              )}
              {confirm && (
                <div className="history-confirm">
                  <p>
                    {confirm.label}? The workspace will reload. Saved work stays
                    in Versions. Unsaved form entries will close.
                  </p>
                  <div className="history-actions">
                    <button
                      type="button"
                      className="button button-primary"
                      onClick={() => void run(() => apply(confirm.action))}
                    >
                      Continue
                    </button>
                    <button
                      type="button"
                      className="button"
                      onClick={() => setConfirm(null)}
                    >
                      Cancel
                    </button>
                  </div>
                </div>
              )}
            </div>
            {ops ? (
              <>
                <ol>
                  {view.ops.map((op, i) => (
                    <li key={op.id}>
                      <Clock3 size={16} />
                      <span>
                        {op.text}
                        <small>
                          {date(op.at)} · {draft(op.catalog).name}
                        </small>
                      </span>
                      {i > 0 && (
                        <button
                          type="button"
                          className="button"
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
                    className="button"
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
              <>
                <button
                  type="button"
                  className="button history-back"
                  onClick={() => setComparison(null)}
                >
                  <ArrowLeft size={14} />
                  Checkpoints
                </button>
                <Changes comparison={comparison} />
              </>
            ) : (
              <>
                <h3>Checkpoints</h3>
                <p>
                  Changes are captured every minute while you work. Export a
                  bundle to keep a copy outside this browser.
                </p>
                <ol>
                  {view.log.map((entry) => (
                    <li key={entry.id}>
                      <GitCommitHorizontal size={18} />
                      <span>
                        {entry.message}
                        <small>
                          {date(entry.time)} · {entry.id.slice(0, 8)}
                        </small>
                      </span>
                      <div className="history-actions">
                        {entry.id !== active.head && (
                          <button
                            type="button"
                            className="button"
                            onClick={() =>
                              void run(() =>
                                compareRevisions(
                                  entry.id,
                                  active.head,
                                  entry.message,
                                  active.name,
                                ),
                              )
                            }
                          >
                            Compare
                          </button>
                        )}
                        <button
                          className="button"
                          type="button"
                          onClick={() => begin("fork", entry.id)}
                        >
                          New version
                        </button>
                        {current && entry.id !== active.head && (
                          <button
                            type="button"
                            className="button"
                            onClick={() =>
                              ask(
                                { kind: "restore", oid: entry.id },
                                `Restore “${entry.message}” on ${active.name}`,
                              )
                            }
                          >
                            <RotateCcw size={13} />
                            Restore
                          </button>
                        )}
                      </div>
                    </li>
                  ))}
                </ol>
                {view.log.at(-1)?.parent && (
                  <button
                    type="button"
                    className="button"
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
function Changes({ comparison }: { comparison: Comparison }) {
  return (
    <section className="history-changes">
      <h3>
        {comparison.left} → {comparison.right}
      </h3>
      <p>{comparison.differences.length} changed records</p>
      {comparison.differences.map((d) => (
        <details key={d.collection + d.key}>
          <summary>
            {d.after ? (d.before ? "Changed" : "Added") : "Removed"} ·{" "}
            {d.collection} · {d.title}
          </summary>
          <div>
            {[d.before, d.after].map((side, i) => (
              <section key={i === 0 ? "before" : "after"}>
                <small>{i === 0 ? comparison.left : comparison.right}</small>
                <pre>{side ? preview(side) : "—"}</pre>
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

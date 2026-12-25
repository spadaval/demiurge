/** Isolated import: no source storage, services, workspace or writer lock. */
import {
  Fragment,
  StrictMode,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";
import { createRoot, type Root } from "react-dom/client";
import { COLLECTION_NAMES, type CollectionName } from "~/storage/types";
import type { WorldHistory } from "~/storage/versions";
import { readWorldFile } from "~/storage/world-file";
import { describeImportError } from "./world-file";
import type { WorldManagement } from "./world-management";

export interface ImportModeOptions {
  readonly worlds: WorldManagement;
  readonly open: (id: string) => void;
  readonly leave: () => void;
}
export async function startImport(
  root: HTMLElement,
  options: ImportModeOptions,
): Promise<Root> {
  const react = createRoot(root);
  react.render(
    <StrictMode>
      <ImportPage {...options} />
    </StrictMode>,
  );
  return react;
}

/** The original URL is a return address only, never an import destination. */
export function importUrl(href: string, importing: boolean): string {
  const url = new URL(href);
  if (importing) {
    url.searchParams.set("import", "");
    // Preserve the source route without treating it as a destination.
    if (url.hash) url.searchParams.set("return", url.hash);
    url.hash = "";
  } else {
    url.searchParams.delete("import");
    const route = url.searchParams.get("return");
    url.searchParams.delete("return");
    if (route?.startsWith("#/")) url.hash = route;
  }
  return url.href;
}

type ImportActivity = "reading" | "importing" | "leaving" | null;

export function ImportPage({ worlds, open, leave }: ImportModeOptions) {
  const picker = useRef<HTMLInputElement>(null);
  const nameInput = useRef<HTMLInputElement>(null);
  const notice = useRef<HTMLParagraphElement>(null);
  const running = useRef<ImportActivity>(null);
  const mounted = useRef(true);
  const [activity, setActivity] = useState<ImportActivity>(null);
  const [preview, setPreview] = useState<{
    fileName: string;
    text: string;
    inventory: readonly { collection: CollectionName; count: number }[];
    history: string;
  } | null>(null);
  const [name, setName] = useState("");
  const [problem, setProblem] = useState("");
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  useEffect(() => {
    if (problem) notice.current?.focus();
    else if (preview) nameInput.current?.focus();
  }, [preview, problem]);

  const cancel = useCallback(() => {
    if (running.current === "importing" || running.current === "leaving")
      return false;
    // A pending file read can still finish before the browser navigates.
    running.current = "leaving";
    setActivity("leaving");
    setPreview(null);
    leave();
    return true;
  }, [leave]);
  useEffect(() => {
    // Disabling the file picker while reading can move focus to the body.
    const onEscape = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.isComposing || event.defaultPrevented)
        return;
      if (cancel()) event.preventDefault();
    };
    document.addEventListener("keydown", onEscape);
    return () => document.removeEventListener("keydown", onEscape);
  }, [cancel]);
  const readFile = async (file: File) => {
    if (running.current) return;
    running.current = "reading";
    const isCurrent = () => mounted.current && running.current === "reading";
    setActivity("reading");
    setPreview(null);
    setProblem("");
    try {
      let text: string;
      try {
        text = await file.text();
      } catch {
        if (isCurrent())
          setProblem("The file could not be read. Choose it again.");
        return;
      }
      if (!isCurrent()) return;
      const parsed = readWorldFile(text);
      if (parsed.isErr()) {
        setProblem(describeImportError(parsed.error));
        return;
      }
      setName(file.name.replace(/\.json$/i, "").trim() || "Imported world");
      setPreview({
        fileName: file.name,
        text,
        inventory: COLLECTION_NAMES.map((collection) => ({
          collection,
          count: parsed.value.records[collection].length,
        })).filter(({ count }) => count > 0),
        history: describeHistory(parsed.value.history),
      });
    } finally {
      if (isCurrent()) {
        running.current = null;
        setActivity(null);
      }
    }
  };
  const createWorld = async () => {
    if (running.current || !preview || !name.trim()) return;
    running.current = "importing";
    setActivity("importing");
    setProblem("");
    // Revalidate the exact previewed file through the guarded fresh-world path.
    const imported = await worlds.import(name.trim(), preview.text);
    if (imported.isErr()) {
      running.current = null;
      setActivity(null);
      setProblem(
        imported.error.kind === "world_unavailable"
          ? imported.error.message
          : describeImportError(imported.error),
      );
      return;
    }
    // Navigation can outlast the write. Never submit the same preview twice.
    running.current = "leaving";
    setActivity("leaving");
    open(imported.value.id);
  };
  const chooser = (
    <button
      type="button"
      className={preview ? "button button-ghost" : "button button-primary"}
      disabled={activity !== null}
      onClick={() => picker.current?.click()}
    >
      {preview ? "Choose another file…" : "Choose a file…"}
    </button>
  );
  const back = (
    <button
      type="button"
      className="button button-ghost"
      disabled={activity === "importing" || activity === "leaving"}
      onClick={cancel}
    >
      {preview ? "Cancel" : "Back to Demiurge"}
    </button>
  );
  return (
    <main className="import-page">
      <div className="page-sheet">
        <header className="page-head">
          <h1 className="page-title">Import a world</h1>
          <p className="page-meta">
            A backup opens as a separate world. Your other worlds stay as they
            are.
          </p>
        </header>
        {preview && (
          <form
            className="settings-card import-preview"
            aria-label="Backup to import"
            onSubmit={(event) => {
              event.preventDefault();
              void createWorld();
            }}
          >
            <div className="field">
              <label htmlFor="import-world-name">Name</label>
              <input
                ref={nameInput}
                id="import-world-name"
                value={name}
                required
                disabled={activity !== null}
                onChange={(event) => setName(event.target.value)}
                aria-describedby="world-import-file"
              />
              <p className="field-hint" id="world-import-file">
                From {preview.fileName}
              </p>
            </div>
            {preview.inventory.length > 0 ? (
              <dl className="properties">
                {preview.inventory.map(({ collection, count }) => (
                  <Fragment key={collection}>
                    <dt>{INVENTORY_LABELS[collection]}</dt>
                    <dd>{count}</dd>
                  </Fragment>
                ))}
              </dl>
            ) : (
              <p className="field-hint">There is nothing in this backup.</p>
            )}
            <p className="field-hint">
              {preview.history} Provider connections and keys are never in a
              backup.
            </p>
            <div className="actions">
              <button
                type="submit"
                className="button button-primary"
                disabled={activity !== null || !name.trim()}
              >
                {activity === "importing" ? "Creating…" : "Create world"}
              </button>
              {chooser}
              {back}
            </div>
          </form>
        )}
        {!preview && (
          <div className="actions">
            {chooser}
            {back}
          </div>
        )}
        <input
          ref={picker}
          type="file"
          accept=".json,application/json"
          hidden
          onChange={(event) => {
            const file = event.target.files?.[0];
            event.target.value = "";
            if (file) void readFile(file);
          }}
        />
        {activity !== null && (
          <output className="import-status">
            {activity === "reading"
              ? "Reading file…"
              : activity === "importing"
                ? "Importing into a new world…"
                : preview
                  ? "Opening world…"
                  : "Returning to Demiurge…"}
          </output>
        )}
        {problem && (
          <p
            ref={notice}
            className="notice notice-error"
            role="alert"
            tabIndex={-1}
          >
            {problem} No existing world was changed.
            {preview &&
              " If creation started, its recovery entry is in Worlds."}
          </p>
        )}
      </div>
    </main>
  );
}

/** What the file says of the world's past. */
function describeHistory(history: WorldHistory | null): string {
  if (history === null)
    return "This file has no history. The copy starts its own.";
  const versions = history.versions.length;
  const changes = [history.log, ...history.others].reduce(
    (sum, log) => sum + log.changes.length,
    0,
  );
  return `With the history of ${versions === 1 ? "its one worldline" : `all ${versions} worldlines`}: ${changes.toLocaleString("en-GB")} ${changes === 1 ? "change" : "changes"}.`;
}

const INVENTORY_LABELS: Record<CollectionName, string> = {
  documents: "Documents",
  worldEntries: "Legacy world entries",
  annotations: "Annotations",
  requests: "Generation requests",
  outlines: "Legacy outlines",
  timelines: "Legacy timelines",
  storyRecords: "Story records",
  agentRecords: "Agent records",
  talkRecords: "Discussion records",
  treeRecords: "Story tree records",
};

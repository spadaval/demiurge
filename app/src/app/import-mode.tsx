/** Isolated import: no source storage, services, workspace or writer lock. */
import { StrictMode, useCallback, useEffect, useRef, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { COLLECTION_NAMES, type CollectionName } from "~/storage/types";
import { parseWorldFile } from "~/storage/world-file";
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
      const parsed = parseWorldFile(text);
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
          count: parsed.value[collection].length,
        })),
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
  return (
    <main className="world-landing">
      <div className="world-landing-inner">
        <p className="world-eyebrow">Demiurge · World file</p>
        <h1>Bring another world.</h1>
        <p className="world-lede">
          Choose a JSON backup to review its contents and name a separate world.
          Your current world stays untouched, even if it is empty.
        </p>
        <p className="world-detail">
          Writing, records and document snapshots come with the file. Git
          checkpoints, versions and provider connections do not. The copy starts
          its own Git history.
        </p>
        {preview && (
          <form
            className="world-import-preview"
            aria-labelledby="world-import-heading"
            onSubmit={(event) => {
              event.preventDefault();
              void createWorld();
            }}
          >
            <h2 id="world-import-heading">Review your backup</h2>
            <p className="world-detail">
              {preview.fileName} · File structure checked
            </p>
            <dl className="world-import-inventory">
              {preview.inventory.map(({ collection, count }) => (
                <div key={collection}>
                  <dt>{INVENTORY_LABELS[collection]}</dt>
                  <dd>{count}</dd>
                </div>
              ))}
            </dl>
            <label htmlFor="import-world-name">New world name</label>
            <input
              ref={nameInput}
              id="import-world-name"
              value={name}
              required
              disabled={activity !== null}
              onChange={(event) => setName(event.target.value)}
              aria-describedby="world-import-confirmation"
            />
            <p className="world-detail" id="world-import-confirmation">
              Create a separate world to open this copy. Existing worlds and
              their history stay intact.
            </p>
            <button
              type="submit"
              className="button button-primary"
              disabled={activity !== null || !name.trim()}
            >
              {activity === "importing" ? "Creating…" : "Create separate world"}
            </button>
          </form>
        )}
        <div className="world-actions">
          <button
            type="button"
            className={`button${preview ? "" : " button-primary"}`}
            disabled={activity !== null}
            onClick={() => picker.current?.click()}
          >
            {preview ? "Choose another file…" : "Choose a world file…"}
          </button>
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
          <button
            type="button"
            className="button"
            disabled={activity === "importing" || activity === "leaving"}
            onClick={cancel}
          >
            {preview ? "Cancel" : "Back to Demiurge"}
          </button>
        </div>
        {activity === "reading" && <output>Reading file…</output>}
        {activity === "importing" && (
          <output>Importing into a new world…</output>
        )}
        {activity === "leaving" && (
          <output>
            {preview ? "Opening world…" : "Returning to Demiurge…"}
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

const INVENTORY_LABELS: Record<CollectionName, string> = {
  documents: "Documents",
  worldEntries: "Legacy world entries",
  annotations: "Annotations",
  requests: "Generation requests",
  snapshots: "Document snapshots",
  outlines: "Legacy outlines",
  timelines: "Legacy timelines",
  storyRecords: "Story records",
  agentRecords: "Agent records",
  talkRecords: "Discussion records",
  treeRecords: "Story tree records",
};

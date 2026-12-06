/**
 * The import page: `?import`, which `main.tsx` starts before it creates any
 * service (mission `worldcrafter-ejbb`, architecture §4). It takes the
 * writer lock, opens storage, and shows only the file picker and the
 * result. No workspace, bible, document session, story queue or agent
 * exists here, so nothing else can write while the import does; the
 * import's own check and write are one transaction (`importIntoWorld`).
 * On success it loads the app normally on the imported world.
 */

import type { ResultAsync } from "neverthrow";
import { StrictMode, useRef, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import type { StorageAdapter, StorageError } from "~/storage/types";
import type { WriterRole } from "~/workspace/writer-lock";
import { describeStorageError } from "./environment";
import { describeImportError, importIntoWorld } from "./world-file";

export interface ImportModeOptions {
  /** Takes the world's writer lock (`acquireWriterLock`). */
  readonly acquireRole: () => Promise<WriterRole>;
  /** Opens the world's storage, once this tab may write. */
  readonly openStorage: () => ResultAsync<StorageAdapter, StorageError>;
  /** Loads the app normally, without `?import`. */
  readonly leave: () => void;
}

/** What the page can do, settled before it renders. */
type Opened =
  | { readonly kind: "ready"; readonly storage: StorageAdapter }
  /** Another tab holds the writer lock. */
  | { readonly kind: "reader" }
  /**
   * The browser gave no lock (no Web Locks, or the request failed), so no
   * other tab is known to be shut out, and import can't run alone.
   */
  | { readonly kind: "unguarded" }
  | { readonly kind: "unavailable"; readonly error: StorageError };

/** Starts the import page in `root`, resolving with the React root it renders in. */
export async function startImport(
  root: HTMLElement,
  options: ImportModeOptions,
): Promise<Root> {
  const role = await options.acquireRole();
  let opened: Opened;
  // Only a held writer lock shuts out every other tab. Ordinary editing
  // goes on unguarded; an import, which must run alone, doesn't.
  if (role === "reader" || role === "unguarded") {
    opened = { kind: role };
  } else {
    const storage = await options.openStorage();
    opened = storage.isOk()
      ? { kind: "ready", storage: storage.value }
      : { kind: "unavailable", error: storage.error };
  }
  const react = createRoot(root);
  react.render(
    <StrictMode>
      <ImportPage opened={opened} leave={options.leave} />
    </StrictMode>,
  );
  return react;
}

/** The URL of the import page for `href`, or of the app from the import page. */
export function importUrl(href: string, importing: boolean): string {
  const url = new URL(href);
  if (importing) url.searchParams.set("import", "");
  else url.searchParams.delete("import");
  // The app's route is in the hash; the import page has none.
  url.hash = importing ? "" : url.hash;
  return url.toString();
}

function ImportPage({ opened, leave }: { opened: Opened; leave: () => void }) {
  const picker = useRef<HTMLInputElement>(null);
  const [state, setState] = useState<
    | { kind: "idle" }
    | { kind: "importing" }
    | { kind: "done" }
    | { kind: "refused"; text: string }
  >({ kind: "idle" });

  const importFile = async (storage: StorageAdapter, file: File) => {
    setState({ kind: "importing" });
    let text: string;
    try {
      text = await file.text();
    } catch (cause) {
      setState({
        kind: "refused",
        text: `Not imported: the file couldn't be read (${cause instanceof Error ? cause.message : String(cause)}).`,
      });
      return;
    }
    const imported = await importIntoWorld(storage, text);
    if (imported.isErr()) {
      setState({ kind: "refused", text: describeImportError(imported.error) });
      return;
    }
    setState({ kind: "done" });
    leave();
  };

  return (
    <main className="settings-sheet import-page">
      <div className="settings">
        <h1 className="settings-title">Import a world file</h1>
        {opened.kind === "reader" && (
          <p className="settings-outcome settings-problem" role="alert">
            Not imported: another tab has this world open. Close it, then try
            again.
          </p>
        )}
        {opened.kind === "unguarded" && (
          <p className="settings-outcome settings-problem" role="alert">
            Not imported: this browser couldn&rsquo;t give Demiurge sole access
            to the world, so another tab could still change it during the
            import. Close any other Demiurge tabs, or use a browser that
            supports Web Locks.
          </p>
        )}
        {opened.kind === "unavailable" && (
          <p className="settings-outcome settings-problem" role="alert">
            Demiurge could not open its storage:{" "}
            {describeStorageError(opened.error)}
          </p>
        )}
        {opened.kind === "ready" && (
          <>
            <p className="settings-lede">
              Choose a file made with Export as JSON. It fills a new world; a
              world that already has your work is left as it is.
            </p>
            <div className="settings-actions settings-file-actions">
              <button
                type="button"
                className="button button-primary"
                disabled={state.kind === "importing" || state.kind === "done"}
                onClick={() => picker.current?.click()}
              >
                Choose a world file…
              </button>
              <input
                ref={picker}
                type="file"
                accept=".json,application/json"
                hidden
                onChange={(event) => {
                  const file = event.target.files?.[0];
                  // The same file can be picked again after a refusal.
                  event.target.value = "";
                  if (file) void importFile(opened.storage, file);
                }}
              />
            </div>
          </>
        )}
        {state.kind === "importing" && (
          <output className="settings-outcome settings-test">Importing…</output>
        )}
        {state.kind === "done" && (
          <output className="settings-outcome settings-test">
            Imported. Opening the world…
          </output>
        )}
        {state.kind === "refused" && (
          <p
            className="settings-outcome settings-problem settings-test"
            role="alert"
          >
            {state.text}
          </p>
        )}
        {state.kind !== "done" && (
          <p className="import-back">
            <button type="button" className="settings-reveal" onClick={leave}>
              Back to Demiurge
            </button>
          </p>
        )}
      </div>
    </main>
  );
}

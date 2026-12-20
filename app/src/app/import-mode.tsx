/** Isolated import: no source storage, services, workspace or writer lock. */
import { StrictMode, useRef, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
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

export function ImportPage({ worlds, open, leave }: ImportModeOptions) {
  const picker = useRef<HTMLInputElement>(null);
  const running = useRef(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");
  const importFile = async (file: File) => {
    if (running.current) return;
    running.current = true;
    setBusy(true);
    setProblem("");
    try {
      let text: string;
      try {
        text = await file.text();
      } catch {
        setProblem("The file could not be read. Choose it again.");
        return;
      }
      const name = file.name.replace(/\.json$/i, "").trim() || "Imported world";
      const imported = await worlds.import(name, text);
      if (imported.isErr()) {
        setProblem(
          imported.error.kind === "world_unavailable"
            ? imported.error.message
            : describeImportError(imported.error),
        );
        return;
      }
      open(imported.value.id);
    } finally {
      running.current = false;
      setBusy(false);
    }
  };
  return (
    <main className="world-landing">
      <div className="world-landing-inner">
        <p className="world-eyebrow">Demiurge · World file</p>
        <h1>Bring another world.</h1>
        <p className="world-lede">
          Choose a JSON backup. It opens as a separate world, even if your
          current world is empty. Your other worlds stay intact.
        </p>
        <p className="world-detail">
          Writing and records come with the file. Provider connections and Git
          history do not.
        </p>
        <div className="world-actions">
          <button
            type="button"
            className="button button-primary"
            disabled={busy}
            onClick={() => picker.current?.click()}
          >
            {busy ? "Importing…" : "Choose a world file…"}
          </button>
          <input
            ref={picker}
            type="file"
            accept=".json,application/json"
            hidden
            onChange={(event) => {
              const file = event.target.files?.[0];
              event.target.value = "";
              if (file) void importFile(file);
            }}
          />
          <button
            type="button"
            className="button"
            disabled={busy}
            onClick={leave}
          >
            Back to Demiurge
          </button>
        </div>
        {busy && <output>Importing into a new world…</output>}
        {problem && (
          <p className="notice notice-error" role="alert">
            {problem} If creation started, its recovery entry is in Worlds.
          </p>
        )}
      </div>
    </main>
  );
}

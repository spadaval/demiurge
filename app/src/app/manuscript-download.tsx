import { Download } from "lucide-react";
import { err, ok } from "neverthrow";
import { useEffect, useRef, useState } from "react";
import { manuscriptFileName } from "~/manuscript/download";
import { Dialog } from "./dialog";
import { useServices } from "./hooks";
import type { MenuItem } from "./menu";

/** The timeout releases a browser resource after handoff, never retries preparation. */
export function downloadMarkdown(name: string, text: string) {
  let url: string | null = null;
  const link = document.createElement("a");
  try {
    url = URL.createObjectURL(
      new Blob([text], { type: "text/markdown;charset=utf-8" }),
    );
    link.href = url;
    link.download = name;
    document.body.append(link);
    link.click();
    return ok(undefined);
  } catch {
    return err(
      "Your browser could not start the download. Download manuscript again to retry.",
    );
  } finally {
    link.remove();
    if (url !== null) {
      const resource = url;
      setTimeout(() => URL.revokeObjectURL(resource), 0);
    }
  }
}

export function ManuscriptDownload({ inSettings = false }) {
  const { writing, home, workspace } = useServices();
  const attempt = useRef<AbortController | null>(null);
  const [busy, setBusy] = useState(false);
  const [outcome, setOutcome] = useState<{
    problem: boolean;
    lines: readonly string[];
  } | null>(null);
  useEffect(() => () => attempt.current?.abort(), []);
  const run = async () => {
    if (attempt.current) return;
    const controller = new AbortController();
    attempt.current = controller;
    setBusy(true);
    setOutcome(null);
    try {
      const result = await writing.download((file) => {
        const name = manuscriptFileName(home.name.get());
        const handed = downloadMarkdown(name, file.text);
        setOutcome({
          problem: handed.isErr(),
          lines: handed.isErr()
            ? [handed.error]
            : [`Handed ${name} to your browser.`, ...file.notices],
        });
      }, controller.signal);
      if (!controller.signal.aborted && result.isErr())
        setOutcome({ problem: true, lines: result.error });
    } finally {
      if (!controller.signal.aborted) {
        attempt.current = null;
        setBusy(false);
      }
    }
  };
  const button = (
    <button
      type="button"
      className={inSettings ? "button" : "button button-primary"}
      aria-disabled={busy}
      onClick={() => void run()}
    >
      <Download size={16} aria-hidden="true" />
      Download manuscript
    </button>
  );
  const progress = (
    <>
      {busy && (
        <output className={inSettings ? "settings-wide field-hint" : undefined}>
          {workspace.readOnly ? "Preparing…" : "Saving and preparing…"}
        </output>
      )}
      {outcome && (
        <div
          className={
            inSettings
              ? outcome.problem
                ? "settings-wide settings-problem"
                : "settings-wide field-hint"
              : undefined
          }
          role={outcome.problem ? "alert" : "status"}
        >
          {outcome.lines.map((line) => (
            <p key={line}>{line}</p>
          ))}
        </div>
      )}
    </>
  );
  if (inSettings)
    return (
      <section
        className="settings-line"
        aria-label="Manuscript download"
        aria-busy={busy}
      >
        <div>
          <strong>Manuscript</strong>
          <p className="field-hint">
            Every written scene in reading order, as Markdown.
          </p>
        </div>
        {button}
        {progress}
      </section>
    );
  return (
    <section
      className="manuscript-download"
      aria-label="Manuscript download"
      aria-busy={busy}
    >
      <p>
        One Markdown file of every written scene, in reading order under its
        book and chapter. Notes, plans and articles stay out.
      </p>
      <p>It can’t restore your world; a full backup in Settings can.</p>
      {button}
      {progress}
    </section>
  );
}

/** The download in a dialog, for a page's "⋯". Closing it cancels a file
 * still being prepared. */
export function useManuscriptDownload() {
  const [open, setOpen] = useState(false);
  return {
    item: {
      label: "Download manuscript…",
      icon: Download,
      run: () => setOpen(true),
    } satisfies MenuItem,
    node: open && (
      <Dialog title="Download manuscript" onClose={() => setOpen(false)}>
        <ManuscriptDownload />
      </Dialog>
    ),
  };
}

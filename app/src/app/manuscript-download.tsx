import { Download } from "lucide-react";
import { err, ok } from "neverthrow";
import { useEffect, useRef, useState } from "react";
import { manuscriptFileName } from "~/manuscript/download";
import { useServices } from "./hooks";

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

export function ManuscriptDownload() {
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
  return (
    <section
      className="home-manuscript"
      aria-label="Manuscript download"
      aria-busy={busy}
    >
      <h2>Read outside Demiurge</h2>
      <p>
        Download readable Markdown of active scene prose in telling order, with
        book and chapter headings. Private writer notes, plans, empty sections,
        Wiki, loose drafts, Scratchpad and discussions stay out.
      </p>
      <p>
        A Markdown manuscript cannot restore your world. The JSON backup in
        Settings preserves exact writing, alternatives, records and snapshots.
        Git versions have their own backup.
      </p>
      <div className="home-manuscript-actions">
        <button
          type="button"
          className="button"
          aria-disabled={busy}
          onClick={() => void run()}
        >
          <Download size={17} aria-hidden="true" />
          Download manuscript
        </button>
      </div>
      {busy && (
        <output>
          {workspace.readOnly
            ? "Preparing saved manuscript…"
            : "Saving and checking manuscript…"}
        </output>
      )}
      {outcome && (
        <div role={outcome.problem ? "alert" : "status"}>
          {outcome.lines.map((line) => (
            <p key={line}>{line}</p>
          ))}
        </div>
      )}
    </section>
  );
}

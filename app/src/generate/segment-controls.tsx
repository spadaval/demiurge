import { ChevronLeft, ChevronRight } from "lucide-react";
import type { AiSegmentStatus } from "~/content/schema";
import { ARIA_SHORTCUTS, shortcutLabel } from "./shortcuts";

/** The results kept in one place, of which the segment shows one. */
export interface SegmentVersions {
  /** Which it is, counting from 1. */
  readonly at: number;
  readonly count: number;
  /** Shows the one before (-1) or after (1). */
  readonly onStep: (by: -1 | 1) => void;
}

export interface SegmentControlsProps {
  /** Left out when there is only this one. */
  readonly versions?: SegmentVersions | undefined;
  /** The segment's status: Stop while generating, Accept and Regenerate once ready. */
  readonly status: AiSegmentStatus;
  readonly onAccept: () => void;
  readonly onRegenerate: () => void;
  readonly onStop: () => void;
  /** Shows the request that made the segment, when there is a way to. */
  readonly onShowRequest?: () => void;
  /** Disables the ready segment's actions, e.g. while another generation runs. */
  readonly disabled?: boolean;
  /** Why they are disabled, shown with them. */
  readonly disabledReason?: string;
}

/**
 * The controls for one AI segment (`Generator.accept`, `regenerate`,
 * `cancel`), set in its foot; so phrasing content (spans), not blocks.
 */
export function SegmentControls({
  versions,
  status,
  onAccept,
  onRegenerate,
  onStop,
  onShowRequest,
  disabled = false,
  disabledReason,
}: SegmentControlsProps) {
  const why = disabled ? disabledReason : undefined;
  return (
    <span
      className="ai-segment-controls"
      role="toolbar"
      aria-label="AI text"
      // Holds the focus while a new version is written (`keepFocus`).
      tabIndex={-1}
    >
      {status === "generating" ? (
        <button
          type="button"
          onClick={onStop}
          aria-keyshortcuts={ARIA_SHORTCUTS.stop}
          title={shortcutLabel("stop")}
        >
          Stop
        </button>
      ) : (
        <>
          <button
            type="button"
            className="ai-segment-accept"
            onClick={onAccept}
            disabled={disabled}
            aria-keyshortcuts={ARIA_SHORTCUTS.accept}
            title={why ?? shortcutLabel("accept")}
          >
            Accept
          </button>
          <button
            type="button"
            onClick={onRegenerate}
            disabled={disabled}
            title={why}
          >
            Regenerate
          </button>
          {versions && (
            <VersionSwitch {...versions} disabled={disabled} why={why} />
          )}
          {onShowRequest && (
            <button
              type="button"
              onClick={onShowRequest}
              disabled={disabled}
              title={why}
            >
              Request
            </button>
          )}
        </>
      )}
    </span>
  );
}

/** The same switch as a story tree's, so going back works alike in both. */
function VersionSwitch({
  at,
  count,
  onStep,
  disabled,
  why,
}: SegmentVersions & { disabled: boolean; why: string | undefined }) {
  const step = (by: -1 | 1) => {
    const end = at + by < 1 || at + by > count;
    return {
      type: "button" as const,
      disabled,
      title: why,
      // Not disabled, so that focus stays on it at either end.
      "aria-disabled": end || undefined,
      onClick: () => {
        if (!end) onStep(by);
      },
    };
  };
  return (
    // biome-ignore lint/a11y/useSemanticElements: two buttons and their count, not a form's fieldset
    <span
      className="ai-segment-versions"
      role="group"
      aria-label="Other versions"
    >
      <button {...step(-1)} aria-label="Previous version">
        <ChevronLeft size={16} aria-hidden="true" />
      </button>
      <span>
        <span className="ai-segment-version-word">Version </span>
        {at} of {count}
      </span>
      <button {...step(1)} aria-label="Next version">
        <ChevronRight size={16} aria-hidden="true" />
      </button>
    </span>
  );
}

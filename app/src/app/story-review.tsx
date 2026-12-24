/**
 * Looking over what Process proposes, in a column beside the Scratchpad
 * (DESIGN.md, Scratchpad): what the world would have, in the writer's words,
 * with each record to leave out or keep.
 */
import { Link } from "@tanstack/react-router";
import { Timer, Undo2, X } from "lucide-react";
import { Fragment, useEffect, useId, useMemo, useRef, useState } from "react";
import { leaveOut, proposalNeeds } from "~/agent/proposal-plan";
import { type Proposal, proposalChange } from "~/agent/proposals";
import { formatRef } from "~/story/refs";
import { refExists, type Story } from "~/story/story";
import { activeStory } from "~/story/trash";
import { SCRATCHPAD_TAB, worldTab } from "~/workspace/tabs";
import { useServices, useStore } from "./hooks";
import { kindHue } from "./kind-hue";
import { MenuButton, menuItems, SEPARATOR } from "./menu";
import { OnPageFrame } from "./page-frame";
import { ProcessSent } from "./process-request";
import { RunChange } from "./run-change";
import {
  type NamedRecord,
  type ReviewRow,
  reviewCount,
  reviewModel,
  reviewRows,
} from "./story-review-rows";
import type { StoryReview } from "./story-reviews";
import { REVIEW_HEADINGS } from "./story-words";
import { folderTab, tabRoute } from "./tab-routes";
import { TextComparison } from "./text-comparison";
import { kindIcons, thingIcons } from "./view-icons";
import { when } from "./when";
import "./story-review.css";

/** The saved reviews, read again whenever the world is. */
function useReviews() {
  const { reviews, bible } = useServices();
  const reading = useStore(bible.state);
  useEffect(() => {
    void reading;
    void reviews.refresh();
  }, [reviews, reading]);
  return useStore(reviews.inventory);
}

/** The sets that wait for the writer, the newest last. */
export function useWaitingReviews(): readonly Proposal[] {
  const { proposals } = useReviews();
  return useMemo(
    () => proposals.filter(({ state }) => state === "pending"),
    [proposals],
  );
}

// ── The column ───────────────────────────────────────────────────────────

export function StoryReviewColumn({
  id,
  onClose,
  onDeclined,
}: {
  id: string;
  onClose: () => void;
  onDeclined: () => void;
}) {
  const { reviews } = useServices();
  const [review, setReview] = useState<StoryReview | null>(null);
  const asked = useStore(reviews.shown)?.asked ?? false;
  const title = useId();
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    const opened = reviews.open(id);
    setReview(opened);
    return opened.close;
  }, [reviews, id]);
  // Coming back to the page finds it open, and leaves focus alone.
  useEffect(() => {
    if (!asked) return;
    heading.current?.focus({ preventScroll: true });
    reviews.shown.set({ id, asked: false });
  }, [asked, id, reviews]);
  return (
    <OnPageFrame>
      <aside
        className="document-dock review-dock"
        aria-labelledby={title}
        onKeyDown={(event) => {
          if (
            event.key !== "Escape" ||
            event.defaultPrevented ||
            event.nativeEvent.isComposing
          )
            return;
          event.preventDefault();
          event.stopPropagation();
          onClose();
        }}
      >
        <div className="document-tool">
          <div className="tool story-review">
            <header className="tool-title">
              <h2 ref={heading} id={title} tabIndex={-1}>
                From your ideas
              </h2>
              {review && <ReviewMenu review={review} onDeclined={onDeclined} />}
            </header>
            {review && <ReviewBody review={review} />}
          </div>
        </div>
        <button
          type="button"
          className="icon-button document-tools-close"
          aria-label="Close review"
          title="Close"
          onClick={onClose}
        >
          <X size={16} aria-hidden="true" />
        </button>
      </aside>
    </OnPageFrame>
  );
}

function ReviewMenu({
  review,
  onDeclined,
}: {
  review: StoryReview;
  onDeclined: () => void;
}) {
  const { workspace } = useServices();
  const { proposal, busy } = useStore(review.state);
  const [sent, setSent] = useState(false);
  if (!proposal) return null;
  return (
    <>
      <MenuButton
        label="Review actions"
        items={() =>
          menuItems(
            { label: "What was sent", run: () => setSent(true) },
            SEPARATOR,
            !workspace.readOnly &&
              proposal.state === "pending" && {
                label: "Decline",
                disabled: busy !== null,
                run: () =>
                  void review.decline().then((result) => {
                    if (result.isOk()) onDeclined();
                  }),
              },
          )
        }
      />
      {sent && (
        // biome-ignore lint/a11y/noStaticElementInteractions: keeps Escape in the dialog from closing the column under it
        <div onKeyDown={(event) => event.stopPropagation()}>
          <ProcessSent proposal={proposal} onClose={() => setSent(false)} />
        </div>
      )}
    </>
  );
}

const NONE: ReadonlySet<string> = new Set();

function ReviewBody({ review }: { review: StoryReview }) {
  const { workspace, reviews, undo } = useServices();
  const { proposal: p, busy, message, details } = useStore(review.state);
  const chosen = useStore(reviews.leftOut).get(p?.id ?? "") ?? NONE;
  const added = p?.state === "applied" ? proposalChange(p.id) : null;
  const rows = useMemo(() => (p ? reviewRows(p) : []), [p]);
  const out = useMemo(
    () =>
      p?.state === "pending"
        ? leaveOut(proposalNeeds(p), chosen)
        : new Map<string, string[]>(),
    [p, chosen],
  );
  const outcome = useRef<HTMLDivElement>(null);
  const change = useStore(undo.runs).get(added ?? "");
  useEffect(() => {
    if (added !== null) void undo.load(added);
  }, [undo, added]);
  // What was pressed is gone, or has something to say. Focus follows only
  // from there, never from wherever the writer has gone since.
  const pressed = useRef(false);
  useEffect(() => {
    if (busy !== null || !pressed.current) return;
    pressed.current = false;
    const active = document.activeElement;
    if (
      active === null ||
      active === document.body ||
      active.closest(".review-dock")
    )
      outcome.current?.focus({ preventScroll: true });
  }, [busy]);
  const names = new Map(rows.map(({ id, name }) => [id, name]));
  const pending = p?.state === "pending";
  const decides = pending && !workspace.readOnly;
  const left = rows.filter(({ id }) => !out.has(id)).length;
  const model = p && reviewModel(p);
  return (
    <>
      {p && pending && (
        <p className="review-meta">
          {[reviewCount(rows), model].filter(Boolean).join(" · ")}
        </p>
      )}
      <div ref={outcome} tabIndex={-1} className="review-outcome">
        {added !== null &&
          (change ? (
            <RunChange
              change={added}
              running={false}
              label="What was added"
              said={(undone) =>
                undone ? "Taken back out of the world." : "Added to the world."
              }
            />
          ) : (
            <p>Added to the world.</p>
          ))}
        {message && (
          <div className="review-problem" role="alert">
            <p>{message}</p>
            {details && (
              <details>
                <summary>Details</summary>
                <p>{details}</p>
              </details>
            )}
          </div>
        )}
        {p && !pending && added === null && (
          <p>There is nothing to look over here.</p>
        )}
        {pending && rows.length === 0 && (
          <p>The model found nothing to add to the world.</p>
        )}
      </div>
      {[...new Set(rows.map(({ heading }) => heading))].map((heading) => (
        <section
          key={heading}
          className="tool-section"
          aria-label={REVIEW_HEADINGS[heading]}
        >
          <div className="tool-head">
            <h3>{REVIEW_HEADINGS[heading]}</h3>
          </div>
          <ul className="rows">
            {rows
              .filter((row) => row.heading === heading)
              .map((row) => (
                <Row
                  key={row.id}
                  row={row}
                  needs={out.get(row.id)?.map((id) => names.get(id) ?? "")}
                  chosen={chosen.has(row.id)}
                  toggle={
                    decides && p
                      ? () => reviews.toggle(p.id, row.id)
                      : undefined
                  }
                />
              ))}
          </ul>
        </section>
      ))}
      {decides && rows.length > 0 && (
        <div className="review-foot">
          <button
            type="button"
            className="button button-primary"
            aria-disabled={busy !== null || left === 0}
            onClick={() => {
              if (busy !== null || left === 0) return;
              pressed.current = true;
              void review.accept([...chosen]);
            }}
          >
            {busy === "accept"
              ? "Adding…"
              : left === 0
                ? "Everything is left out"
                : `Add ${left} to the world`}
          </button>
        </div>
      )}
    </>
  );
}

// ── One record ───────────────────────────────────────────────────────────

function Row({
  row,
  needs,
  chosen,
  toggle,
}: {
  row: ReviewRow;
  /** Set when it is left out: the left-out records it can't do without. */
  needs: readonly string[] | undefined;
  /** The writer left it out, rather than something it needs. */
  chosen: boolean;
  toggle: (() => void) | undefined;
}) {
  const isOut = needs !== undefined;
  const label = `${chosen ? "Put back" : "Leave out"} ${row.name}`;
  return (
    <li className="review-row" data-out={isOut || undefined}>
      <div className="review-line">
        {row.icon && <RowIcon icon={row.icon} />}
        <p className={row.sentence ? "review-sentence" : "review-name"}>
          {row.title.map((part) =>
            typeof part === "string" ? (
              part
            ) : (
              <RecordName
                key={formatName(part)}
                record={part}
                className={row.title.length > 1 ? "ref" : "review-link"}
              />
            ),
          )}
        </p>
        {toggle && (chosen || !isOut) && (
          <button
            type="button"
            className="icon-button"
            aria-label={label}
            title={chosen ? "Put back" : "Leave out"}
            onClick={toggle}
          >
            {chosen ? (
              <Undo2 size={16} aria-hidden="true" />
            ) : (
              <X size={16} aria-hidden="true" />
            )}
          </button>
        )}
      </div>
      {needs && needs.length > 0 && (
        <p className="review-note">Left out: it needs {needs.join(" and ")}</p>
      )}
      {!isOut && <RowDetails row={row} />}
    </li>
  );
}

function RowDetails({ row }: { row: ReviewRow }) {
  return (
    <>
      {row.texts.map((text) => (
        <p key={text} className="review-text">
          {text}
        </p>
      ))}
      {row.changes.map(({ label, before, after }) =>
        before === null ? (
          <div key={label}>
            <p className="comparison-label">{label}, new</p>
            <p className="comparison-text">{after}</p>
          </div>
        ) : (
          <TextComparison
            key={label}
            before={before}
            after={after}
            beforeLabel={`${label} before`}
            afterLabel={`${label} after`}
            brief
          />
        ),
      )}
      {row.links.map(({ how, to }) => (
        <p key={how} className="review-note">
          {how}{" "}
          {to.map((record, i) => (
            <Fragment key={formatName(record)}>
              {i > 0 && ", "}
              <RecordName record={record} className="ref" />
            </Fragment>
          ))}
        </p>
      ))}
    </>
  );
}

function RowIcon({ icon }: { icon: NonNullable<ReviewRow["icon"]> }) {
  if (icon === "folder" || icon === "event") {
    const Icon = icon === "folder" ? thingIcons.folder : Timer;
    return <Icon size={16} aria-hidden="true" />;
  }
  const Icon = kindIcons[icon];
  return <Icon size={16} aria-hidden="true" color={kindHue(icon)} />;
}

const formatName = ({ ref }: NamedRecord) =>
  ref.kind === "folder" ? `folder:${ref.id}` : formatRef(ref);

/** The page of a record the world has, or null while it hasn't. */
function tabOf(story: Story, { ref }: NamedRecord): string | null {
  if (ref.kind === "folder")
    return story.folders.some(({ id }) => id === ref.id)
      ? folderTab(ref.id)
      : null;
  if (!refExists(story, ref)) return null;
  // A scene's page is its writing, once it has any.
  const written =
    ref.kind === "scene"
      ? story.scenes.find(({ id }) => id === ref.id)?.documentId
      : null;
  return written || worldTab(formatRef(ref));
}

/** A record's name, which opens it once the world has it. */
function RecordName({
  record,
  className,
}: {
  record: NamedRecord;
  className: string;
}) {
  const { bible } = useServices();
  const state = useStore(bible.state);
  const story = useMemo(
    () => (state.kind === "ready" ? activeStory(state.story) : null),
    [state],
  );
  const tab = story && tabOf(story, record);
  return tab ? (
    <Link {...tabRoute(tab)} className={className}>
      {record.name}
    </Link>
  ) : (
    <span className="review-unlinked">{record.name}</span>
  );
}

// ── Home ─────────────────────────────────────────────────────────────────

/** Home's list of what waits, each opening beside the Scratchpad. */
export function WaitingReviews() {
  const { reviews } = useServices();
  const waiting = useWaitingReviews();
  const { invalid, problem } = useStore(reviews.inventory);
  if (waiting.length === 0 && invalid.length === 0 && !problem) return null;
  return (
    <section aria-label="Ideas to look over">
      <h2 className="section-title">Ideas to look over</h2>
      {problem && (
        <p className="save-problem" role="alert">
          What waits here couldn’t be read. {problem}{" "}
          <button
            type="button"
            className="text-action"
            onClick={() => void reviews.refresh()}
          >
            Try again
          </button>
        </p>
      )}
      <ul className="rows">
        {waiting.map((p) => (
          <li key={p.id} className="object-row">
            <span className="object-lead">
              <thingIcons.scratchpad size={16} aria-hidden="true" />
            </span>
            <div className="object-name">
              <Link
                {...tabRoute(SCRATCHPAD_TAB)}
                onClick={() => reviews.show(p.id)}
              >
                <span>{reviewCount(reviewRows(p)) || "Nothing to add"}</span>
              </Link>
              <p>From “{excerpt(p.source.text)}”</p>
            </div>
            <span className="object-detail">
              <time dateTime={new Date(p.updatedAt).toISOString()}>
                {when(p.updatedAt)}
              </time>
            </span>
          </li>
        ))}
      </ul>
      {invalid.length > 0 && (
        <p className="review-note">
          {invalid.length === 1
            ? "One saved review"
            : `${invalid.length} saved reviews`}{" "}
          can’t be read by this version of Demiurge. The world is as it was.
          Open it in the version that made the review to look it over.
        </p>
      )}
    </section>
  );
}

const excerpt = (text: string) => {
  const line = text.trim().replace(/\s+/g, " ");
  return line.length > 80 ? `${line.slice(0, 79).trimEnd()}…` : line;
};

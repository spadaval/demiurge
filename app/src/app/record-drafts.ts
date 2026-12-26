/**
 * Words written on a record's page and not saved yet: a summary, the stakes,
 * notes. They save by themselves when the writer leaves the field, often by
 * leaving the page, so they are kept here rather than on it: a save that
 * fails afterwards still has its words, is listed on Home, holds the world
 * open, and says so.
 */
import { formatRef } from "~/story/refs";
import type { Ref } from "~/story/story";
import { refLabel } from "~/story/touches";
import { createStore } from "~/workspace/store";
import { worldTab } from "~/workspace/tabs";
import type { Bible } from "./bible";
import { createPageField, type PageField } from "./page-field";

export interface RecordDraft {
  readonly subject: Ref;
  readonly field: string;
  readonly label: string;
  readonly draft: PageField;
}

export interface PendingRecord {
  readonly tab: string;
  readonly name: string;
}

export function createRecordDrafts(
  bible: Bible,
  /** Told of a failed save whose field nobody can see any more. */
  onLost: (text: string) => void,
) {
  const drafts = new Map<string, RecordDraft>();
  const shown = new Map<string, number>();
  const pending = createStore<ReadonlyMap<string, PendingRecord>>(new Map());
  const keyOf = (subject: Ref, field: string) =>
    `${formatRef(subject)}/${field}`;
  const nameOf = ({ subject, label }: RecordDraft) => {
    const state = bible.state.get();
    return state.kind === "ready"
      ? `${label} for ${refLabel(state.story, subject)}`
      : label;
  };
  const of = (subject: Ref, field: string, label: string): PageField => {
    const key = keyOf(subject, field);
    const kept = drafts.get(key);
    if (kept) return kept.draft;
    const draft = createPageField((text) => text.trim());
    const entry = { subject, field, label, draft };
    drafts.set(key, entry);
    draft.state.subscribe(() => {
      const { dirty, saving } = draft.state.get();
      const waiting = dirty || saving;
      if (waiting === pending.get().has(key)) return;
      const next = new Map(pending.get());
      if (waiting)
        next.set(key, {
          tab: worldTab(formatRef(subject)),
          name: nameOf(entry),
        });
      else next.delete(key);
      pending.set(next);
    });
    return draft;
  };
  return {
    of,
    /** Unsaved words by record and field, with the page they are on. */
    pending,
    hasPending: () => pending.get().size > 0,
    /** Whether a field has words that aren't saved, or are being saved. */
    isPending: (subject: Ref, field: string) =>
      pending.get().has(keyOf(subject, field)),
    unfinished: (subject: Ref): RecordDraft[] =>
      [...drafts.values()].filter(
        (entry) =>
          formatRef(entry.subject) === formatRef(subject) &&
          entry.draft.state.get().dirty,
      ),
    /** Counts a field on screen; call what it returns when it goes. */
    show(subject: Ref, field: string) {
      const key = keyOf(subject, field);
      shown.set(key, (shown.get(key) ?? 0) + 1);
      return () => {
        shown.set(key, (shown.get(key) ?? 1) - 1);
      };
    },
    async save(
      subject: Ref,
      field: string,
      write: Parameters<PageField["save"]>[0],
    ) {
      const key = keyOf(subject, field);
      const entry = drafts.get(key);
      if (!entry) return;
      await entry.draft.save(write);
      const { problem } = entry.draft.state.get();
      if (problem !== null && !shown.get(key))
        onLost(
          `${nameOf(entry)} was not saved. ${problem} Your words are kept: open them from Home, under Unfinished.`,
        );
    },
  };
}

export type RecordDrafts = ReturnType<typeof createRecordDrafts>;

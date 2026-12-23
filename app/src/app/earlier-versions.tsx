/**
 * The other versions of a document's passages: what a rewrite or a new draft
 * replaced, and alternatives saved by hand in earlier builds. A beat's drafts
 * are a step away in the margin; this lists every one, wherever it is, to
 * read, put back or let go.
 */
import { Check, Trash2, X } from "lucide-react";
import type { ResultAsync } from "neverthrow";
import { useRef, useState } from "react";
import type { DocumentSession } from "~/workspace/document-session";
import { draftsOf } from "./beat-drafting";
import { FormattedVersion } from "./formatted-text";
import { useStore } from "./hooks";
import { MenuButton, type MenuItem, menuItems, useMenu } from "./menu";
import {
  getPassagesController,
  type PassagesState,
} from "./passages-controller";
import {
  type BranchVersion,
  describePassageError,
  type PassageBranch,
  type PassageError,
} from "./passages-model";
import { ToolTitle } from "./tool-panel";
import "./earlier-versions.css";

type Command = ResultAsync<unknown, PassageError>;

/**
 * Whether some passage has versions that nothing on the page steps through.
 * `arrows` says whether the beats are there to step through their own.
 */
export const hiddenVersions = (
  state: PassagesState,
  arrows: boolean,
): boolean =>
  state.branches.some(
    (branch) =>
      branch.versions.length > 1 &&
      !(
        arrows &&
        state.beats.some((beat) => draftsOf(state, beat.id) === branch)
      ),
  );

export function EarlierVersions({ session }: { session: DocumentSession }) {
  const controller = getPassagesController(session);
  const state = useStore(controller.state);
  const { readOnly } = session;
  const [notice, setNotice] = useState<string | null>(null);
  const [undo, setUndo] = useState<{
    readonly text: string;
    readonly run: () => Command;
  } | null>(null);
  /** The passage whose other versions are about to be let go. */
  const [closing, setClosing] = useState<string | null>(null);
  const root = useRef<HTMLElement>(null);
  const menu = useMenu();

  const run = async (command: () => Command) => {
    setNotice(null);
    setUndo(null);
    const result = await command();
    if (result.isErr()) setNotice(describePassageError(result.error));
    return result.isOk();
  };
  const remove = async (
    branch: PassageBranch,
    version: BranchVersion,
    index: number,
  ) => {
    if (await run(() => controller.deleteAlternative(branch.id, version.id))) {
      setUndo({
        text: `Removed “${version.label}”.`,
        run: () => controller.restoreAlternative(branch.id, version, index),
      });
      root.current?.focus();
    }
  };
  const versionMenu = (
    branch: PassageBranch,
    version: BranchVersion,
    index: number,
  ): MenuItem[] =>
    version.isOriginal
      ? []
      : menuItems({
          label: "Remove",
          icon: Trash2,
          danger: true,
          run: () => void remove(branch, version, index),
        });

  return (
    <section
      className="tool earlier-versions"
      aria-label="Earlier versions"
      ref={root}
      tabIndex={-1}
    >
      <ToolTitle>Earlier versions</ToolTitle>
      {state.error !== null && (
        <p className="tool-problem" role="alert">
          The versions could not be loaded: {state.error}
        </p>
      )}
      {state.unreadable !== null && (
        <div className="tool-problem" role="alert">
          The beats or earlier versions stored for this document could not be
          read ({state.unreadable.branches ?? state.unreadable.beats}). The text
          is safe.{" "}
          {!readOnly && (
            <button
              type="button"
              className="text-action"
              onClick={() => void run(() => controller.discardUnreadable())}
            >
              Discard what can’t be read
            </button>
          )}
        </div>
      )}
      {notice !== null && (
        <p className="tool-problem" role="alert">
          {notice}
        </p>
      )}
      {state.status === "ready" &&
        state.unreadable === null &&
        state.branches.length === 0 && (
          <p className="tool-empty">
            None. A new draft or a rewrite keeps the text it replaces here.
          </p>
        )}
      {state.branches.map((branch) => {
        const title = scopeOf(
          branch,
          state.beats.find(
            (beat) =>
              branch.kind === "blocks" &&
              (beat.id === branch.scope.beatId ||
                branch.scope.blockIds.every(
                  (id) => state.anchors[id] === beat.id,
                )),
          )?.name,
        );
        return (
          <article
            key={branch.id}
            className="earlier-passage"
            data-branch-id={branch.id}
            aria-label={title}
          >
            <header className="tool-row">
              <h3 className="tool-row-main">{title}</h3>
              {!readOnly && (
                <MenuButton
                  label={`Actions for ${title}`}
                  items={() => [
                    {
                      label: "Keep the current version only",
                      icon: Check,
                      danger: true,
                      run: () => setClosing(branch.id),
                    },
                  ]}
                />
              )}
            </header>
            {closing === branch.id && (
              <fieldset className="tool-confirm">
                <p>Let the other versions go? This can’t be undone.</p>
                <div className="actions">
                  <button
                    type="button"
                    className="button button-small button-danger-solid"
                    // biome-ignore lint/a11y/noAutofocus: the confirmation replaces the menu that had focus
                    autoFocus
                    onClick={() => {
                      setClosing(null);
                      root.current?.focus();
                      void run(() => controller.removeBranch(branch.id));
                    }}
                  >
                    Let them go
                  </button>
                  <button
                    type="button"
                    className="button button-small button-ghost"
                    onClick={() => setClosing(null)}
                  >
                    Cancel
                  </button>
                </div>
              </fieldset>
            )}
            <ul className="earlier-list">
              {branch.versions.map((version, index) => {
                const active = branch.activeVersionId === version.id;
                return (
                  <li
                    key={version.id}
                    data-version-id={version.id}
                    data-active={active}
                    {...(readOnly || version.isOriginal
                      ? {}
                      : menu.context(version.label, () =>
                          versionMenu(branch, version, index),
                        ))}
                  >
                    <div className="tool-row">
                      <span className="tool-row-main">
                        {version.label}
                        {active && (
                          <span className="earlier-note">In the text</span>
                        )}
                      </span>
                      {!readOnly && !active && (
                        <button
                          type="button"
                          className="button button-ghost button-small"
                          onClick={() =>
                            void run(() =>
                              controller.switchAlternative(
                                branch.id,
                                version.id,
                              ),
                            )
                          }
                        >
                          Put back
                        </button>
                      )}
                      {!readOnly && !version.isOriginal && (
                        <MenuButton
                          label={`Actions for ${version.label}`}
                          items={() => versionMenu(branch, version, index)}
                        />
                      )}
                    </div>
                    {version.source.kind === "rewrite" && (
                      <p className="earlier-note">
                        AI
                        {version.source.model && ` · ${version.source.model}`}
                        {version.source.prompt && `: ${version.source.prompt}`}
                      </p>
                    )}
                    <div className="earlier-text">
                      <FormattedVersion version={version} />
                    </div>
                  </li>
                );
              })}
            </ul>
          </article>
        );
      })}
      {undo && (
        <output className="tool-undo">
          <span>{undo.text}</span>
          <button
            type="button"
            className="text-action"
            onClick={() => void run(undo.run)}
          >
            Undo
          </button>
          <button
            type="button"
            className="icon-button"
            aria-label="Dismiss"
            onClick={() => setUndo(null)}
          >
            <X size={14} aria-hidden="true" />
          </button>
        </output>
      )}
      {menu.node}
    </section>
  );
}

function scopeOf(branch: PassageBranch, beat: string | undefined): string {
  if (branch.kind === "inline") return "Part of a paragraph";
  if (beat !== undefined) return beat;
  const count = branch.scope.blockIds.length;
  return count === 1 ? "One paragraph" : `${count} paragraphs`;
}

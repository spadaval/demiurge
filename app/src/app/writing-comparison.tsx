import { type ReactNode, useMemo } from "react";
import { object } from "~/agent/proposal-plan";
import { parseGeneratedText } from "~/content/generated-text";
import type { Inline, TopBlock } from "~/content/schema";
import { FormattedBlock, FormattedInlines } from "./formatted-text";
import {
  inlinesText,
  parseTextToInlines,
  sliceInlines,
  topBlockText,
} from "./passages-model";
import { TextComparison } from "./text-comparison";
import type { WritingDraft } from "./writing-work";

function LinkDestinations({ inlines }: { inlines: readonly Inline[] }) {
  const links = inlines.filter((node) => "type" in node);
  if (!links.length) return null;
  return (
    <dl className="writing-link-targets" aria-label="Link destinations">
      {links.map((link, index) => (
        <div key={`${index}:${link.url}`}>
          <dt>{inlinesText(link.children)}</dt>
          <dd>{link.url}</dd>
        </div>
      ))}
    </dl>
  );
}
function sourceInlines(blocks: readonly TopBlock[]): Inline[] {
  return blocks.flatMap((block) =>
    block.type === "ai_segment"
      ? sourceInlines(block.children)
      : block.type === "hr"
        ? []
        : block.children,
  );
}

/** Read only the source captured for this request. A beat deliberately sends
 * no excerpt; its fingerprint holds the ordered anchor IDs at request time. */
export function writingComparisonSource(
  draft: Pick<WritingDraft, "target" | "tree" | "fingerprint">,
): TopBlock[] | null {
  const { target, tree } = draft;
  if (!target) return [];
  if (target.kind === "inline") {
    const block = tree.find((b) => b.id === target.blockId);
    if (
      !block ||
      block.type === "ai_segment" ||
      block.type === "hr" ||
      block.type === "placeholder"
    )
      return null;
    return [
      {
        ...block,
        children: sliceInlines(
          block.children,
          target.startOffset,
          target.endOffset,
        ),
      },
    ];
  }
  let ids: readonly string[];
  if (target.kind === "blocks") ids = target.blockIds;
  else if (target.kind === "beat") {
    const captured: unknown = JSON.parse(draft.fingerprint);
    if (
      !object(captured) ||
      !Array.isArray(captured.ids) ||
      !captured.ids.every((id) => typeof id === "string")
    )
      return null;
    ids = captured.ids;
  } else return null;
  const wanted = new Set(ids);
  const blocks = tree.filter((b) => wanted.has(b.id));
  return blocks.length === ids.length ? blocks : null;
}

export function WritingComparison({
  draft,
  stale,
  children,
}: {
  draft: WritingDraft;
  stale: boolean;
  /** What can be done with the draft, right under its text. */
  children: ReactNode;
}) {
  const source = useMemo(() => writingComparisonSource(draft), [draft]);
  const paragraphs = useMemo(
    () => parseGeneratedText(draft.text),
    [draft.text],
  );
  const inline = useMemo(() => parseTextToInlines(draft.text), [draft.text]);
  const before = source === null ? null : source.map(topBlockText).join("\n\n");
  const inserted = paragraphs.map((p) => inlinesText(p.children)).join("\n\n");
  const alternative =
    draft.target?.kind === "inline" ? inlinesText(inline) : inserted;
  const passage = (below?: ReactNode) => (
    <TextComparison
      before=""
      after={inserted}
      beforeLabel="No text is replaced"
      afterLabel="Inserted text"
      stale={stale}
    >
      {below}
    </TextComparison>
  );
  return (
    <div className="writing-comparison">
      {draft.target ? (
        <TextComparison
          before={before}
          after={alternative}
          beforeLabel="Original"
          afterLabel="Draft"
          stale={stale}
        >
          {children}
        </TextComparison>
      ) : (
        <>
          <p>New material: it replaces nothing.</p>
          {passage(children)}
        </>
      )}
      {draft.target && (
        <details>
          <summary>As a new passage</summary>
          {passage()}
        </details>
      )}
      {!paragraphs.length && (
        <p>The output has no insertable text. Copy or discard it.</p>
      )}
      <details>
        <summary>Formatting and links</summary>
        {draft.target && (
          <>
            <p>Original</p>
            <div className="writing-formatted">
              {source?.map((block) => (
                <FormattedBlock key={block.id} block={block} />
              )) ?? "Source unavailable"}
              {source && <LinkDestinations inlines={sourceInlines(source)} />}
            </div>
            <p>Draft</p>
            <div className="writing-formatted">
              {draft.target.kind === "inline" ? (
                <p>
                  <FormattedInlines inlines={inline} />
                </p>
              ) : (
                paragraphs.map((p, i) => (
                  <p key={`${i}:${inlinesText(p.children).slice(0, 16)}`}>
                    <FormattedInlines inlines={p.children} />
                  </p>
                ))
              )}
              <LinkDestinations
                inlines={
                  draft.target.kind === "inline"
                    ? inline
                    : paragraphs.flatMap((p) => p.children)
                }
              />
            </div>
          </>
        )}
        <p>Insert after passage</p>
        <div className="writing-formatted">
          {paragraphs.map((p, i) => (
            <p key={`${i}:${inlinesText(p.children).slice(0, 16)}`}>
              <FormattedInlines inlines={p.children} />
            </p>
          ))}
          <LinkDestinations inlines={paragraphs.flatMap((p) => p.children)} />
        </div>
      </details>
      <details>
        <summary>Unparsed draft output · used by Copy</summary>
        <section className="writing-raw" aria-label="Unparsed draft output">
          {draft.text || <em>Empty text</em>}
        </section>
      </details>
    </div>
  );
}

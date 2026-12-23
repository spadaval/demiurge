/** A passage's own formatting, shown outside the editor. */
import type { ReactNode } from "react";
import type { Inline, Text, TopBlock } from "~/content/schema";
import { type BranchVersion, isInlineLink } from "./passages-model";

// ------------------------------------------------------------------ Formatted excerpts

function renderLeaf(leaf: Text, key: string): ReactNode {
  let content: ReactNode = leaf.text;
  if (leaf.code) content = <code>{content}</code>;
  if (leaf.strikethrough) content = <s>{content}</s>;
  if (leaf.italic) content = <em>{content}</em>;
  if (leaf.bold) content = <strong>{content}</strong>;
  return <span key={key}>{content}</span>;
}

export function FormattedInlines({
  inlines,
}: {
  readonly inlines: readonly Inline[];
}) {
  return (
    <>
      {inlines.map((node, index) => {
        const key = `${index}-${isInlineLink(node) ? node.url : node.text.slice(0, 12)}`;
        if (isInlineLink(node)) {
          return (
            <span
              key={key}
              className="passages-excerpt-link"
              data-url={node.url}
            >
              {node.children.map((leaf, leafIdx) =>
                renderLeaf(leaf, `${key}-${leafIdx}`),
              )}
            </span>
          );
        }
        return renderLeaf(node, key);
      })}
    </>
  );
}

export function FormattedBlock({ block }: { readonly block: TopBlock }) {
  switch (block.type) {
    case "hr":
      return <hr className="passages-excerpt-hr" />;
    case "placeholder":
      return <p>{block.children[0].text}</p>;
    case "ai_segment":
      return (
        <div>
          {block.children.map((child) => (
            <FormattedBlock key={child.id} block={child} />
          ))}
        </div>
      );
    case "h1":
      return (
        <h1>
          <FormattedInlines inlines={block.children} />
        </h1>
      );
    case "h2":
      return (
        <h2>
          <FormattedInlines inlines={block.children} />
        </h2>
      );
    case "h3":
      return (
        <h3>
          <FormattedInlines inlines={block.children} />
        </h3>
      );
    case "blockquote":
      return (
        <blockquote>
          <FormattedInlines inlines={block.children} />
        </blockquote>
      );
    case "p": {
      const prefix =
        block.listStyleType === "disc"
          ? "• "
          : block.listStyleType === "decimal"
            ? "1. "
            : "";
      return (
        <p
          style={
            block.indent !== undefined
              ? { paddingLeft: `${(block.indent - 1) * 14}px` }
              : undefined
          }
        >
          {prefix}
          <FormattedInlines inlines={block.children} />
        </p>
      );
    }
  }
}

export function FormattedVersion({
  version,
}: {
  readonly version: BranchVersion;
}) {
  if ("blocks" in version) {
    return (
      <>
        {version.blocks.map((block) => (
          <FormattedBlock key={block.id} block={block} />
        ))}
      </>
    );
  }
  return (
    <p>
      <FormattedInlines inlines={version.inlines} />
    </p>
  );
}

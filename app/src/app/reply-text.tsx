/**
 * What the co-author says, as a reader sees it. Models write Markdown, and
 * name records by the refs their tools use: the marks become type, and
 * `actor:mara` becomes Mara's name.
 *
 * It reads as much of Markdown as a chat uses, and shows anything else as it
 * was written. A reply is drawn many times while it streams in, so an open
 * mark simply shows until its other half arrives.
 */
import { Fragment, memo, type ReactNode, useMemo } from "react";
import { createTeller } from "~/agent/doing";
import type { Story } from "~/story/story";

const REF =
  /`?\b(actor|entity|object|book|chapter|scene|event|count|folder|drive|fact|version|knowledge|open-question|reader-question|candidate):[\w-]+(?:\/[\w-]+)?`?/g;

/** The text with every ref to a known record as that record's name. */
export function withNames(
  text: string,
  nameOf: (ref: string) => string | null,
): string {
  const name = (ref: string) => nameOf(ref.replaceAll("`", ""));
  return (
    text
      // "Mara Vance (actor:mara)" already says who it is.
      .replace(/\s*\(([^()\n]*)\)/g, (whole, inside: string) => {
        const refs = inside.match(REF) ?? [];
        const rest = inside.replace(REF, "").replace(/[\s,;`]/g, "");
        const names = refs.map(name);
        return refs.length > 0 &&
          rest === "" &&
          names.every((each) => each !== null && text.includes(each))
          ? ""
          : whole;
      })
      .replace(REF, (ref) => name(ref) ?? ref)
  );
}

type Block =
  | { readonly kind: "p" | "h" | "quote" | "code"; readonly text: string }
  | {
      readonly kind: "ul" | "ol";
      readonly items: readonly string[];
      readonly start: number;
    };

const ITEM = /^\s*(?:([-*•])|(\d{1,3})[.)])\s+(.*)$/;

export function blocksOfReply(text: string): Block[] {
  const blocks: Block[] = [];
  const lines = text.split("\n");
  for (let at = 0; at < lines.length; ) {
    const line = lines[at] ?? "";
    if (line.trim() === "" || /^\s*(?:-{3,}|\*{3,})\s*$/.test(line)) {
      at++;
      continue;
    }
    if (line.startsWith("```")) {
      const end = lines.findIndex((l, i) => i > at && l.startsWith("```"));
      const to = end === -1 ? lines.length : end;
      blocks.push({ kind: "code", text: lines.slice(at + 1, to).join("\n") });
      at = to + 1;
      continue;
    }
    const heading = /^#{1,6}\s+(.*?)\s*#*$/.exec(line);
    if (heading) {
      blocks.push({ kind: "h", text: heading[1] ?? "" });
      at++;
      continue;
    }
    const first = ITEM.exec(line);
    if (first) {
      const kind = first[1] ? "ul" : "ol";
      const items: string[] = [];
      for (; at < lines.length; at++) {
        const next = lines[at] ?? "";
        const item = ITEM.exec(next);
        if (item) {
          if (Boolean(item[1]) !== (kind === "ul")) break;
          items.push(item[3] ?? "");
        } else if (next.trim() === "") {
          // A blank line between items keeps the list; one after it ends it.
          if (!ITEM.test(lines[at + 1] ?? "")) break;
        } else if (/^\s+/.test(next))
          items.push(`${items.pop()}\n${next.trim()}`);
        else break;
      }
      blocks.push({ kind, items, start: Number(first[2] ?? 1) });
      continue;
    }
    const isQuote = line.startsWith(">");
    const said: string[] = [];
    for (; at < lines.length; at++) {
      const next = lines[at] ?? "";
      if (
        next.trim() === "" ||
        next.startsWith(">") !== isQuote ||
        (said.length > 0 && (ITEM.test(next) || /^(#{1,6}\s|```)/.test(next)))
      )
        break;
      said.push(isQuote ? next.replace(/^>\s?/, "") : next);
    }
    blocks.push({ kind: isQuote ? "quote" : "p", text: said.join("\n") });
  }
  return blocks;
}

const MARKS =
  /(\*\*|__)(?=\S)([\s\S]*?\S)\1|(?<![\w*])\*(?=[^\s*])([^*\n]*?[^\s*])\*(?!\w)|(?<!\w)_(?=[^\s_])([^_\n]*?[^\s_])_(?!\w)|`([^`\n]+)`/g;

function inline(text: string): ReactNode {
  const parts: ReactNode[] = [];
  let from = 0;
  for (const mark of text.matchAll(MARKS)) {
    const [whole, , bold, star, line, code] = mark;
    parts.push(text.slice(from, mark.index));
    parts.push(
      bold !== undefined ? (
        <strong>{inline(bold)}</strong>
      ) : code !== undefined ? (
        <code>{code}</code>
      ) : (
        <em>{inline(star ?? line ?? "")}</em>
      ),
    );
    from = mark.index + whole.length;
  }
  parts.push(text.slice(from));
  // Parts of a fixed text never move.
  // biome-ignore lint/suspicious/noArrayIndexKey: see above
  return parts.map((part, i) => <Fragment key={i}>{part}</Fragment>);
}

export const ReplyText = memo(function ReplyText({
  text,
  story,
}: {
  text: string;
  story: Story | null;
}) {
  const blocks = useMemo(
    () => blocksOfReply(withNames(text, createTeller(() => story).nameOf)),
    [text, story],
  );
  return (
    <div className="said">
      {blocks.map((block, i) => {
        const key = `${i} ${block.kind}`;
        switch (block.kind) {
          case "ul":
          case "ol": {
            const List = block.kind;
            return (
              <List
                key={key}
                {...(List === "ol" ? { start: block.start } : {})}
              >
                {block.items.map((item, n) => (
                  // biome-ignore lint/suspicious/noArrayIndexKey: a fixed text
                  <li key={n}>{inline(item)}</li>
                ))}
              </List>
            );
          }
          case "h":
            return <h4 key={key}>{inline(block.text)}</h4>;
          case "quote":
            return <blockquote key={key}>{inline(block.text)}</blockquote>;
          case "code":
            return <pre key={key}>{block.text}</pre>;
          default:
            return <p key={key}>{inline(block.text)}</p>;
        }
      })}
    </div>
  );
});

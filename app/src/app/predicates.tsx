/**
 * How a change in the story reads on a page: its verb, in the colour of what
 * it did, and the things it names as links. The event editor has whole
 * sentences, "Mara lost the astrolabe"; an article leaves itself out,
 * "lost the astrolabe".
 */
import { Fragment } from "react";
import type { ChangePart, Predicate } from "~/story/event-changes";
import { formatRef } from "~/story/refs";
import type { Ref } from "~/story/story";
import { RecordRef, ViewLink } from "./inspector-parts";
import "./predicates.css";

/** Its parts in a row. A record none of them names is behind the verb. */
export function ChangeParts({
  parts,
  record = null,
}: {
  parts: readonly ChangePart[];
  record?: Ref | null;
}) {
  const named = parts.some(
    (part) =>
      part.kind === "ref" &&
      record !== null &&
      formatRef(part.ref) === formatRef(record),
  );
  const say = (part: ChangePart) => {
    switch (part.kind) {
      case "ref":
        return <RecordRef subject={part.ref} />;
      case "etude":
        return <ViewLink view="etudes">{part.title}</ViewLink>;
      case "text":
        return part.text;
      case "verb":
        return record && !named ? (
          <RecordRef subject={record} className="ref change-verb">
            <span data-tone={part.tone}>{part.text}</span>
          </RecordRef>
        ) : (
          <span className="change-verb" data-tone={part.tone}>
            {part.text}
          </span>
        );
    }
  };
  return parts.map((part, i) => (
    // biome-ignore lint/suspicious/noArrayIndexKey: the parts of one sentence
    <Fragment key={i}>
      {i > 0 && " "}
      {say(part)}
    </Fragment>
  ));
}

/** What an event changed about the article it is read on. */
export function Predicates({ list }: { list: readonly Predicate[] }) {
  return (
    list.length > 0 && (
      <ul className="predicates">
        {list.map(({ key, parts }) => (
          <li key={key}>
            <ChangeParts parts={parts} />
          </li>
        ))}
      </ul>
    )
  );
}

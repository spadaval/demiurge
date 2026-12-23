/**
 * An article in brief, beside the text that names it: what it is, its
 * summary, what is true of it and where else it is. Read here, changed on
 * its own page.
 */
import { Link } from "@tanstack/react-router";
import { ArrowUpRight } from "lucide-react";
import { type CSSProperties, useEffect, useState } from "react";
import { textBlocks } from "~/editor/layer-plugin";
import { entityBacklinks } from "~/story/queries";
import { parseRef } from "~/story/refs";
import { articleDocument } from "~/story/store";
import { refExists, resolveRef } from "~/story/story";
import { refLabel } from "~/story/touches";
import { isArticleSubject } from "./article-drafts";
import { articleRecord } from "./articles";
import { useServices, useStore } from "./hooks";
import { articleKindLabel } from "./inspector-parts";
import { kindHue } from "./kind-hue";
import { articleKindOf } from "./world";
import "./reference.css";

export function Reference({ at }: { at: string }) {
  const { bible, manuscript } = useServices();
  const reading = useStore(bible.state);
  const book = useStore(manuscript.state);
  const parsed = parseRef(at);
  const story = reading.kind === "ready" ? reading.story : null;
  const ref = story && parsed.isOk() ? resolveRef(story, parsed.value) : null;
  const documentId = story && ref ? articleDocument(story, ref) : undefined;
  /** How its article opens, for one with no summary. */
  const [opened, setOpened] = useState({ of: documentId, text: "" });
  useEffect(() => {
    if (documentId === undefined) return;
    let current = true;
    void bible.storage.documents.load(documentId).then((found) => {
      if (!current || found.isErr()) return;
      const { content } = found.value;
      const first = textBlocks(Array.isArray(content) ? content : []).find(
        ({ text }) => text.trim() !== "",
      );
      setOpened({ of: documentId, text: first?.text ?? "" });
    });
    return () => {
      current = false;
    };
  }, [bible, documentId]);
  if (!story) return null;
  if (!ref || !isArticleSubject(ref) || !refExists(story, ref))
    return <p className="tool">This article is gone.</p>;
  const kind = articleKindOf(story, ref);
  const summary = articleRecord(story, ref)?.summary?.trim();
  const facts = story.facts.filter((fact) =>
    fact.about.some((r) => r.kind === ref.kind && r.id === ref.id),
  );
  const scenes = entityBacklinks(story, ref).scenes.flatMap(({ id }) => {
    const scene = story.scenes.find((s) => s.id === id);
    return scene ? [scene] : [];
  });
  const name = refLabel(story, ref);
  const opening = opened.of === documentId ? opened.text : "";
  return (
    <section
      className="tool reference"
      aria-label={name}
      style={{ "--kind": kind ? kindHue(kind) : undefined } as CSSProperties}
    >
      <h2 className="reference-name">
        <Link to="/world" search={{ at }} title="Open the article">
          {name}
          <ArrowUpRight size={16} aria-hidden="true" />
        </Link>
      </h2>
      <p className="reference-kind">{articleKindLabel(story, ref)}</p>
      {summary || opening ? (
        <p className="reference-summary">{summary || opening}</p>
      ) : (
        facts.length === 0 && (
          <p className="tool-empty">Nothing is written about it yet.</p>
        )
      )}
      {facts.length > 0 && (
        <>
          <h3 className="tool-subhead">Facts</h3>
          <ul className="reference-list">
            {facts.map((fact) => (
              <li key={fact.id}>{fact.text}</li>
            ))}
          </ul>
        </>
      )}
      {scenes.length > 0 && (
        <>
          <h3 className="tool-subhead">Scenes</h3>
          <ul className="reference-list">
            {scenes.map((scene) => {
              const number =
                book.kind === "ready" && scene.documentId !== undefined
                  ? book.view.scenes.get(scene.documentId)?.position
                  : undefined;
              const label = (
                <>
                  {number && <span className="num">{number} </span>}
                  {refLabel(story, { kind: "scene", id: scene.id })}
                </>
              );
              return (
                <li key={scene.id}>
                  {scene.documentId === undefined ? (
                    <Link to="/world" search={{ at: `scene:${scene.id}` }}>
                      {label}
                    </Link>
                  ) : (
                    <Link
                      to="/doc/$documentId"
                      params={{ documentId: scene.documentId }}
                    >
                      {label}
                    </Link>
                  )}
                </li>
              );
            })}
          </ul>
        </>
      )}
    </section>
  );
}

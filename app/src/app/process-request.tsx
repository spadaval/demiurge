import type { Proposal } from "~/agent/proposals";
import type { JsonValue } from "~/llm/types";
import { Dialog } from "./dialog";
import { reviewModel } from "./story-review-rows";
import "./scratchpad-process.css";

/** A request to the model as it goes out, for whoever wants to read it. */
export function ProcessRequest({
  url,
  prompt,
  offered,
  request,
}: {
  url: string;
  prompt: string;
  offered: readonly string[];
  request: unknown;
}) {
  return (
    <div className="process-request">
      <p>Destination: {url}</p>
      <p>{prompt}</p>
      <p>Tools: {offered.join(", ")}</p>
      <pre>{JSON.stringify(request, null, 2)}</pre>
    </div>
  );
}

/** Everything one attempt sent, first the text the writer chose. */
export function ProcessSent({
  proposal: p,
  onClose,
}: {
  proposal: Proposal;
  onClose: () => void;
}) {
  const [first, ...later] = p.steps;
  // What came back goes out again with every later request.
  const conversation: JsonValue[] = p.steps
    .slice(0, -1)
    .map(({ response, answers }) => ({ response, answers }));
  return (
    <Dialog title="What was sent" onClose={onClose} wide easy>
      <div className="process-sent">
        <p>
          This text went to {reviewModel(p) ?? "the default model"}. It is saved
          with the world.
        </p>
        <blockquote className="excerpt">{p.source.text}</blockquote>
        {p.source.context && (
          <blockquote className="excerpt">{p.source.context}</blockquote>
        )}
        {first && (
          <details>
            <summary>The first request</summary>
            <ProcessRequest
              url={first.request.url}
              prompt={p.systemPrompt}
              offered={p.offered}
              request={first.request}
            />
          </details>
        )}
        {later.length > 0 && (
          <details>
            <summary>What later requests added</summary>
            <div className="process-request">
              <p>
                The model’s own replies, and what it was told of the world when
                it looked something up.
              </p>
              <pre>{JSON.stringify(conversation, null, 2)}</pre>
            </div>
          </details>
        )}
      </div>
    </Dialog>
  );
}

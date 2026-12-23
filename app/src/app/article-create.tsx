import { useServices, useStore } from "./hooks";

export function ArticleCreationProblem() {
  const { articles } = useServices();
  const state = useStore(articles.creation);
  return (
    <>
      {state.problem && (
        <p className="save-problem" role="alert">
          Article not opened. {state.problem}
        </p>
      )}
      {state.saved && !state.pending && (
        <p className="article-saved">
          Your article is saved.{" "}
          <button
            type="button"
            className="button"
            onClick={() => void articles.reopen()}
          >
            Open saved article
          </button>{" "}
          <button
            type="button"
            className="button"
            onClick={() => articles.dismissCreated()}
          >
            Dismiss
          </button>
        </p>
      )}
    </>
  );
}

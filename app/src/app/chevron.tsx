/**
 * The fold chevron the sidebar uses everywhere: its section heads, books
 * and chapters, and the Wiki's folders. It points right when folded and
 * down when open; the open turn is CSS (`.sidebar-chevron`).
 */
export function Chevron() {
  return (
    <svg
      className="sidebar-chevron"
      width="10"
      height="10"
      viewBox="0 0 10 10"
      aria-hidden="true"
    >
      <path
        d="M3 2l3.5 3L3 8"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.25"
      />
    </svg>
  );
}

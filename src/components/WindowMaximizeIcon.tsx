export function WindowMaximizeIcon({
  maximized,
  className = "h-3 w-3",
}: {
  maximized: boolean;
  className?: string;
}) {
  if (maximized) {
    return (
      <svg
        aria-hidden="true"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
        className={className}
        data-window-maximize-state="restore"
      >
        <rect width="14" height="14" x="3" y="7" rx="2" />
        <path d="M7 7V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2h-2" />
      </svg>
    );
  }

  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      data-window-maximize-state="maximize"
    >
      <rect width="18" height="18" x="3" y="3" rx="2" />
    </svg>
  );
}

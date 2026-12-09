export function Mark({ className, title }: { className?: string; title?: string }) {
  return (
    <svg
      className={className}
      viewBox="0 0 82 100"
      role={title ? "img" : undefined}
      aria-hidden={title ? undefined : true}
      aria-label={title}
    >
      <path
        fill="currentColor"
        d="M6,4h14v14h-14z M6,24h14v76h-14z M62,4h14v14h-14z M62,24h14v76h-14z M26,53.50h30v11h-30z M26,70.50h30v29.50h-30z"
      />
    </svg>
  );
}

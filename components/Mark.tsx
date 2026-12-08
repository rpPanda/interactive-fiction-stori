export function Mark({ className, title }: { className?: string; title?: string }) {
  return (
    <svg
      className={className}
      viewBox="0 0 60 100"
      role={title ? "img" : undefined}
      aria-hidden={title ? undefined : true}
      aria-label={title}
    >
      <path
        fill="currentColor"
        d="M30,0h16v40h-16V16L14,27V11zM4,45h52v10h-52zM30,60h16v40h-16V76L14,87V71z"
      />
    </svg>
  );
}

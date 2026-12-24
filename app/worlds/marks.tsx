import type { Status } from "@/src/viewer/map";
import { INK_STEPS } from "@/src/viewer/map";
import s from "./viewer.module.css";

export const STATUS_LABEL: Record<Status, string> = {
  shared: "Shares a name with another entity",
  merge: "May be the same as another entity",
  kinds: "Same name as an entity of another kind",
  silent: "No mention found in the text",
};

/** Status marks are drawn in ink: two overlapping squares, a joined pair, a half-inked square, a broken square. */
export function StatusMark({ status }: { status: Status }) {
  return (
    <svg className={s.mark} viewBox="0 0 14 14" role="img" aria-label={STATUS_LABEL[status]}>
      <title>{STATUS_LABEL[status]}</title>
      {status === "shared" ? (
        <g fill="none" stroke="currentColor" strokeWidth="1.5">
          <rect x="1" y="1" width="8" height="8" />
          <rect x="5" y="5" width="8" height="8" />
        </g>
      ) : status === "merge" ? (
        <g fill="currentColor">
          <rect x="0.5" y="4" width="5" height="6" />
          <rect x="8.5" y="4" width="5" height="6" />
          <rect x="5" y="6.25" width="4" height="1.5" />
        </g>
      ) : status === "kinds" ? (
        <g>
          <path d="M1 1H13L1 13Z" fill="currentColor" />
          <rect x="1" y="1" width="12" height="12" fill="none" stroke="currentColor" strokeWidth="1.5" />
        </g>
      ) : (
        <rect x="1.5" y="1.5" width="11" height="11" fill="none" stroke="currentColor" strokeWidth="1.5" strokeDasharray="2.5 2" />
      )}
    </svg>
  );
}

/** A page the author checked: an inked square with a tick cut out of it, drawn like the status marks. */
export function Tick({ label = "Checked" }: { label?: string }) {
  return (
    <svg className={s.mark} viewBox="0 0 14 14" role="img" aria-label={label}>
      <title>{label}</title>
      <rect x="1" y="1" width="12" height="12" fill="currentColor" />
      <path d="M3.5 7.2 6 9.7 10.6 4.6" fill="none" stroke="var(--proof)" strokeWidth="1.8" />
    </svg>
  );
}

export function Legend({ statuses, unit, counting = "Mentions" }: { statuses: Status[]; unit: string; counting?: string }) {
  return (
    <div className={s.legend} role="group" aria-label="Key">
      <span>
        {counting} per {unit}:
      </span>
      {INK_STEPS.map((step) => (
        <span key={step.step}>
          <i className={s.swatch} data-step={step.step} aria-hidden="true" />
          {step.label}
        </span>
      ))}
      {statuses.map((status) => (
        <span key={status}>
          <StatusMark status={status} />
          {STATUS_LABEL[status]}
        </span>
      ))}
    </div>
  );
}

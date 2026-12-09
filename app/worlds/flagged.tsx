import Link from "next/link";
import { passageLabel } from "@/src/viewer/map";
import { passageHref } from "@/src/viewer/queries";
import type { FlaggedItem } from "@/src/viewer/review";
import { ActionForm } from "./edit-form";
import s from "./viewer.module.css";

/** A flagged item: what was found, why a check doubted it, and Accept or Reject. */
/** `back` is the page to return to after Accept, which shows the new moment with its Undo. */
export function Flagged({ worldId, item, unit, editing, back }: { worldId: string; item: FlaggedItem; unit: string; editing: boolean; back: string }) {
  return (
    <li className={s.proposal} data-status="pending">
      <div className={s.proposalBody}>
        <p>
          <strong>{item.line}</strong>
        </p>
        {item.detail ? <p>{item.detail}</p> : null}
        <ol className={s.samples}>
          <li>
            <blockquote>&ldquo;{item.quote}&rdquo;</blockquote>
            {item.passage ? (
              <Link href={passageHref(item.passage)} className={s.link}>
                {passageLabel(item.passage, unit, false)}
              </Link>
            ) : null}
          </li>
        </ol>
        <p className={s.meta}>Doubted because {item.reason.replace(/^judged /, "the judge found it ")}</p>
      </div>
      <div className={s.decision}>
        {editing ? (
          <ActionForm fields={{ worldId, proposalId: item.id, back }} className={s.actions}>
            <button type="submit" name="intent" value="review.accept" className={s.button}>
              Accept
            </button>
            <button type="submit" name="intent" value="review.reject" className={s.textButton}>
              Reject
            </button>
          </ActionForm>
        ) : (
          <span className={s.meta}>Waiting for a decision</span>
        )}
      </div>
    </li>
  );
}

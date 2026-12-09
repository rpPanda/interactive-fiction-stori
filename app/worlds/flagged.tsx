import Link from "next/link";
import { passageLabel } from "@/src/viewer/map";
import { passageHref } from "@/src/viewer/queries";
import type { getFlaggedInteractions } from "@/src/viewer/relationships";
import { standingWords } from "@/src/world/describe";
import { ActionForm } from "./edit-form";
import s from "./viewer.module.css";

type Item = Awaited<ReturnType<typeof getFlaggedInteractions>>[number];

/** A flagged interaction: what was found, why a check doubted it, and Accept or Reject. */
/** `back` is the page to return to after Accept, which shows the new moment with its Undo. */
export function FlaggedInteraction({ worldId, item, unit, editing, back }: { worldId: string; item: Item; unit: string; editing: boolean; back: string }) {
  const body = item.proposal.body!;
  return (
    <li className={s.proposal} data-status="pending">
      <div className={s.proposalBody}>
        <p>
          <strong>
            {item.from.name} → {item.toward.name}: {standingWords(body.standings)}
          </strong>
        </p>
        <p>
          {body.summary}
          {body.certainty === "implied" ? <span className={s.meta}> Implied.</span> : null}
        </p>
        <ol className={s.samples}>
          <li>
            <blockquote>&ldquo;{body.quote}&rdquo;</blockquote>
            {body.passages[0] ? (
              <Link href={passageHref(body.passages[0])} className={s.link}>
                {passageLabel(body.passages[0], unit, false)}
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

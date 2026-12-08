"use client";

import { useActionState, type CSSProperties } from "react";
import type { WorldId } from "@/lib/catalogue";
import { fontByFamily, type Look } from "@/lib/look";
import { STEER_MAX } from "@/src/looks/prompt";
import { draftLooksAction } from "./actions";
import styles from "./looks.module.css";

export type DraftedLooks = {
  drafted: string;
  steer: string | null;
  candidates: { look: Look; rationale: string; repaired: boolean }[];
  dropped: number;
};

type Props = {
  world: WorldId;
  current: Look;
  /** Whether the builder's own look is a draft rather than the published look. */
  ownIsDraft: boolean;
  drafts: DraftedLooks | null;
  /** The drafted look on preview, if any. */
  previewing: Look | null;
  canDraft: boolean;
  onPreview: (look: Look) => void;
  onBack: () => void;
  onStart: () => void;
};

export function Candidates({ world, current, ownIsDraft, drafts, previewing, canDraft, onPreview, onBack, onStart }: Props) {
  const [state, action, pending] = useActionState(draftLooksAction, null);
  const isPreviewed = (look: Look) => previewing !== null && JSON.stringify(look) === JSON.stringify(previewing);
  const chosen = drafts?.candidates.find((c) => isPreviewed(c.look));

  return (
    <section className={styles.section} aria-labelledby="drafted">
      <h2 id="drafted" className={styles.sectionHeading}>
        Drafted looks
      </h2>
      {drafts?.candidates.length ? (
        <>
          <p className={styles.detail}>
            Drafted by a model from the world’s profile and voice. Each passes the reading checks
            {drafts.dropped ? `; ${drafts.dropped} that did not ${drafts.dropped === 1 ? "was" : "were"} dropped` : ""}. Choose one to
            see it on the reading page.
          </p>
          {drafts.steer ? <p className={styles.detail}>Direction given: “{drafts.steer}”</p> : null}
          <ul className={styles.strip}>
            <li>
              <button type="button" className={styles.tile} aria-pressed={previewing === null} onClick={onBack} disabled={pending}>
                <Specimen look={current} />
                <span className={styles.tileName}>{ownIsDraft ? "Your draft" : "Published"}</span>
              </button>
            </li>
            {drafts.candidates.map((c, i) => (
              <li key={c.look.name + i}>
                <button type="button" className={styles.tile} aria-pressed={isPreviewed(c.look)} onClick={() => onPreview(c.look)} disabled={pending}>
                  <Specimen look={c.look} />
                  <span className={styles.tileName}>{c.look.name}</span>
                </button>
              </li>
            ))}
          </ul>
          {chosen ? (
            <div className={styles.chosen} role="status">
              <p>
                <strong>{chosen.look.name}.</strong> {chosen.rationale}
              </p>
              {chosen.repaired ? <p className={styles.note}>Repaired once by the model to pass the reading checks.</p> : null}
              <div className={styles.actions}>
                <button type="button" className="button" onClick={onStart}>
                  Start from this look
                </button>
                <button type="button" className="textlink" onClick={onBack}>
                  {ownIsDraft ? "Back to your draft" : "Back to the published look"}
                </button>
              </div>
            </div>
          ) : null}
        </>
      ) : (
        <p className={styles.detail}>None yet. A model can draft three looks from the world’s profile and voice.</p>
      )}

      {canDraft ? (
        <form action={action} className={styles.draftForm} onSubmit={onBack}>
          <input type="hidden" name="world" value={world} />
          <label className={styles.field}>
            <span className={styles.label}>Direction for the model (optional)</span>
            <span className={styles.detail}>Such as “warmer paper” or “type from a railway timetable”.</span>
            <textarea name="steer" className={styles.area} rows={2} maxLength={STEER_MAX} disabled={pending} />
          </label>
          <div className={styles.actions}>
            <button type="submit" className="button" disabled={pending}>
              {drafts?.candidates.length ? "Draft three new looks" : "Draft three looks"}
            </button>
            <p className={styles.note} role="status">
              {pending
                ? "Drafting from the profile. This takes under a minute; the looks above are replaced when it is done."
                : state?.ok
                  ? state.message
                  : state?.error ?? null}
            </p>
          </div>
        </form>
      ) : (
        <p className={styles.note}>
          Drafting runs where world editing is switched on, or from the command line with{" "}
          <code>npx tsx scripts/draft-looks.ts --world {world}</code>.
        </p>
      )}
    </section>
  );
}

/** A small proof of a look: its paper, ink, heading face and body face, with the journal's leaf below. */
function Specimen({ look }: { look: Look }) {
  const face = (family: string) => `"${family}", ${fontByFamily(family)?.category === "sans" ? "sans-serif" : "serif"}`;
  const style = {
    "--s-ground": look.colors.ground,
    "--s-leaf": look.colors.leaf,
    "--s-ink": look.colors.ink,
    "--s-ink2": look.colors.ink2,
    "--s-hair": look.colors.hair,
  } as CSSProperties;
  return (
    <span className={styles.specimen} style={style} aria-hidden="true">
      <span
        className={styles.specimenHead}
        style={{ fontFamily: face(look.heading.family), fontWeight: look.heading.weight, letterSpacing: `${look.heading.tracking}em` }}
      >
        Aa
      </span>
      <span className={styles.specimenBody} style={{ fontFamily: face(look.body.family) }}>
        Chapter one
      </span>
      <span className={styles.specimenLeaf} />
    </span>
  );
}

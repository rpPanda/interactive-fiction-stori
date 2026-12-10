// The kit's fixed components for the reading page (plan/reading-ui-upgrade.md, "Kit variables on the page"). Each is one
// variant drawn from a closed list, set by the kit's data attributes on the page's root (lib/kit-style.ts) and the
// rules of read.module.css; none takes markup or style from a model. Ornaments are authored geometry (kit-marks.ts).

import type { DOCUMENT_FORMS, DOCUMENT_TEMPLATES, Groups } from "@/lib/kit-vocab";
import { chapterNumber, markOrnament, ORNAMENTS, type Epigraph as EpigraphText, type Footnote, type OrnamentName } from "./kit-marks";
import styles from "./read.module.css";

export function Ornament({ name, className }: { name: OrnamentName; className?: string }) {
  const { box, pieces } = ORNAMENTS[name];
  return (
    <svg className={className} viewBox={box} aria-hidden="true" focusable="false">
      {pieces.map((p, i) => (
        <path
          key={i}
          d={p.d}
          fill={p.stroke ? "none" : "currentColor"}
          fillRule={p.evenodd ? "evenodd" : undefined}
          stroke={p.stroke ? "currentColor" : undefined}
          strokeWidth={p.stroke ? 1.4 : undefined}
          strokeLinecap={p.stroke ? "round" : undefined}
          transform={p.mirror ? `matrix(-1 0 0 1 ${box.split(" ")[2]} 0)` : undefined}
        />
      ))}
    </svg>
  );
}

/** A chapter's number, in the kit's form. A screen reader hears the number in words whatever is set. */
export function ChapterNumber({ style, n, last }: { style: Groups["openings"]["number"]; n: number; last: boolean }) {
  const { shown, spoken } = chapterNumber(style, n, last);
  if (shown === spoken) return <span className={styles.chapterNo}>{shown}</span>;
  return (
    <span className={styles.chapterNo}>
      <span className="visually-hidden">{spoken}</span>
      <span aria-hidden="true">{shown}</span>
    </span>
  );
}

/** The mark above a chapter's heading. A picture is a rule until the pictures exist (G4). */
export function Headpiece({ kind }: { kind: Groups["openings"]["headpiece"] }) {
  if (kind === "none") return null;
  return kind === "ornament" ? (
    <div className={styles.headpiece} data-kind="ornament" aria-hidden="true">
      <Ornament name="headpiece" />
    </div>
  ) : (
    <div className={styles.headpiece} data-kind="rule" aria-hidden="true" />
  );
}

/** The chapter's epigraph, set under its heading. The kit says whether the page sets one; the story supplies it. */
export function Epigraph({ kind, epigraph }: { kind: Groups["openings"]["epigraph"]; epigraph?: EpigraphText | null }) {
  if (kind === "none" || !epigraph) return null;
  return (
    <figure className={styles.epigraph} data-kind={kind}>
      <blockquote>
        <p>{epigraph.text}</p>
      </blockquote>
      {epigraph.from ? <figcaption>{epigraph.from}</figcaption> : null}
    </figure>
  );
}

/** Where the scene changes inside a chapter. A blank line is the paragraph spacing, and no mark. */
export function SceneBreak({ kind }: { kind: Groups["breaks"]["scene"] }) {
  const ornament = markOrnament(kind);
  return (
    <div className={styles.sceneBreak} data-mark={kind} role="separator">
      {ornament ? <Ornament name={ornament} /> : null}
    </div>
  );
}

/** The mark that closes a chapter, when the kit's is an ornament; the rules and the oval are drawn by the page's CSS. */
export function CloseMark({ kind }: { kind: string }) {
  const ornament = markOrnament(kind);
  return ornament ? (
    <div className={styles.closeMark} aria-hidden="true">
      <Ornament name={ornament} />
    </div>
  ) : null;
}

/** What stands in the marker column of a choice: a numeral, an ornament, or nothing (the rule and the cameo are CSS). */
export function ChoiceMark({ kind, index }: { kind: string; index: number }) {
  if (kind === "ledger") return <>{["I", "II", "III", "IV"][index]}</>;
  if (kind === "numbered") return <>{index + 1}.</>;
  if (kind === "manicule" || kind === "seal" || kind === "tab") return <Ornament name={kind} />;
  return null;
}

/** Notes in the frame narrator's voice, at the foot of a chapter. Nothing supplies them yet. */
export function Footnotes({ notes }: { notes: Footnote[] }) {
  return (
    <aside className={styles.footnotes} aria-label="Notes">
      <ol>
        {notes.map((n) => (
          <li key={n.mark}>
            <span className={styles.footnoteMark}>{n.mark}</span> {n.text}
          </li>
        ))}
      </ol>
    </aside>
  );
}

/** The people met so far, in the proof margin of a wide screen. The journal keeps their fuller entries. */
export function MarginPeople({ people }: { people: { name: string; part: string }[] }) {
  return (
    <aside className={styles.margin} aria-label="People met">
      <ul>
        {people.map((p) => (
          <li key={p.name}>
            <strong>{p.name}</strong>, {p.part}
          </li>
        ))}
      </ul>
    </aside>
  );
}

const FORM_LABEL: Record<(typeof DOCUMENT_FORMS)[number], string> = {
  letter: "A letter",
  diary: "A diary entry",
  telegram: "A telegram",
  testimony: "A statement",
  cutting: "A newspaper cutting",
  caseFile: "A case file",
};

/**
 * A document set as print, from a fixed template (UI-9 will place these inside chapters). Its tint and rule come from
 * the page's data attributes; its template from the kit's, passed by whoever places it.
 */
export type DocumentProps = {
  form: (typeof DOCUMENT_FORMS)[number];
  template: (typeof DOCUMENT_TEMPLATES)[number];
  /** The heading block: a letter's dateline, a diary entry's date, a cutting's headline, a case file's number. */
  head?: string;
  /** A letter's salutation, or a telegram's address. */
  address?: string;
  paragraphs: string[];
  /** The signature, or a cutting's byline. */
  signed?: string;
};

export function DocumentLeaf({ form, template, head, address, paragraphs, signed }: DocumentProps) {
  return (
    <section className={styles.document} data-form={form} data-template={template} aria-label={FORM_LABEL[form]}>
      {head ? <p className={styles.documentHead}>{head}</p> : null}
      {address ? <p className={styles.documentAddress}>{address}</p> : null}
      {paragraphs.map((text, i) => (
        <p key={i} className={styles.documentBody}>
          {text}
        </p>
      ))}
      {signed ? <p className={styles.documentSigned}>{signed}</p> : null}
    </section>
  );
}

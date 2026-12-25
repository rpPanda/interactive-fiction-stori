// The kit's fixed components for the reading page (plan/reading-ui-upgrade.md, "Kit variables on the page"). Each is one
// variant drawn from a closed list, set by the kit's data attributes on the page's root (lib/kit-style.ts) and the
// rules of read.module.css; none takes markup or style from a model. Ornaments are authored geometry (kit-marks.ts).

import Image from "next/image";
import type { ReactNode } from "react";
import type { DOCUMENT_FORMS, DOCUMENT_TEMPLATES, Groups } from "@/lib/kit-vocab";
import { numberWord } from "@/lib/reading-text";
import type { Paragraph, SectionForm, SectionView } from "@/lib/story";
import { chapterNumber, documentFormOf, markOrnament, ORNAMENTS, partEndWords, SECTION_LABEL, type Epigraph as EpigraphText, type Footnote, type OrnamentName } from "./kit-marks";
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

/**
 * The mark above a chapter's heading, or in a part page's headpiece slot. A kit whose headpiece is a picture sets the picture it is
 * given (the headpiece drawn for the place, a band cropped from its middle third; decorative); where there is none, or the style
 * draws none, a picture is the rule.
 */
export function Headpiece({ kind, picture }: { kind: Groups["openings"]["headpiece"]; picture?: string | null }) {
  if (kind === "none") return null;
  if (kind === "picture" && picture) {
    return (
      <div className={styles.headpiece} data-kind="picture" aria-hidden="true">
        <Image src={picture} alt="" width={1536} height={1024} sizes="(max-width: 700px) 100vw, 38rem" unoptimized />
      </div>
    );
  }
  return kind === "ornament" ? (
    <div className={styles.headpiece} data-kind="ornament" aria-hidden="true">
      <Ornament name="headpiece" />
    </div>
  ) : (
    <div className={styles.headpiece} data-kind="rule" aria-hidden="true" />
  );
}

/**
 * A part's title page, where a longer book turns to its next part: the headpiece, the part's number and its name, and under
 * them the told line that led into it. Only the name the reader may see; what a part is for stays in the plan.
 */
export function PartPage({ number, title, headpiece, picture, children }: { number: number; title: string; headpiece: Groups["openings"]["headpiece"]; picture?: string | null; children?: ReactNode }) {
  return (
    <div className={styles.part}>
      <Headpiece kind={headpiece} picture={picture} />
      <h2 className={styles.partHeading} id={`part-${number}`}>
        <span className={styles.partNo}>Part {numberWord(number)}</span> <span>{title}</span>
      </h2>
      {children}
    </div>
  );
}

/**
 * Between the acts: where a part has ended, the reader has chosen and the next part is not in the book yet. The told line of the
 * turn stands above (it is the chapter's own); here are the story so far from the reader's own choices, the people met as names (a
 * name with an entry opens it), the one picture if one is drawn, and under it one ruled line and the stage in plain words.
 * No spinner, no count, no percent, no timer, no purpose of the part, nothing of what is to come. The next part's title page takes its place.
 */
export function PartEnd({
  recap,
  people,
  picture,
  stage,
  onWho,
  blankRef,
  hideWait = false,
}: {
  recap: string[];
  people: { name: string; entry: boolean }[];
  picture?: string | null;
  stage?: "planning" | "writing";
  onWho: (name: string, from: HTMLElement) => void;
  blankRef: (el: HTMLElement | null) => void;
  /** The reader's interlude owns the wait sentence and its controls. */
  hideWait?: boolean;
}) {
  return (
    <div className={styles.partEnd}>
      {recap.length ? (
        <section aria-labelledby="part-end-sofar">
          <h3 className={styles.partEndHead} id="part-end-sofar">
            The story so far
          </h3>
          <ol className={styles.partEndRecap}>
            {recap.map((line, i) => (
              <li key={i}>{line}</li>
            ))}
          </ol>
        </section>
      ) : null}
      {people.length ? (
        <ul className={styles.partEndPeople} aria-label="People met">
          {people.map((p) => (
            <li key={p.name}>
              {p.entry ? (
                <button type="button" className={styles.partEndName} aria-haspopup="dialog" onClick={(e) => onWho(p.name, e.currentTarget)}>
                  {p.name}
                </button>
              ) : (
                p.name
              )}
            </li>
          ))}
        </ul>
      ) : null}
      {picture ? (
        <figure className={styles.partEndArt} aria-hidden="true">
          <Image src={picture} alt="" width={1536} height={1024} sizes="(max-width: 700px) 100vw, 38rem" unoptimized />
        </figure>
      ) : null}
      {!hideWait ? (
        <div className={styles.partEndWait} ref={blankRef} tabIndex={-1}>
          <span className={styles.partEndRule} aria-hidden="true" />
          <p className={styles.waiting}>{partEndWords(stage)}</p>
        </div>
      ) : null}
    </div>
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
        {notes.map((n, i) => (
          <li key={i}>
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

/** A document set as print, from a fixed template: the frame its lines stand in. Its tint and rule come from the page's data attributes. */
export function DocumentFrame({ form, template, label, children }: { form: (typeof DOCUMENT_FORMS)[number]; template: (typeof DOCUMENT_TEMPLATES)[number]; label?: string; children: ReactNode }) {
  return (
    <div className={styles.document} data-form={form} data-template={template} role="group" aria-label={label ?? FORM_LABEL[form]}>
      {children}
    </div>
  );
}

/** A document from typed parts, for whatever sets one that is not a section of a chapter. */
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
    <DocumentFrame form={form} template={template}>
      {head ? <p className={styles.documentHead}>{head}</p> : null}
      {address ? <p className={styles.documentAddress}>{address}</p> : null}
      {paragraphs.map((text, i) => (
        <p key={i} className={styles.documentBody}>
          {text}
        </p>
      ))}
      {signed ? <p className={styles.documentSigned}>{signed}</p> : null}
    </DocumentFrame>
  );
}

export type RunProps = {
  /** The paragraphs of one section the reader has been given, in order. */
  items: Paragraph[];
  section: SectionView;
  kit: { scene: Groups["breaks"]["scene"]; sections: Groups["breaks"]["sections"]; documents: Groups["documents"] };
  /** Whether the paragraph has just appeared. */
  fresh: (p: Paragraph) => boolean;
  /** A prose paragraph as the page sets it (with its plate, in the reader's name). */
  prose: (p: Paragraph) => ReactNode;
  /** The words of a paragraph, in the reader's name. */
  say: (text: string) => string;
  /** The paragraph that opens the chapter, whose first line and initial the kit may set. */
  opens?: string;
};

/**
 * One section of a chapter told in sections or forms, set as the page sets it: a heading naming the teller (an h3, one
 * level below the chapter's heading, so a reader can move from teller to teller), a scene break in the kit's mark, and
 * a letter, diary entry, statement, case notes or document in the kit's template for its form. Each paragraph has an
 * element with its id, for the page to bring into view. A section in prose is plain paragraphs, as every chapter once was.
 */
export function SectionRun({ items, section, kit, fresh, prose, say, opens }: RunProps) {
  const doc = documentFormOf(section.form);
  const own = (p: Paragraph) => ({ id: `beat-${p.id}`, "data-new": fresh(p) || undefined });
  const mark = (p: Paragraph) =>
    p.kind === "heading" && kit.sections === "scene" ? <SceneBreak kind={kit.scene} /> : null;

  if (!doc) {
    return (
      <>
        {items.map((p, j) => {
          const flush = j === 0 || items[j - 1].kind !== "prose";
          const wrap = (node: ReactNode) => <div key={p.id}>{node}</div>;
          switch (p.kind) {
            case "break":
              return wrap(
                <div className={styles.beat} {...own(p)}>
                  <SceneBreak kind={kit.scene} />
                </div>,
              );
            case "heading":
              return wrap(
                <div className={styles.beat} {...own(p)}>
                  {mark(p)}
                  <h3 className={styles.sectionHeading}>{say(p.text)}</h3>
                </div>,
              );
            case "date":
            case "salutation":
            case "signature":
              return wrap(
                <div className={styles.beat} {...own(p)}>
                  <p className={styles.sectionLine} data-kind={p.kind}>
                    {say(p.text)}
                  </p>
                </div>,
              );
            default:
              return (
                <div key={p.id} data-flush={flush || undefined} data-opens={p.id === opens || undefined}>
                  {prose(p)}
                </div>
              );
          }
        })}
      </>
    );
  }

  // A scene break that opens a document stands outside it, and the form's own marks stand inside. A document ends at its
  // signature: what follows, in the same section, is the narrator's again, in plain paragraphs.
  const lead = items.findIndex((p) => p.kind !== "break");
  const outside = lead < 0 ? items : items.slice(0, lead);
  const signed = items.findLastIndex((p) => p.kind === "signature");
  const inside = lead < 0 ? [] : items.slice(lead, signed >= lead ? signed + 1 : undefined);
  const after = signed >= lead && lead >= 0 ? items.slice(signed + 1) : [];
  return (
    <>
      {outside.map((p) => (
        <div key={p.id}>
          <div className={styles.beat} {...own(p)}>
            <SceneBreak kind={kit.scene} />
          </div>
        </div>
      ))}
      {inside.length ? (
        <div key={inside[0].id}>
          <DocumentFrame form={doc} template={kit.documents[doc]} label={SECTION_LABEL[section.form as Exclude<SectionForm, "prose">]}>
            {inside.map((p) => {
              const line = (name: string) => `${styles[name]} ${styles.line}`;
              switch (p.kind) {
                case "heading":
                  return (
                    <h3 key={p.id} className={line("documentTeller")} {...own(p)}>
                      {say(p.text)}
                    </h3>
                  );
                case "date":
                  return (
                    <p key={p.id} className={line("documentHead")} {...own(p)}>
                      {say(p.text)}
                    </p>
                  );
                case "salutation":
                  return (
                    <p key={p.id} className={line("documentAddress")} {...own(p)}>
                      {say(p.text)}
                    </p>
                  );
                case "signature":
                  return (
                    <p key={p.id} className={line("documentSigned")} {...own(p)}>
                      {say(p.text)}
                    </p>
                  );
                case "break":
                  return <div key={p.id} className={line("documentBreak")} role="separator" {...own(p)} />;
                default:
                  return (
                    <p key={p.id} className={line("documentBody")} {...own(p)}>
                      {say(p.text)}
                    </p>
                  );
              }
            })}
          </DocumentFrame>
        </div>
      ) : null}
      {after.map((p) => (
        <div key={p.id} data-flush={p === after[0] || undefined}>
          {prose(p)}
        </div>
      ))}
    </>
  );
}

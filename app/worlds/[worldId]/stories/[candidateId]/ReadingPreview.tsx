"use client";

// A candidate's reading experience as a reader sees it: the book's own page, dressed by the experience's kit, beside
// author-only controls. Nothing here is stored, sent or timed: the page, wait, picture and comfort are the author's
// choices for this preview alone, and the text is sample text except the opening the parent gives it.

import "@/lib/font-faces.css";
import { useEffect, useId, useRef, useState } from "react";
import { bandStyle } from "@/components/Cover";
import type { Genre } from "@/lib/catalogue";
import type { Kit } from "@/lib/kit";
import { groupsOf } from "@/lib/kit-style";
import { lookData, lookStyle } from "@/lib/look";
import { nightStyle, textStyle, type TextStep } from "@/lib/reading-kit";
import type { ReadingExperienceV1 } from "@/lib/reading-experience";
import { fill } from "@/lib/reading-text";
import { InterludeLeaf } from "@/app/t/[slug]/read/InterludeLeaf";
import { ChapterNumber, ChoiceMark, CloseMark, Headpiece, PartEnd } from "@/app/t/[slug]/read/KitParts";
import page from "@/app/t/[slug]/read/read.module.css";
import styles from "./reading-preview.module.css";
import {
  DEFAULT_CHOICE_ID,
  previewInterludeKey,
  previewMaterial,
  previewPictures,
  SAMPLE_LABEL,
  SAMPLE_READER,
  sampleChapter,
  sampleChoices,
  samplePartEnd,
  sampleParagraphs,
  shownExperience,
  SURFACES,
  waitFor,
  WAIT_CHOICES,
  type PreviewChoice,
  type Surface,
  type WaitChoice,
} from "./reading-preview-state";

const SURFACE_NAMES: Record<Surface, string> = {
  opening: "Opening",
  chapter: "Chapter",
  choice: "Choice",
  waiting: "Waiting",
  "part-end": "Part end",
  ending: "Ending",
};
const WAIT_NAMES: Record<WaitChoice, string> = { 0: "0 s", 5: "5 s", 20: "20 s", 45: "45 s", 75: "75 s", 120: "120 s", ready: "Ready" };

export type ReadingPreviewProps = {
  storyTitle: string;
  genre: Genre;
  /** The world's kit: what a book with no experience of its own wears. */
  worldKit: Kit;
  /** The experience to preview, or null for the world's own design. */
  experience: ReadingExperienceV1 | null;
  /** The candidate's reviewed opening paragraphs, already permitted to show. */
  openingText?: string[];
  /** The current draft is invalid: the preview keeps the last valid experience and says so. */
  stale?: boolean;
};

function Choose<T extends string | number>({ legend, options, value, onChange }: { legend: string; options: { value: T; label: string }[]; value: T; onChange: (value: T) => void }) {
  const name = useId();
  return (
    <fieldset className={styles.group}>
      <legend className={styles.legend}>{legend}</legend>
      <div className={styles.options}>
        {options.map((option) => (
          <label key={String(option.value)} className={styles.option}>
            <input type="radio" name={name} checked={value === option.value} onChange={() => onChange(option.value)} />
            <span>{option.label}</span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}

export function ReadingPreview({ storyTitle, genre, worldKit, experience, openingText = [], stale = false }: ReadingPreviewProps) {
  const [surface, setSurface] = useState<Surface>("opening");
  const [wait, setWait] = useState<WaitChoice>(0);
  const [told, setTold] = useState<string | null>(null);
  const [choiceId, setChoiceId] = useState(DEFAULT_CHOICE_ID);
  const [wide, setWide] = useState(true);
  const [night, setNight] = useState(false);
  const [larger, setLarger] = useState(false);
  const [reduced, setReduced] = useState(false);
  const [picture, setPicture] = useState(true);
  const [showBook, setShowBook] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const frameId = useId();
  const frame = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (showBook) frame.current?.scrollIntoView({ block: "start" });
  }, [showBook]);

  const shown = shownExperience(experience, worldKit, genre);
  const kit = shown.kit;
  const groups = groupsOf(kit);
  const chapter = sampleChapter();
  const partEnd = samplePartEnd();
  const textStep: TextStep = larger ? "large" : "standard";
  const material = previewMaterial(picture, groups.pictures.frequency, choiceId);
  const pictures = previewPictures(material);

  function showSurface(next: Surface) {
    setSurface(next);
    setNote(null);
  }

  function choose(choice: PreviewChoice) {
    setChoiceId(choice.id);
    setTold(choice.told);
    showSurface("waiting");
  }

  function reset() {
    setSurface("opening");
    setWait(0);
    setTold(null);
    setChoiceId(DEFAULT_CHOICE_ID);
    setWide(true);
    setNight(false);
    setLarger(false);
    setReduced(false);
    setPicture(true);
    setNote(null);
  }

  const sampleLabel = <p className={page.sampleLabel}>{SAMPLE_LABEL}</p>;

  const chapterPage = (choices: boolean) =>
    chapter ? (
      <section className={page.chapter} aria-labelledby="preview-chapter">
        <CloseMark kind={groups.breaks.close} />
        <div className={page.headingRow}>
          <h2 className={page.heading} id="preview-chapter">
            <ChapterNumber style={groups.openings.number} n={chapter.number} last={chapter.last} /> <span>{chapter.title}</span>
          </h2>
        </div>
        <div className={page.beats}>
          {sampleParagraphs(chapter).map((text, i) => (
            <p key={i} className={page.prose}>
              {text}
            </p>
          ))}
        </div>
        {choices ? (
          <fieldset className={page.choices}>
            <legend className={page.choicesLegend}>{fill("What does {first} do?", SAMPLE_READER)}</legend>
            <ol>
              {sampleChoices(chapter).map((choice, index) => (
                <li key={choice.id}>
                  <button type="button" className={page.choice} onClick={() => choose(choice)}>
                    <span className={page.marker} aria-hidden="true">
                      <ChoiceMark kind={groups.choices.mark} index={index} />
                    </span>
                    <span className={page.choiceText}>
                      <span className={page.choiceLabel}>{choice.label}</span>
                    </span>
                  </button>
                </li>
              ))}
            </ol>
          </fieldset>
        ) : null}
      </section>
    ) : null;

  const bookPage = () => {
    switch (surface) {
      case "opening":
        return (
          <section className={page.chapter} aria-labelledby="preview-opening">
            <div className={page.band} aria-hidden="true" />
            <Headpiece kind={groups.openings.headpiece} />
            <div className={page.headingRow}>
              <h2 className={page.heading} id="preview-opening">
                <ChapterNumber style={groups.openings.number} n={1} last={false} />
              </h2>
            </div>
            {openingText.length ? (
              <div className={page.beats}>
                {openingText.map((text, i) => (
                  <p key={i} className={page.prose}>
                    {fill(text, SAMPLE_READER)}
                  </p>
                ))}
              </div>
            ) : (
              <p className={page.waiting}>The opening is not written yet.</p>
            )}
          </section>
        );
      case "chapter":
        return (
          <>
            {sampleLabel}
            {told ? <p className={page.told}>{told}</p> : null}
            {chapterPage(false)}
          </>
        );
      case "choice":
        return (
          <>
            {sampleLabel}
            {chapterPage(true)}
          </>
        );
      case "waiting":
        return (
          <>
            {sampleLabel}
            {told ? <p className={page.told}>{told}</p> : null}
            <InterludeLeaf
              key={previewInterludeKey({
                wait,
                picture,
                interlude: shown.interlude,
                interior: shown.interior,
                frequency: groups.pictures.frequency,
                choiceId,
              })}
              wait={waitFor(wait)}
              mode={shown.interlude}
              effect={shown.effect}
              interior={shown.interior}
              material={material}
              pictures={pictures}
              reducedMotion={reduced}
              onOpenPerson={() => setNote("In the book, a name opens its entry in the journal.")}
              onRecap={() => setNote("In the book, this opens the story so far.")}
              onBooks={() => setNote("In the book, this opens Your books.")}
              onReturn={() => showSurface("chapter")}
            />
          </>
        );
      case "part-end":
        return (
          <>
            {sampleLabel}
            {told ? <p className={page.told}>{told}</p> : null}
            <PartEnd {...partEnd} onWho={() => {}} blankRef={() => {}} />
          </>
        );
      case "ending":
        return (
          <section className={page.bound} aria-labelledby="preview-ending">
            {sampleLabel}
            <div className={page.boundPage}>
              <h2 className={page.boundTitle} id="preview-ending">
                {storyTitle}
              </h2>
              <p className={page.boundOutcome}>An ending, in the words of the book.</p>
              <p className={page.boundLength}>Three chapters.</p>
            </div>
          </section>
        );
    }
  };

  return (
    <div className={styles.root}>
      <button type="button" className={styles.toggle} aria-expanded={showBook} aria-controls={frameId} onClick={() => setShowBook((open) => !open)}>
        {showBook ? "Hide the preview" : "Preview as a reader"}
      </button>
      {stale ? (
        <p className={styles.stale} role="status">
          This draft has a change that is not valid. The preview shows your last valid settings until it is fixed.
        </p>
      ) : null}

      <div className={styles.controls}>
        <Choose
          legend="Page"
          options={SURFACES.map((value) => ({ value, label: SURFACE_NAMES[value] }))}
          value={surface}
          onChange={showSurface}
        />
        {surface === "waiting" ? (
          <Choose legend="Wait" options={WAIT_CHOICES.map((value) => ({ value, label: WAIT_NAMES[value] }))} value={wait} onChange={setWait} />
        ) : null}
        <Choose
          legend="Width"
          options={[
            { value: "wide", label: "Wide" },
            { value: "narrow", label: "Narrow" },
          ]}
          value={wide ? "wide" : "narrow"}
          onChange={(value) => setWide(value === "wide")}
        />
        <Choose
          legend="Light"
          options={[
            { value: "day", label: "Day" },
            { value: "night", label: "Night" },
          ]}
          value={night ? "night" : "day"}
          onChange={(value) => setNight(value === "night")}
        />
        <Choose
          legend="Text"
          options={[
            { value: "standard", label: "Standard" },
            { value: "larger", label: "Larger" },
          ]}
          value={larger ? "larger" : "standard"}
          onChange={(value) => setLarger(value === "larger")}
        />
        <Choose
          legend="Picture"
          options={[
            { value: "shown", label: "Available" },
            { value: "missing", label: "Missing" },
          ]}
          value={picture ? "shown" : "missing"}
          onChange={(value) => setPicture(value === "shown")}
        />
        <label className={styles.check}>
          <input type="checkbox" checked={reduced} onChange={(event) => setReduced(event.currentTarget.checked)} />
          <span>Reduce motion</span>
        </label>
        <button type="button" className={styles.text} onClick={reset}>
          Reset preview
        </button>
      </div>

      <div
        id={frameId}
        ref={frame}
        className={styles.frame}
        data-width={wide ? "wide" : "narrow"}
        data-open={showBook ? "true" : "false"}
        role="region"
        aria-label="The reader’s page, as a preview"
        tabIndex={0}
      >
        <div
          className={`${page.page} ${styles.book}`}
          data-ready
          data-mode={night ? "night" : "day"}
          data-frame={kit.marks.plateFrame}
          style={{ ...lookStyle(kit), ...nightStyle(kit), ...textStyle(kit, textStep), ...bandStyle({ genre }) }}
          {...lookData(kit)}
        >
          <header className={page.running}>
            <span aria-hidden="true" />
            <p className={page.runningTitle}>{storyTitle}</p>
            <span aria-hidden="true" />
          </header>
          <div className={page.column}>{bookPage()}</div>
        </div>
        {note ? (
          <p className={styles.note} role="status">
            {note}
          </p>
        ) : null}
      </div>
    </div>
  );
}

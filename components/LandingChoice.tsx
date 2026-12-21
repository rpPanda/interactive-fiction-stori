"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import styles from "./Landing.module.css";

type Choice = { option: string; continuation: string };
type Props = { question: string; choices: readonly Choice[]; caption: string; action: { href: string; label: string } };

export function LandingChoice({ question, choices, caption, action }: Props) {
  const [selected, setSelected] = useState<number | null>(null);
  const firstChoice = useRef<HTMLButtonElement>(null);
  const continuation = useRef<HTMLDivElement>(null);
  const returnFocus = useRef(false);

  useEffect(() => {
    if (selected === null) {
      if (returnFocus.current) firstChoice.current?.focus();
    } else {
      continuation.current?.focus({ preventScroll: true });
    }
    returnFocus.current = false;
  }, [selected]);

  const selectedChoice = selected === null ? null : choices[selected];

  return (
    <section className={styles.choiceMoment} aria-labelledby="landing-choice-question">
      <h3 className={styles.question} id="landing-choice-question">
        {question}
      </h3>
      <ul className={styles.options} data-chosen={selected !== null}>
        {choices.map((choice, index) => {
          const isChosen = selected === index;
          const isFading = selected !== null && !isChosen;

          return (
            <li className={isChosen ? styles.optionChosen : isFading ? styles.optionFading : undefined} aria-hidden={isFading || undefined} key={choice.option}>
              {isChosen ? (
                <p className={styles.told}>{choice.option}</p>
              ) : (
                <button
                  className={styles.option}
                  disabled={selected !== null}
                  onClick={() => setSelected(index)}
                  ref={index === 0 ? firstChoice : undefined}
                  tabIndex={isFading ? -1 : undefined}
                  type="button"
                >
                  {choice.option}
                </button>
              )}
            </li>
          );
        })}
      </ul>
      {selectedChoice ? (
        <div className={styles.continuation} aria-live="polite" ref={continuation} tabIndex={-1}>
          <p>{selectedChoice.continuation}</p>
          <div className={styles.choiceActions}>
            <Link className="button" href={action.href}>
              {action.label}
            </Link>
            <button
              className="textlink"
              onClick={() => {
                returnFocus.current = true;
                setSelected(null);
              }}
              type="button"
            >
              Try another choice
            </button>
          </div>
        </div>
      ) : null}
      <p className={styles.pagesCaption}>{caption}</p>
    </section>
  );
}

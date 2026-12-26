"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import type { FirstChoice } from "@/src/story/prepared";
import styles from "./Landing.module.css";

/**
 * A story's first real choices, to press before a word of it is read: what a visitor learns ifstori by doing. The choice made here goes
 * with them into chapter one, and waits settled at its end.
 */
export function FirstMove({ chapter, choices }: { chapter: string; choices: FirstChoice[] }) {
  const [made, setMade] = useState<FirstChoice | null>(null);
  const first = useRef<HTMLButtonElement>(null);
  const told = useRef<HTMLParagraphElement>(null);
  const again = useRef(false);

  useEffect(() => {
    if (made) told.current?.focus({ preventScroll: true });
    else if (again.current) first.current?.focus();
    again.current = false;
  }, [made]);

  if (!made)
    return (
      <fieldset className={styles.moves}>
        <legend className="visually-hidden">What happens next?</legend>
        {choices.map((choice, i) => (
          <button type="button" key={choice.id} ref={i === 0 ? first : undefined} onClick={() => setMade(choice)}>
            {choice.label}
          </button>
        ))}
      </fieldset>
    );
  return (
    <div className={styles.made}>
      <div>
        <p className={styles.told} ref={told} tabIndex={-1}>
          {made.told}
        </p>
        <p>Chapter two is written from that. First, read how it came to this.</p>
      </div>
      <div className={styles.actions}>
        <Link className="button" href={`${chapter}?choice=${encodeURIComponent(made.id)}`}>
          Read chapter one
        </Link>
        <button
          type="button"
          className="textlink"
          onClick={() => {
            again.current = true;
            setMade(null);
          }}
        >
          Choose again
        </button>
      </div>
    </div>
  );
}

"use client";

import { useEffect, useRef, useState } from "react";
import type { FirstChoice as Choice } from "@/src/story/prepared";
import styles from "./first.module.css";
import { OpenIntentLink } from "./OpenIntentLink";

/**
 * The choice at the end of the free first chapter, made before there is an account. It settles into the page as it does in a book,
 * and goes with the reader's click on the account link (`brought` is one already made on the front page); the book makes it when it opens (OpenBook).
 */
export function FirstChoice({ slug, choices, brought = null, signUp, signIn }: { slug: string; choices: Choice[]; brought?: Choice | null; signUp: string | null; signIn: string }) {
  const [made, setMade] = useState<Choice | null>(brought);
  const first = useRef<HTMLButtonElement>(null);
  const told = useRef<HTMLParagraphElement>(null);
  const again = useRef(false);
  const pressed = useRef(false);

  useEffect(() => {
    if (made && pressed.current) told.current?.focus({ preventScroll: true });
    else if (!made && again.current) first.current?.focus();
    again.current = false;
  }, [made]);

  if (!made) {
    return (
      <>
        <fieldset className={styles.choices}>
          <legend>What happens next?</legend>
          {choices.map((choice, i) => (
            <button type="button" key={choice.id} ref={i === 0 ? first : undefined} onClick={() => {
                pressed.current = true;
                setMade(choice);
              }}>
              {choice.label}
            </button>
          ))}
        </fieldset>
        <OpenIntentLink slug={slug} href={signIn} className="textlink">
          Sign in to go on
        </OpenIntentLink>
      </>
    );
  }
  return (
    <>
      <p className={styles.told} ref={told} tabIndex={-1}>
        {made.told}
      </p>
      <div className={styles.kept}>
        <p>
          <strong>Your choice is kept.</strong> The next chapter is written from it, for you, so it needs an account.
        </p>
        <div className={styles.actions}>
          {signUp ? (
            <OpenIntentLink slug={slug} href={signUp} className="button" choice={made.id}>
              Sign up to read on
            </OpenIntentLink>
          ) : null}
          <OpenIntentLink slug={slug} href={signIn} className={signUp ? "textlink" : "button"} choice={made.id}>
            Sign in to read on
          </OpenIntentLink>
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
    </>
  );
}

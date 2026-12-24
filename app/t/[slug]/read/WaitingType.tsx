"use client";

import { useState } from "react";
import styles from "./waiting-type.module.css";

const SETS = ["A", "R", "T", "S", "E", "N", "O", "L"];

/** A small typesetter's fidget for the quiet space before the next passage. */
export function WaitingType({
  ready,
  waiting = true,
  kind = "chapter",
  onContinue,
}: {
  ready: boolean;
  waiting?: boolean;
  kind?: "chapter" | "planning";
  onContinue?: () => void;
}) {
  const [turns, setTurns] = useState([0, 2, 4, 6]);
  const [dismissed, setDismissed] = useState(false);

  if (dismissed || !waiting) return null;

  return (
    <div className={styles.typeArea}>
      <p className={styles.caption}>
        {kind === "planning"
          ? "A little room while your story takes shape."
          : ready
            ? "The next words are ready."
            : "A little room while the next words are set."}
      </p>
      <div className={styles.typeLine} role="group" aria-label="Letters in the composing line">
        {turns.map((turn, index) => (
          <button
            key={index}
            type="button"
            className={styles.type}
            aria-label={`Turn letter ${SETS[turn]}`}
            onClick={() =>
              setTurns((current) => current.map((value, position) => (position === index ? (value + 1) % SETS.length : value)))
            }
          >
            <span key={turn} className={styles.letter} aria-hidden="true">{SETS[turn]}</span>
          </button>
        ))}
      </div>
      {ready && onContinue ? (
        <button
          type="button"
          className={styles.return}
          onClick={() => {
            setDismissed(true);
            onContinue();
          }}
        >
          Return to the chapter
        </button>
      ) : (
        <p className={styles.hint}>Tap a letter to turn the type.</p>
      )}
    </div>
  );
}

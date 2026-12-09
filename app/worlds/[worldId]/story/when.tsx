"use client";

import { createContext, useContext, type ReactNode } from "react";
import s from "../../viewer.module.css";

export type Choice = { id: string; label: string };

// Every memory's "when" menu offers the same list of events, so the page sends it once.
const Choices = createContext<Choice[]>([]);

export function EventChoices({ choices, children }: { choices: Choice[]; children: ReactNode }) {
  return <Choices.Provider value={choices}>{children}</Choices.Provider>;
}

/** Where an event told after the fact happens: after another event, before the book begins, or not placed yet. */
export function WhenField({ eventId, value, unplaced }: { eventId: string; value: string; unplaced: boolean }) {
  const choices = useContext(Choices);
  return (
    <label className={s.field}>
      <span>When does this happen?</span>
      <select name="when" defaultValue={value} className={s.input}>
        {unplaced ? <option value="unplaced">Not placed yet</option> : null}
        <option value="">Before the book begins</option>
        {choices
          .filter((c) => c.id !== eventId)
          .map((c) => (
            <option key={c.id} value={c.id}>
              After: {c.label}
            </option>
          ))}
      </select>
    </label>
  );
}

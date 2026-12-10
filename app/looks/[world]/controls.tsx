"use client";
// The editor's small controls, set as printed blanks: no boxes, a ruled line to write on, the chosen option inked in.

import type { ReactNode } from "react";
import styles from "./looks.module.css";

export function Section({ id, title, aside, children }: { id?: string; title: string; aside?: ReactNode; children: ReactNode }) {
  return (
    <section className={styles.section} id={id} aria-labelledby={id ? `${id}-h` : undefined}>
      <div className={styles.sectionHead}>
        <h2 className={styles.sectionHeading} id={id ? `${id}-h` : undefined}>
          {title}
        </h2>
        {aside}
      </div>
      {children}
    </section>
  );
}

export function Select({ label, value, groups, onChange }: { label: string; value: string; groups: [string, string[]][]; onChange: (v: string) => void }) {
  return (
    <label className={styles.field}>
      <span className={styles.label}>{label}</span>
      <select className={styles.blank} value={value} style={{ fontFamily: `"${value}", serif` }} onChange={(e) => onChange(e.target.value)}>
        {groups.map(([category, families]) => (
          <optgroup key={category} label={category}>
            {families.map((f) => (
              <option key={f} value={f}>
                {f}
              </option>
            ))}
          </optgroup>
        ))}
      </select>
    </label>
  );
}

export function Slider({
  label,
  value,
  min,
  max,
  step,
  format,
  onChange,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  format: (v: number) => string;
  onChange: (v: number) => void;
}) {
  return (
    <label className={styles.field}>
      <span className={styles.sliderHead}>
        <span className={styles.label}>{label}</span>
        <span className={styles.value}>{format(value)}</span>
      </span>
      <input type="range" className={styles.range} min={min} max={max} step={step} value={value} onChange={(e) => onChange(Number(e.target.value))} />
    </label>
  );
}

/** A closed list shown as inked options: one chosen (radios), or any number (checkboxes). */
export function Options({
  legend,
  name,
  options,
  chosen,
  multiple,
  onChange,
  hideLegend,
}: {
  legend: string;
  name: string;
  options: { value: string; label: string }[];
  chosen: string[];
  multiple?: boolean;
  onChange: (value: string, on: boolean) => void;
  hideLegend?: boolean;
}) {
  return (
    <fieldset className={styles.choiceGroup}>
      <legend className={hideLegend ? "visually-hidden" : styles.label}>{legend}</legend>
      <div className={styles.choiceRow}>
        {options.map((o) => (
          <label key={o.value} className={styles.option}>
            <input
              type={multiple ? "checkbox" : "radio"}
              name={name}
              checked={chosen.includes(o.value)}
              onChange={(e) => onChange(o.value, e.target.checked)}
              className={styles.radio}
            />
            {o.label}
          </label>
        ))}
      </div>
    </fieldset>
  );
}

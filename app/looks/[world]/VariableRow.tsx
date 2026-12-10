"use client";
// One variable of the kit: its value, its lock, and a line saying what it does. The control follows the variable's kind
// (read from the vocabulary, never written here): a closed list is inked options, a range a slider, a word a short blank.

import type { Kit, Lock, Variable } from "@/lib/kit";
import { lockOf } from "@/lib/kit";
import { WORD_SUGGESTIONS } from "@/lib/kit-vocab";
import { getAt } from "@/src/looks/kit-edit";
import { openWords, VARIABLE_INFO, valueLabel } from "@/src/looks/variables";
import { Options } from "./controls";
import styles from "./looks.module.css";

/** How finely a slider moves: the variable's own grain, so a value is never one the page cannot show. */
const STEP: Record<string, number> = { "heading.tracking": 0.005, "body.size": 0.0625, "body.leading": 0.02, "body.measure": 0.5, "paper.vignette": 0.05, "paper.margin": 0.05 };

const format = (path: string, v: number) => {
  if (path === "body.size") return `${Math.round(v * 16)} px`;
  if (path === "body.measure") return `${v} em`;
  if (path === "heading.tracking") return `${v.toFixed(3)} em`;
  return Number.isInteger(v) ? String(v) : v.toFixed(2);
};

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/** A lock opened for the first time: as wide as the variable itself, so the author narrows it rather than builds it. */
function openLock(variable: Variable, current: unknown): Lock {
  if (variable.kind === "choice") return { open: [...variable.values] };
  if (variable.kind === "range") return { open: [variable.min, variable.max] };
  const key = variable.path.split(".")[1] as keyof typeof WORD_SUGGESTIONS;
  return { open: [...new Set([String(current), ...(WORD_SUGGESTIONS[key] ?? [])])].slice(0, 12) };
}

export function VariableRow({
  variable,
  kit,
  drafts,
  onValue,
  onLock,
}: {
  variable: Variable;
  kit: Kit;
  /** The drafted kits, lettered A, B, C: each one's value of this variable can be taken without taking the rest. */
  drafts: { letter: string; kit: Kit }[];
  onValue: (path: string, value: unknown) => void;
  onLock: (path: string, lock: Lock) => void;
}) {
  const { path } = variable;
  const info = VARIABLE_INFO[path];
  const value = getAt(kit, path);
  const lock = lockOf(kit, path);
  const open = lock === "fixed" ? null : lock.open;
  const shown = typeof value === "number" || typeof value === "string" ? (variable.kind === "range" ? format(path, value as number) : valueLabel(path, value)) : "";
  const others = drafts.filter((d) => !same(getAt(d.kit, path), value));

  return (
    <div className={styles.variable} id={`v-${path}`}>
      <div className={styles.sliderHead}>
        <span className={styles.label} id={`l-${path}`}>
          {info.label}
        </span>
        {variable.kind === "choice" ? null : <span className={styles.value}>{shown}</span>}
      </div>
      <p className={styles.detail}>{info.effect}</p>

      {variable.kind === "choice" ? (
        <Options
          legend={info.label}
          hideLegend
          name={`v-${path}`}
          options={variable.values.map((v) => ({ value: v, label: valueLabel(path, v) }))}
          chosen={[String(value)]}
          onChange={(v) => onValue(path, v)}
        />
      ) : variable.kind === "range" ? (
        <input
          type="range"
          className={styles.range}
          aria-labelledby={`l-${path}`}
          min={variable.min}
          max={variable.max}
          step={variable.int ? 1 : (STEP[path] ?? 0.01)}
          value={Number(value)}
          onChange={(e) => onValue(path, Number(e.target.value))}
        />
      ) : (
        <>
          <input
            className={styles.blank}
            aria-labelledby={`l-${path}`}
            maxLength={variable.max}
            value={String(value ?? "")}
            list={`s-${path}`}
            onChange={(e) => onValue(path, e.target.value)}
          />
          <datalist id={`s-${path}`}>
            {(WORD_SUGGESTIONS[path.split(".")[1] as keyof typeof WORD_SUGGESTIONS] ?? []).map((w) => (
              <option key={w} value={w} />
            ))}
          </datalist>
        </>
      )}

      {others.length ? (
        <div className={styles.chips} role="group" aria-label={`${info.label} in the drafts`}>
          {others.map((d) => {
            const v = getAt(d.kit, path);
            const word = typeof v === "number" ? format(path, v) : valueLabel(path, String(v));
            return (
              <button key={d.letter} type="button" className={styles.chip} onClick={() => onValue(path, v)} title={`Take ${info.label.toLowerCase()} from draft ${d.letter}`}>
                {d.letter}: {word}
              </button>
            );
          })}
        </div>
      ) : null}

      <details className={styles.lock}>
        <summary>{open ? `Open to the director: ${openWords(path, open)}` : "Fixed: the director cannot move it"}</summary>
        <Options
          legend={`${info.label}: who may change it`}
          hideLegend
          name={`k-${path}`}
          options={[
            { value: "fixed", label: "Fixed" },
            { value: "open", label: "Open to the director" },
          ]}
          chosen={[open ? "open" : "fixed"]}
          onChange={(v) => onLock(path, v === "fixed" ? "fixed" : openLock(variable, value))}
        />
        {open && variable.kind === "choice" ? (
          <Options
            multiple
            legend={`${info.label}: the values the director may use`}
            name={`o-${path}`}
            options={variable.values.map((v) => ({ value: v, label: valueLabel(path, v) }))}
            chosen={open.map(String)}
            onChange={(v, on) => onLock(path, { open: on ? [...open.map(String), v] : open.map(String).filter((x) => x !== v) })}
          />
        ) : null}
        {open && variable.kind === "range" ? (
          <div className={styles.rangeLock}>
            {(["Least", "Most"] as const).map((end, i) => (
              <label key={end} className={styles.field}>
                <span className={styles.label}>{end}</span>
                <input
                  type="number"
                  className={styles.blank}
                  min={variable.min}
                  max={variable.max}
                  step={variable.int ? 1 : (STEP[path] ?? 0.01)}
                  value={Number(open[i])}
                  onChange={(e) => onLock(path, { open: (i === 0 ? [Number(e.target.value), Number(open[1])] : [Number(open[0]), Number(e.target.value)]) as [number, number] })}
                />
              </label>
            ))}
          </div>
        ) : null}
        {open && variable.kind === "words" ? (
          <label className={styles.field}>
            <span className={styles.label}>The words the director may use, one to a line</span>
            <textarea
              className={styles.area}
              rows={Math.min(5, open.length + 1)}
              defaultValue={open.join("\n")}
              onChange={(e) => onLock(path, { open: e.target.value.split("\n").map((l) => l.trim()).filter(Boolean) })}
            />
          </label>
        ) : null}
        {open ? <p className={styles.note}>The director may use {openWords(path, open)} for a story, and nothing outside it.</p> : null}
      </details>
    </div>
  );
}

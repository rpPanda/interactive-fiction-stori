import type { CSSProperties } from "react";
import styles from "./Options.module.css";

export type Option = { value: string; label: string; detail?: string; swatch?: string };

/** A set of radio choices drawn as printed options; the chosen one is inked in. */
export function Options({
  name,
  legend,
  hint,
  options,
  defaultValue,
  columns,
}: {
  name: string;
  legend: string;
  hint?: string;
  options: Option[];
  defaultValue: string;
  columns?: number;
}) {
  return (
    <fieldset className={styles.group}>
      <legend className={styles.legend}>{legend}</legend>
      {hint ? <p className={styles.hint}>{hint}</p> : null}
      <div
        className={styles.options}
        style={columns ? ({ "--columns": columns } as CSSProperties) : undefined}
      >
        {options.map((o) => (
          <label key={o.value} className={styles.option}>
            <input
              className={styles.radio}
              type="radio"
              name={name}
              value={o.value}
              defaultChecked={o.value === defaultValue}
            />
            {o.swatch ? (
              <span className={styles.swatch} style={{ background: o.swatch }} aria-hidden />
            ) : null}
            <span className={styles.text}>
              <span className={styles.label}>{o.label}</span>
              {o.detail ? <span className={styles.detail}>{o.detail}</span> : null}
            </span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}

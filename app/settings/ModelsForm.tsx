"use client";

import { useActionState, useRef } from "react";
import { saveCap, saveModels } from "./actions";
import { Message } from "./KeyForms";
import styles from "./settings.module.css";

export interface PresetView {
  id: string;
  label: string;
  blurb: string;
  /** Plain-words role names with the model each runs on. */
  roles: { role: string; model: string }[];
  /** "about $0.06 a chapter", or null when a model has no price. */
  chapter: string | null;
  planning: string | null;
}

export interface RoleView {
  id: "strong" | "prose" | "small";
  label: string;
  hint: string;
  value: string;
}

export interface ModelOption {
  id: string;
  label: string;
  unavailable: boolean;
}

export function ModelsForm({
  presets,
  roles,
  options,
  preset,
  anyUnavailable,
}: {
  presets: PresetView[];
  roles: RoleView[];
  options: ModelOption[];
  preset: string;
  anyUnavailable: boolean;
}) {
  const [status, action, pending] = useActionState(saveModels, null);
  const custom = useRef<HTMLInputElement>(null);
  const isCustom = preset === "custom";
  return (
    <form action={action} className={styles.form}>
      <fieldset className={styles.group}>
        <legend className="visually-hidden">Models</legend>
        <div className={styles.presets}>
          {presets.map((p) => (
            <label key={p.id} className={styles.preset}>
              <input className={styles.radio} type="radio" name="preset" value={p.id} defaultChecked={p.id === preset} />
              <span className={styles.presetName}>{p.label}</span>
              <span className={styles.presetBlurb}>{p.blurb}</span>
              <span className={styles.presetRoles}>
                {p.roles.map((r) => (
                  <span key={r.role}>
                    <b>{r.role}</b> {r.model}
                  </span>
                ))}
              </span>
              {p.chapter ? <span className={styles.presetCost}>{p.chapter}</span> : null}
              {p.planning ? <span className={styles.presetPlanning}>{p.planning}</span> : null}
            </label>
          ))}
        </div>
      </fieldset>

      <details className={styles.advanced} open={isCustom || undefined}>
        <summary className="textlink">Advanced: choose each model</summary>
        <label className={styles.customOption}>
          <input ref={custom} className={styles.check} type="radio" name="preset" value="custom" defaultChecked={isCustom} />
          <span>Use my own choices below</span>
        </label>
        <div className={styles.roles}>
          {roles.map((role) => (
            <div className={styles.field} key={role.id}>
              <label htmlFor={`model-${role.id}`}>
                {role.label} <span>{role.hint}</span>
              </label>
              <select
                id={`model-${role.id}`}
                name={role.id}
                className={styles.select}
                defaultValue={role.value}
                onChange={() => {
                  if (custom.current) custom.current.checked = true;
                }}
              >
                {options.map((o) => (
                  <option key={o.id} value={o.id} disabled={o.unavailable}>
                    {o.label}
                    {o.unavailable ? " (not on your account)" : ""}
                  </option>
                ))}
              </select>
            </div>
          ))}
        </div>
        {anyUnavailable ? <p className={styles.note}>Greyed-out models are ones your provider’s own list says this key cannot use.</p> : null}
        <p className={styles.note}>Prices differ a great deal between models; the three choices above show what each costs a chapter.</p>
      </details>

      <div className={styles.actions}>
        <button type="submit" className="button" disabled={pending}>
          Save models
        </button>
      </div>
      <Message status={status} />
    </form>
  );
}

export function CapForm({ capUsd }: { capUsd: number | null }) {
  const [status, action, pending] = useActionState(saveCap, null);
  return (
    <form action={action} className={styles.form}>
      <div className={styles.field}>
        <label htmlFor="cap">Monthly limit, in dollars (optional)</label>
        <input
          id="cap"
          name="cap"
          type="text"
          inputMode="decimal"
          className={styles.input}
          defaultValue={capUsd === null ? "" : capUsd.toFixed(2)}
          placeholder="No limit"
          autoComplete="off"
          maxLength={32}
        />
      </div>
      <p className={styles.note}>From $0.50 to $1,000. Leave it empty for no limit. Writing on your key stops before it would pass the limit in a month.</p>
      <div className={styles.actions}>
        <button type="submit" className="button" disabled={pending}>
          Save limit
        </button>
      </div>
      <Message status={status} />
    </form>
  );
}

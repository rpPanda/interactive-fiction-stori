import { AXIS_LABEL, STANDING_LABEL } from "@/src/world/describe";
import { AXES, STANDINGS, type Standing } from "@/src/world/operations";
import s from "./viewer.module.css";

type Person = { id: string; name: string };

/** The fields of an interaction form: direction, a standing per axis, the moment, and words from the book. */
export function InteractionFields({
  a,
  b,
  value,
  parts,
}: {
  a: Person;
  b: Person;
  value?: { fromId: string; standings: Standing[]; summary: string; certainty: string };
  /** Parts to choose from when adding; a revision keeps its part. */
  parts?: { address: string; label: string }[];
}) {
  const word = (axis: string) => value?.standings.find((x) => x.axis === axis)?.word ?? "";
  return (
    <>
      <label className={s.field}>
        <span>Who regards whom</span>
        <select name="direction" defaultValue={value?.fromId === b.id ? `${b.id}:${a.id}` : `${a.id}:${b.id}`} className={s.input}>
          <option value={`${a.id}:${b.id}`}>
            {a.name} → {b.name}
          </option>
          <option value={`${b.id}:${a.id}`}>
            {b.name} → {a.name}
          </option>
        </select>
      </label>
      {parts ? (
        <label className={s.field}>
          <span>Where in the book</span>
          <select name="at" required className={s.input} defaultValue="">
            <option value="" disabled>
              Choose a part
            </option>
            {parts.map((p) => (
              <option key={p.address} value={p.address}>
                {p.label}
              </option>
            ))}
          </select>
        </label>
      ) : null}
      <div className={s.axisFields}>
        {AXES.map((axis) => (
          <label key={axis} className={s.field}>
            <span>{AXIS_LABEL[axis]}</span>
            <select name={axis} defaultValue={word(axis)} className={s.input}>
              <option value="">Not shown</option>
              {STANDINGS[axis].map((w) => (
                <option key={w} value={w}>
                  {STANDING_LABEL[w]}
                </option>
              ))}
            </select>
          </label>
        ))}
      </div>
      <label className={s.field}>
        <span>The moment, one line</span>
        <input name="summary" defaultValue={value?.summary} required maxLength={200} className={s.input} autoComplete="off" />
      </label>
      <label className={s.field}>
        <span>How the book shows it</span>
        <select name="certainty" defaultValue={value?.certainty ?? "stated"} className={s.input}>
          <option value="stated">Says it outright</option>
          <option value="implied">Implies it</option>
        </select>
      </label>
      <label className={s.field}>
        <span>{value ? "New words from the book that show it (leave empty to keep the passage)" : "Words from the book that show it"}</span>
        <input name="quote" maxLength={300} className={s.input} autoComplete="off" />
      </label>
    </>
  );
}

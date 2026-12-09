import Link from "next/link";
import { loadFacts, loadKnowledge, type FactRow } from "@/src/viewer/facts";
import { passageLabel } from "@/src/viewer/map";
import { passageHref, viewerDb } from "@/src/viewer/queries";
import { currentState } from "@/src/world/edits";
import { recordToken } from "@/src/world/reducer";
import { ActionForm, Editable } from "./edit-form";
import s from "./viewer.module.css";

/**
 * What the world holds about one entity: facts in book order, with when they start and stop, claims kept apart, and for a
 * character what they learn, reveal or conceal. Rows, forms and their tokens come from one snapshot.
 */
export async function EntityFacts({ worldId, entityId, name, unit, editing }: { worldId: string; entityId: string; name: string; unit: string; editing: boolean }) {
  const read = await viewerDb()
    .transaction()
    .setIsolationLevel("repeatable read")
    .execute(async (trx) => {
      const [{ columns, facts }, { items }, state] = await Promise.all([loadFacts(trx, worldId, entityId), loadKnowledge(trx, worldId, entityId), editing ? currentState(trx, worldId) : null]);
      return { columns, facts, items, state };
    });
  const { columns, facts, items, state } = read;
  if (!facts.length && !items.length) return null;
  const narrated = facts.filter((f) => !f.says);
  const claims = facts.filter((f) => f.says);
  const span = (f: FactRow) =>
    f.until === null ? `from ${columns[f.from].label}` : f.until === f.from ? `within ${columns[f.from].label}` : `${columns[f.from].label} to ${columns[f.until].label}`;
  const back = `/worlds/${worldId}/entities/${entityId}`;
  const other = (f: FactRow) => (f.subjectId === entityId ? { id: f.objectId, name: f.object, line: `${f.label} ` } : { id: f.subjectId, name: f.subject, line: "" });

  const row = (f: FactRow) => {
    const o = other(f);
    const token = state ? recordToken(state, "fact", f.id) : "";
    return (
      <li key={f.id} className={s.line}>
        <p className={s.lineText}>
          {f.subjectId === entityId ? (
            <>
              {name} {f.label}{" "}
              <Link href={`/worlds/${worldId}/entities/${o.id}`} className={s.link}>
                {o.name}
              </Link>
            </>
          ) : (
            <>
              <Link href={`/worlds/${worldId}/entities/${o.id}`} className={s.link}>
                {o.name}
              </Link>{" "}
              {f.label} {name}
            </>
          )}
          <span className={s.meta}>
            {" \u00b7 "}
            {[span(f), f.certainty === "implied" ? "implied" : "", f.says ? `${f.says.name} says so` : "", f.status === "disputed" ? `disputed: ${f.note}` : f.note]
              .filter(Boolean)
              .join(" \u00b7 ")}
          </span>
        </p>
        {f.passages[0] ? (
          <ol className={s.samples}>
            <li>
              <blockquote>&ldquo;{f.quote}&rdquo;</blockquote>
              <Link href={passageHref(f.passages[0])} className={s.link}>
                {passageLabel(f.passages[0], unit, false)}
              </Link>
            </li>
          </ol>
        ) : null}
        {editing ? (
          <div className={s.actions}>
            <Editable
              fields={{ worldId, factId: f.id, token, back }}
              intent="fact.end"
              label="When it stops…"
              view={null}
            >
              <label className={s.field}>
                <span>Stops holding in</span>
                <select name="until" defaultValue={f.until === null ? "" : columns[f.until].address} className={s.input}>
                  <option value="">It still holds at the end</option>
                  {columns.slice(f.from).map((c) => (
                    <option key={c.id} value={c.address}>
                      {c.label}
                    </option>
                  ))}
                </select>
              </label>
            </Editable>
            {f.says ? (
              <ActionForm fields={{ worldId, factId: f.id, token, back }}>
                <button type="submit" name="intent" value="fact.confirm" className={s.textButton}>
                  Take as true
                </button>
              </ActionForm>
            ) : null}
            {f.status === "disputed" ? (
              <ActionForm fields={{ worldId, factId: f.id, token, back }}>
                <button type="submit" name="intent" value="fact.dispute" className={s.textButton}>
                  No longer disputed
                </button>
              </ActionForm>
            ) : (
              <Editable fields={{ worldId, factId: f.id, token, back }} intent="fact.dispute" label="Dispute…" save="Dispute" view={null}>
                <label className={s.field}>
                  <span>Why it is disputed</span>
                  <input name="note" required maxLength={200} className={s.input} autoComplete="off" />
                </label>
              </Editable>
            )}
            <ActionForm fields={{ worldId, factId: f.id, token, back }}>
              <button type="submit" name="intent" value="fact.remove" className={s.textButton}>
                Remove
              </button>
            </ActionForm>
          </div>
        ) : null}
      </li>
    );
  };

  return (
    <>
      {narrated.length ? (
        <section className={s.section} aria-labelledby="facts">
          <h2 id="facts" className={s.heading}>
            Facts
          </h2>
          <p className={s.meta}>What the narration establishes, in book order, with the {unit}s where each holds.</p>
          <ol className={s.lines}>{narrated.map(row)}</ol>
        </section>
      ) : null}
      {claims.length ? (
        <section className={s.section} aria-labelledby="claims">
          <h2 id="claims" className={s.heading}>
            Claims
          </h2>
          <p className={s.meta}>What characters say about {name}. Never taken as true: a claim may be a lie or a mistake.</p>
          <ol className={s.lines}>{claims.map(row)}</ol>
        </section>
      ) : null}
      {items.length ? (
        <section className={s.section} aria-labelledby="knows">
          <h2 id="knows" className={s.heading}>
            What is learned, revealed or kept hidden
          </h2>
          <ol className={s.lines}>
            {items.map((k) => (
              <li key={k.id} className={s.line}>
                <p className={s.lineText}>
                  {k.who} {k.act}
                  {k.other ? ` ${k.act === "reveals" ? "to" : "from"} ${k.other.name}` : ""}: {k.what}
                  <span className={s.meta}> \u00b7 {columns[k.column].label}</span>
                </p>
                {k.passages[0] ? (
                  <ol className={s.samples}>
                    <li>
                      <blockquote>&ldquo;{k.quote}&rdquo;</blockquote>
                      <Link href={passageHref(k.passages[0])} className={s.link}>
                        {passageLabel(k.passages[0], unit, false)}
                      </Link>
                    </li>
                  </ol>
                ) : null}
                {editing && state ? (
                  <ActionForm fields={{ worldId, knowledgeId: k.id, token: recordToken(state, "knowledge", k.id), back }}>
                    <button type="submit" name="intent" value="knowledge.remove" className={s.textButton}>
                      Remove
                    </button>
                  </ActionForm>
                ) : null}
              </li>
            ))}
          </ol>
        </section>
      ) : null}
    </>
  );
}

import Link from "next/link";
import { passageLabel } from "@/src/viewer/map";
import { passageHref, viewerDb } from "@/src/viewer/queries";
import { SHEET_LABEL } from "@/src/world/describe";
import { SHEET_FIELDS, type SheetSnapshot } from "@/src/world/operations";
import { snapshotToken } from "@/src/world/reducer";
import { Editable } from "./edit-form";
import s from "./viewer.module.css";
import { cut } from "./wording";

/** An entity's sheet, field by field, each with the passages it rests on and edited in place. */
export async function EntitySheet({ worldId, entityId, kind, unit, editing }: { worldId: string; entityId: string; kind: string; unit: string; editing: boolean }) {
  const db = viewerDb();
  const row = await db.selectFrom("world_derived").select("sheets").where("world_id", "=", worldId).executeTakeFirst();
  const sheet = Object.fromEntries(
    Object.entries(((row?.sheets ?? {}) as unknown as Record<string, SheetSnapshot>)[entityId] ?? {}).filter(([field]) => field !== "samples"),
  );
  const fields = ((SHEET_FIELDS[kind as keyof typeof SHEET_FIELDS] ?? []) as readonly string[]).filter((field) => field !== "samples");
  if (!Object.keys(sheet).length && !editing) return null;
  const addresses = [...new Set(Object.values(sheet).flatMap((l) => l.passages))];
  const texts = new Map(addresses.length ? (await db.selectFrom("block").select(["address", "text"]).where("address", "in", addresses).execute()).map((b) => [b.address!, b.text]) : []);
  return (
    <section className={s.section} aria-labelledby="sheet">
      <h2 id="sheet" className={s.heading}>
        Sheet
      </h2>
      {!Object.keys(sheet).length ? <p className={s.meta}>Not written yet. The derive stage writes sheets for the entities named most.</p> : null}
      <ol className={s.lines}>
        {fields
          .filter((f) => sheet[f] || editing)
          .map((f) => {
            const line = sheet[f];
            const view = (
              <>
                <h3 className={s.lineLabel}>{SHEET_LABEL[f] ?? f}</h3>
                {line ? <p className={`${s.lineText} ${s.preLine}`}>{line.text}</p> : <p className={s.meta}>Not written yet.</p>}
              </>
            );
            return (
              <li key={f} className={s.line}>
                {editing ? (
                  <Editable fields={{ worldId, entityId, field: f, token: snapshotToken(line ?? null) }} intent="sheet.set" view={view}>
                    <h3 className={s.lineLabel}>{SHEET_LABEL[f] ?? f}</h3>
                    <label className={s.field}>
                      <span>Text (empty clears it)</span>
                      <textarea name="text" defaultValue={line?.text ?? ""} maxLength={800} rows={4} className={s.input} />
                    </label>
                  </Editable>
                ) : (
                  view
                )}
                {line?.passages.length ? (
                  <ol className={s.samples}>
                    {line.passages.map((a) => (
                      <li key={a}>
                        <blockquote>{cut(texts.get(a) ?? "", 320)}</blockquote>
                        <Link href={passageHref(a)} className={s.link}>
                          {passageLabel(a, unit, false)}
                        </Link>
                      </li>
                    ))}
                  </ol>
                ) : null}
              </li>
            );
          })}
      </ol>
    </section>
  );
}

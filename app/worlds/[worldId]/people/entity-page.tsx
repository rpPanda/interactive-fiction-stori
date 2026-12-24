// The pieces a person's page and a place's page share: the presence strip, the "This is them" question, the sheet, the names
// and the rare fixes. Server components; the forms are the builder's own (edit-form.tsx).
import Link from "next/link";
import type { ReactNode } from "react";
import type { Column } from "@/src/viewer/map";
import { inkStep, passageLabel } from "@/src/viewer/map";
import { passageHref } from "@/src/viewer/queries";
import type { SheetLine } from "@/src/viewer/people";
import type { SheetSnapshot } from "@/src/world/operations";
import { snapshotToken } from "@/src/world/reducer";
import { ActionForm, Editable } from "../../edit-form";
import { Legend, StatusMark, Tick } from "../../marks";
import { Prose } from "../../prose";
import s from "../../viewer.module.css";
import { NotQuite } from "./not-quite";
import p from "./people.module.css";

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** One entity named across the book's parts, as a strip of ink steps. */
export function Strip({ name, columns, cells, unit }: { name: string; columns: Column[]; cells: Map<string, number>; unit: string }) {
  const counts = columns.map((c) => cells.get(c.id) ?? 0);
  const top = counts.reduce((best, n, i) => (n > counts[best] ? i : best), 0);
  const label = counts[top]
    ? `${name} is named in ${plural([...cells.values()].filter(Boolean).length, unit)} of ${columns.length}, most in ${unit} ${columns[top].index} (${plural(counts[top], "time")}).`
    : `${name} is not named in any ${unit}.`;
  return (
    <div className={p.presence}>
      <div className={p.strip} style={{ ["--cols" as string]: columns.length }} role="img" aria-label={label}>
        {columns.map((c, i) => (
          <i key={c.id} data-s={inkStep(counts[i])} title={counts[i] ? `${c.label} · ${counts[i]}` : undefined} />
        ))}
      </div>
      <Legend statuses={[]} unit={unit} counting="Times named" />
    </div>
  );
}

/** "Is this <name>?": the sheet below is read as a stranger would, and when it is right the author says so. */
export function Confirm({
  worldId,
  entityId,
  name,
  what,
  checked,
  editing,
  back,
}: {
  worldId: string;
  entityId: string;
  name: string;
  what: ReactNode;
  checked: boolean;
  editing: boolean;
  back: string;
}) {
  return (
    <section className={p.confirm} aria-labelledby="is-it">
      <div>
        <h2 id="is-it">
          {checked ? (
            <>
              <Tick />
              You’ve said this is {name}
            </>
          ) : (
            <>Is this {name}?</>
          )}
        </h2>
        <p>
          {what}
          {checked ? " Correct any line that isn’t right." : editing ? " When it’s right, say so; correct any line that isn’t." : ""}
        </p>
        <p className={p.meta}>This page is as of the end of the book. A story set earlier starts from the book as it was then.</p>
      </div>
      {editing && !checked ? (
        <ActionForm fields={{ worldId, entityId, back }}>
          <button type="submit" name="intent" value="check" className={p.button}>
            This is {name}
          </button>
        </ActionForm>
      ) : null}
    </section>
  );
}

export interface SheetLineProps {
  worldId: string;
  entityId: string;
  name: string;
  /** The entity's kind: which sheet its lines belong to. */
  kind: string;
  unit: string;
  editing: boolean;
  lines: readonly SheetLine[];
  sheet: SheetSnapshot;
  texts: Map<string, string>;
  /** Lines made from the world's facts rather than the sheet, shown straight after the sheet field they follow. */
  after?: Record<string, { key: string; label: string; text: ReactNode; passages: string[] }>;
}

function Cites({ passages, texts, unit }: { passages: string[]; texts: Map<string, string>; unit: string }) {
  if (!passages.length) return null;
  return (
    <ol className={p.cites}>
      {passages.map((a) => {
        const text = texts.get(a) ?? "";
        return (
          <li key={a} className={p.cite}>
            <blockquote>
              <Prose text={text.length > 320 ? `${text.slice(0, 320).replace(/\s+\S*$/, "")} …` : text} />
            </blockquote>
            <Link href={passageHref(a)}>{passageLabel(a, unit, false)}</Link>
          </li>
        );
      })}
    </ol>
  );
}

/** The sheet in reading order. Each line reads as a stranger would, rests on its passages, and can be put right in place. */
export function SheetLines({ worldId, entityId, name, kind, unit, editing, lines, sheet, texts, after = {} }: SheetLineProps) {
  const shown = lines.filter(([field]) => sheet[field] || editing);
  const written = lines.some(([field]) => sheet[field]);
  if (!shown.length && !Object.keys(after).length) {
    return <p className={p.lede}>No page has been written for {name}: it is named in passing. Everything we hold about it is on its full record.</p>;
  }
  return (
    <>
      {written ? null : <p className={p.lede}>No page has been written for {name}: it is named in passing.{editing ? " You can write the lines below yourself." : ""}</p>}
      <ol className={p.sheet} aria-label={`${name}’s page`}>
        {shown.flatMap(([field, label]) => {
          const line = sheet[field];
          const view = line ? <p className={p.text}>{line.text}</p> : <p className={p.meta}>Not written yet.</p>;
          const row = (
            <li key={field} className={p.line}>
              <h3>{label}</h3>
              <div className={p.lineBody}>
                {editing ? (
                  <Editable fields={{ worldId, entityId, field, token: snapshotToken(line ?? null) }} intent="sheet.set" label={line ? "Edit" : "Write it"} view={view}>
                    <label className={s.field}>
                      <span>Your words replace ours (empty clears the line)</span>
                      <textarea name="text" defaultValue={line?.text ?? ""} maxLength={800} rows={5} className={s.input} />
                    </label>
                  </Editable>
                ) : (
                  view
                )}
                {line ? <Cites passages={line.passages} texts={texts} unit={unit} /> : null}
                {editing && line ? (
                  <div className={p.lineActions}>
                    <NotQuite worldId={worldId} entityId={entityId} kind={kind} field={field} label={label} />
                  </div>
                ) : null}
              </div>
            </li>
          );
          const extra = after[field];
          return extra
            ? [
                row,
                <li key={extra.key} className={p.line}>
                  <h3>{extra.label}</h3>
                  <div className={p.lineBody}>
                    <div className={p.text}>{extra.text}</div>
                    <Cites passages={extra.passages} texts={texts} unit={unit} />
                  </div>
                </li>,
              ]
            : [row];
        })}
      </ol>
    </>
  );
}

type Alias = { alias: string; ambiguous: boolean; mention_count: number };

/** The names an entity goes by, each with how often the book prints it; with a way to add and remove one when editing. */
export function Names({ ids, aliases, editing, noun }: { ids: { worldId: string; entityId: string }; aliases: Alias[]; editing: boolean; noun: string }) {
  const list = (
    <ul className={s.names}>
      {aliases.map((a) => (
        <li key={a.alias}>
          <span>
            {a.alias}
            {a.ambiguous ? <StatusMark status="shared" /> : null}
          </span>
          <span className={s.rowEnd}>
            <span className={s.num}>{a.mention_count}</span>
            {editing ? (
              <button type="submit" name="intent" value={`alias.remove|${a.alias}`} formNoValidate className={s.textButton} aria-label={`Remove the name ${a.alias}`}>
                Remove
              </button>
            ) : null}
          </span>
        </li>
      ))}
    </ul>
  );
  const none = <p className={p.meta}>No other names.</p>;
  if (!editing) return aliases.length ? list : none;
  return (
    <ActionForm fields={ids} className={s.namesForm}>
      {aliases.length ? list : none}
      <div className={s.addRow}>
        <label className={s.field}>
          <span>Add a name this {noun} goes by</span>
          <input name="alias" maxLength={120} className={s.input} autoComplete="off" />
        </label>
        <button type="submit" name="intent" value="alias.add" className={s.button}>
          Add name
        </button>
      </div>
    </ActionForm>
  );
}

/** The fixes that are rarely needed, last: join two entries, separate one, a disguise, and "it isn't this at all". */
export function RareFixes({
  ids,
  back,
  kind,
  noun,
  aliases,
  sameKind,
  wornBy,
}: {
  ids: { worldId: string; entityId: string };
  back: string;
  kind: string;
  noun: string;
  aliases: Alias[];
  sameKind: string[];
  wornBy?: string;
}) {
  const fields = { ...ids, back };
  const row = (view: string) => <p>{view}</p>;
  return (
    <ul className={p.rare}>
      <li>
        <Editable fields={fields} intent="merge" label="Join them" save="Preview" view={row(`It and another entry are the same ${noun}`)}>
          <label className={s.field}>
            <span>Join it into</span>
            <input name="into" list={`same-${kind}`} required className={s.input} autoComplete="off" />
          </label>
          <datalist id={`same-${kind}`}>
            {sameKind.map((n) => (
              <option key={n} value={n} />
            ))}
          </datalist>
        </Editable>
      </li>
      <li>
        <Editable fields={fields} intent="split" label="Separate" save="Preview" view={row(`Two ${noun === "person" ? "people" : "places"} share this entry`)}>
          <label className={s.field}>
            <span>The other {noun}’s name</span>
            <input name="name" required maxLength={120} className={s.input} autoComplete="off" />
          </label>
          {aliases.length ? (
            <fieldset className={s.choices}>
              <legend>Names that go with them</legend>
              {aliases.map((a) => (
                <label key={a.alias}>
                  <input type="checkbox" name="aliases" value={a.alias} /> {a.alias} <span className={s.meta}>{a.mention_count}</span>
                </label>
              ))}
            </fieldset>
          ) : null}
          <label className={s.field}>
            <span>Who or what they are, one line</span>
            <input name="description" maxLength={200} className={s.input} autoComplete="off" />
          </label>
        </Editable>
      </li>
      {kind === "character" ? (
        <li>
          <Editable
            fields={fields}
            intent="persona"
            label={wornBy ? "Change" : "Say who"}
            view={row(wornBy ? `This is a disguise worn by ${wornBy}` : "This is a disguise someone else wears")}
          >
            <label className={s.field}>
              <span>Worn by (empty ends the disguise)</span>
              <input name="wearer" list={`same-${kind}`} defaultValue={wornBy ?? ""} className={s.input} autoComplete="off" />
            </label>
          </Editable>
        </li>
      ) : null}
      <li>
        <Editable fields={fields} intent="retire" label="Leave it out" save="Leave out" view={row(`It isn’t a ${noun} at all`)}>
          <label className={s.field}>
            <span>Why</span>
            <input name="reason" required maxLength={200} className={s.input} autoComplete="off" />
          </label>
        </Editable>
      </li>
    </ul>
  );
}

/** What stands in place of a page that was joined into another or left out. */
export function Gone({
  worldId,
  entityId,
  name,
  status,
  into,
  intoHref,
  editing,
  back,
}: {
  worldId: string;
  entityId: string;
  name: string;
  status: string;
  into: { id: string; name: string } | null;
  intoHref: string;
  editing: boolean;
  back: string;
}) {
  return (
    <section className={p.gone}>
      <h2 className={p.heading}>{status === "merged" ? `${name} was joined into another entry` : `${name} was left out`}</h2>
      {status === "merged" && into ? (
        <p>
          Everything said about it now belongs to{" "}
          <Link href={intoHref} className={p.link}>
            {into.name}
          </Link>
          .
        </p>
      ) : (
        <p>It is off the map and counts no mentions. It can be brought back.</p>
      )}
      {editing && status === "retired" ? (
        <ActionForm fields={{ worldId, entityId, back }}>
          <button type="submit" name="intent" value="restore" className={p.button}>
            Bring it back
          </button>
        </ActionForm>
      ) : null}
    </section>
  );
}
